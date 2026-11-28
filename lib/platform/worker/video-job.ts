import dns from 'node:dns/promises';
import { createHash } from 'node:crypto';
import net from 'node:net';
import { assembleVideos, validateProviderSceneMedia, type AssemblyResult } from '@/lib/wizard/api/assembly';
import { generateVideos } from '@/lib/wizard/api/video-generation';
import type { GeneratedVideo, Keyframe, ProductDraft, VideoScript } from '@/lib/wizard/types';
import { isArtifactUrlAllowed } from '../artifact-url-policy';
import type { PlatformAdapter } from '../adapters';
import type { ArtifactRecord, JobRecord, JobVideoResult, StageRecord, SelectionSnapshot } from '../contracts';
import type { ScenePlan } from '@/lib/video/scene-planner';
import type { ExecutionAdmission } from '@/lib/video/execution-admission';
import { admitExecution } from '@/lib/video/execution-admission';
import type { SeedanceCapabilityManifest } from '@/lib/provider/seedance-capabilities';
import { loadSeedanceCapabilities } from '@/lib/provider/seedance-capabilities';
import { loadExecutionCapabilities } from '@/lib/platform/execution-capabilities';
import { readBoundedBytes } from '@/lib/platform/http';


const MAX_PROVIDER_BYTES = 250 * 1024 * 1024;
const PROVIDER_FETCH_TIMEOUT_MS = 20_000;

export interface SeedReelVideoJobInput {
  keyframes: Keyframe[];
  product: ProductDraft;
  script: VideoScript;
  duration?: number;
  resolution?: string;
  sourceArtifactId?: string;
  projectId?: string;
  plan?: ScenePlan;
  admission?: ExecutionAdmission;
  capabilityRevision?: string;
  executionRevision?: string;
  capability?: SeedanceCapabilityManifest;
  selection?: SelectionSnapshot;
}

function now(): string {
  return new Date().toISOString();
}

function sourceFor(adapter: PlatformAdapter): 'demo' | 'local' | 'byteplus' {
  return adapter.config.mode;
}

function stage(job: JobRecord, name: StageRecord['stage'], status: StageRecord['status'], patch: Partial<StageRecord> = {}): StageRecord {
  const existing = job.stages.find((item) => item.stage === name);
  const next: StageRecord = {
    ...existing,
    retryCount: existing?.retryCount || 0,
    artifactIds: existing?.artifactIds || [],
    ...patch,
    stage: name,
    status,
    source: patch.source || job.source,
    updatedAt: now(),
  };
  const index = job.stages.findIndex((item) => item.stage === name);
  if (index >= 0) job.stages[index] = next;
  else job.stages.push(next);
  return next;
}

async function persist(adapter: PlatformAdapter, job: JobRecord, condition?: { planHash?: string; sceneId?: string; leaseOwner?: string; leaseExpiresAt?: string }): Promise<void> {
  job.updatedAt = now();
  if (adapter.updateJob) await adapter.updateJob(job, condition);
}

function safeVideo(
  video: GeneratedVideo,
  videoUrl: string,
  artifactId?: string,
  configured = false,
  posterUrl = '',
  posterArtifactId?: string,
): JobVideoResult['videos'][number] {
  return {
    id: video.id,
    title: video.title,
    platform: video.platform,
    posterUrl: configured ? '' : posterUrl,
    videoUrl: configured ? '' : videoUrl,
    caption: video.caption,
    hashtags: video.hashtags,
    createdAt: video.createdAt,
    source: video.source === 'byteplus' ? 'byteplus' : 'local',
    status: video.status,
    error: video.error,
    requestId: video.requestId,
    taskId: video.taskId,
    elapsedMs: video.elapsedMs,
    artifactId,
    posterArtifactId,
  };
}

function artifactAttestation(bytes: Uint8Array, contentType: string) {
  return { observedContentType: contentType, observedByteSize: bytes.byteLength, observedMagicBytes: Array.from(bytes.slice(0, 16)).map((value) => value.toString(16).padStart(2, '0')).join(''), sha256: createHash('sha256').update(bytes).digest('hex') };
}
async function publishBytes(
  adapter: PlatformAdapter,
  job: JobRecord,
  kind: 'video' | 'poster' | 'manifest',
  bytes: Uint8Array,
  contentType: string,
  filename: string,
): Promise<{ artifact: ArtifactRecord; url: string | null }> {
  const attestation = artifactAttestation(bytes, contentType);
  const upload = await adapter.createArtifact({
    projectId: job.projectId,
    jobId: job.jobId,
    kind,
    contentType,
    byteSize: bytes.byteLength,
    filename,
    metadata: attestation,
  });
  const artifact = upload.artifact;
  job.artifacts.push(artifact);
  await persist(adapter, job);
  try {
    if (upload.uploadUrl) {
      const response = await fetch(upload.uploadUrl, {
        method: 'PUT',
        headers: upload.uploadHeaders,
        body: bytes,
        signal: AbortSignal.timeout(PROVIDER_FETCH_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error('Artifact upload failed');
    }
    if (adapter.completeArtifact) {
      const completed = await adapter.completeArtifact({ artifactId: artifact.artifactId, requestId: job.requestId, outcome: 'ready', attestation });
      if (completed.status !== 'ready') throw new Error('Artifact completion was not confirmed');
    }
    const delivery = await adapter.getArtifact(artifact.artifactId, job.requestId, { projectId: job.projectId, jobId: job.jobId });
    const url = delivery?.downloadUrl && isArtifactUrlAllowed(delivery.downloadUrl, adapter.config)
      ? delivery.downloadUrl
      : null;
    if (!url) throw new Error('Signed artifact delivery is unavailable');
    artifact.status = 'ready';
    if (delivery?.expiresAt) artifact.expiresAt = delivery.expiresAt;
    await persist(adapter, job);
    return { artifact, url };
  } catch (error) {
    artifact.status = 'failed';
    if (adapter.completeArtifact) {
      await adapter.completeArtifact({ artifactId: artifact.artifactId, requestId: job.requestId, outcome: 'failed' }).catch(() => undefined);
    }
    try {
      await persist(adapter, job);
    } catch {
      throw new Error('Artifact lifecycle could not be persisted');
    }
    throw error;
  }
}

function unsafeIp(address: string): boolean {
  const ip = address.toLowerCase().replace(/^::ffff:/, '');
  if (net.isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  return ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80') || ip.startsWith('ff');
}

async function providerResponse(url: string, expected: 'video' | 'poster', hostAllowlist: string[]): Promise<Response> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Provider returned an invalid media URL');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('Provider media URL is not trusted');
  const host = parsed.hostname.toLowerCase();
  const allowedHosts = new Set(hostAllowlist.map((item) => item.trim().toLowerCase()).filter(Boolean));
  if (allowedHosts.size === 0 || !allowedHosts.has(host)) throw new Error('Provider media host is not approved');
  if (net.isIP(host) && unsafeIp(host)) throw new Error('Provider media host is private');
  const records = await dns.lookup(host, { all: true });
  if (records.length === 0 || records.some((record) => unsafeIp(record.address))) throw new Error('Provider media host is private');
  const response = await fetch(parsed.toString(), { redirect: 'error', signal: AbortSignal.timeout(PROVIDER_FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error('Provider media could not be downloaded');
  const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (expected === 'video' && contentType !== 'video/mp4') throw new Error('Provider video media type is invalid');
  if (expected === 'poster' && !contentType.startsWith('image/')) throw new Error('Provider poster media type is invalid');
  const declared = Number(response.headers.get('content-length') || 0);
  if (response.headers.has('content-length') && (declared < 1 || declared > MAX_PROVIDER_BYTES)) throw new Error('Provider media exceeded the artifact limit');
  let bytes: Uint8Array;
  try {
    bytes = await readBoundedBytes(response.body, MAX_PROVIDER_BYTES);
  } catch (error) {
    if (error instanceof Error && error.message === 'bounded_read_exceeded') throw new Error('Provider media exceeded the artifact limit');
    throw error;
  }
  return new Response(bytes, { status: response.status, headers: response.headers });
}

async function publishProviderVideo(
  adapter: PlatformAdapter,
  job: JobRecord,
  video: GeneratedVideo,
  hostAllowlist: string[],
  sceneContract?: { durationSeconds: number; frameRate: number; width?: number; height?: number; codec: string; pixelFormat: string },
): Promise<{ videoUrl: string; artifactId: string }> {
  if (adapter.config.mode !== 'byteplus') {
    const upload = await adapter.createArtifact({
      projectId: job.projectId,
      jobId: job.jobId,
      kind: 'video',
      contentType: 'video/mp4',
      filename: `${video.id}.mp4`,
    });
    job.artifacts.push(upload.artifact);
    const url = upload.uploadUrl || (await adapter.getArtifact(upload.artifact.artifactId, job.requestId, { projectId: job.projectId, jobId: job.jobId }))?.downloadUrl;
    if (!url || !isArtifactUrlAllowed(url, adapter.config)) throw new Error('Local compatibility artifact is unavailable');
    return { videoUrl: url, artifactId: upload.artifact.artifactId };
  }

  const response = await providerResponse(video.videoUrl, 'video', hostAllowlist);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_PROVIDER_BYTES) throw new Error('Provider video exceeded the artifact limit');
  if (sceneContract && !(await validateProviderSceneMedia(bytes, sceneContract))) throw new Error('Provider video failed the stored scene media contract');
  const published = await publishBytes(adapter, job, 'video', bytes, 'video/mp4', `${video.id}.mp4`);
  if (!published.url) throw new Error('Signed video delivery is unavailable');
  return { videoUrl: published.url, artifactId: published.artifact.artifactId };
}

async function publishProviderPoster(
  adapter: PlatformAdapter,
  job: JobRecord,
  video: GeneratedVideo,
  hostAllowlist: string[],
): Promise<{ url: string; artifactId: string } | null> {
  if (adapter.config.mode !== 'byteplus') return null;
  const response = await providerResponse(video.posterUrl, 'poster', hostAllowlist);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_PROVIDER_BYTES) return null;
  const contentType = (response.headers.get('content-type') || 'image/jpeg').split(';')[0];
  const published = await publishBytes(adapter, job, 'poster', bytes, contentType, `${video.id}.jpg`);
  return published.url ? { url: published.url, artifactId: published.artifact.artifactId } : null;
}

async function resolveWorkerInputs(
  adapter: PlatformAdapter,
  input: SeedReelVideoJobInput,
  requestId: string,
): Promise<{ keyframes: Keyframe[]; product: ProductDraft }> {
  if (adapter.config.mode !== 'byteplus') return { keyframes: input.keyframes, product: input.product };
  const keyframes = await Promise.all(input.keyframes.map(async (keyframe) => {
    if (!keyframe.artifactId) throw new Error('Keyframe artifact reference is missing');
    const delivery = await adapter.getArtifact(keyframe.artifactId, requestId, { projectId: input.projectId });
    if (!delivery?.downloadUrl || !isArtifactUrlAllowed(delivery.downloadUrl, adapter.config)) {
      throw new Error('Keyframe artifact delivery is unavailable');
    }
    return { ...keyframe, imageUrl: delivery.downloadUrl };
  }));
  if (input.product.imageUrl && !input.sourceArtifactId) {
    throw new Error('Source image artifact reference is missing');
  }
  if (!input.sourceArtifactId) return { keyframes, product: { ...input.product, imageUrl: null } };
  const source = await adapter.getArtifact(input.sourceArtifactId, requestId, { projectId: input.projectId });
  if (!source?.downloadUrl || !isArtifactUrlAllowed(source.downloadUrl, adapter.config)) {
    throw new Error('Source image artifact delivery is unavailable');
  }
  return { keyframes, product: { ...input.product, imageUrl: source.downloadUrl } };
}

export async function runSeedReelVideoJob(
  adapter: PlatformAdapter,
  job: JobRecord,
  input: SeedReelVideoJobInput,
): Promise<JobRecord> {
  const startedAt = Date.now();
  const configured = adapter.config.mode === 'byteplus';
  const artifactIds: string[] = [];
  if (configured && (!input.plan || input.plan.capabilityRevision !== input.capabilityRevision)) {
    job.status = 'failed';
    job.error = { code: 'provider_capability_unverified', message: 'Configured video execution requires a verified immutable plan.' };
    await persist(adapter, job);
    return job;
  }
  job.status = 'running';
  if (input.selection) job.selection = input.selection;
  job.fulfillment = configured ? 'unavailable' : 'preview-only';
  job.degradationCode = configured ? undefined : 'demo_asset_not_selection_aligned';
  job.telemetry = { ...(job.telemetry || {}), source: sourceFor(adapter), contractVersion: 'selection-v1' };
  if (input.plan && (!job.plan || job.plan.planHash !== input.plan.planHash)) {
    job.plan = { planId: input.plan.planId, planHash: input.plan.planHash, capabilityRevision: input.plan.capabilityRevision, executionRevision: input.executionRevision, transitionSeconds: input.plan.transitionSeconds, targetDurationSeconds: input.plan.targetDurationSeconds, scenes: input.plan.scenes.map((scene) => ({ sceneId: scene.sceneId, sourceKeyframeId: scene.sourceKeyframeId, status: 'pending', requestedDurationSeconds: scene.requestedDurationSeconds, trimSeconds: scene.trimSeconds, startSeconds: scene.startSeconds, endSeconds: scene.endSeconds })) };
  }
  stage(job, 'video', 'running', { source: sourceFor(adapter), requestId: job.requestId });
  await persist(adapter, job);

  try {
    const resolvedInput = await resolveWorkerInputs(adapter, { ...input, projectId: input.projectId || job.projectId }, job.requestId);
    const duration = input.plan?.targetDurationSeconds || Number.parseInt(input.product.duration, 10) || 30;
    const resolution = input.plan?.output.providerResolution || input.resolution || 'unresolved';
    const sceneErrors: string[] = [];
    const capability = configured ? (input.capability || (await loadSeedanceCapabilities()).manifest) : undefined;
    const execution = configured ? (await loadExecutionCapabilities()).manifest : undefined;
    if (configured && (!capability || capability.revision !== input.plan?.capabilityRevision || !execution || execution.revision !== input.executionRevision || execution.revision !== job.plan?.executionRevision)) throw new Error('capability_revision_mismatch');
    const admission = configured && capability && execution && input.plan ? admitExecution({ ...input.plan, executionRevision: execution.revision }, capability, execution) : undefined;
    const dispatch = configured && capability && execution && admission?.admitted && input.plan
      ? { plan: { ...input.plan, executionRevision: execution.revision }, capability, execution, admission }
      : undefined;
    if (configured && !dispatch) throw new Error(admission?.reason || 'provider_capability_unverified');
    const invalidRunningScenes = configured && job.plan ? job.plan.scenes.filter((scene) => scene.status === 'running' && (!scene.taskId || (scene.leaseExpiresAt && Date.parse(scene.leaseExpiresAt) <= Date.now()))) : [];
    invalidRunningScenes.forEach((scene) => {
      if (scene.taskId) {
        scene.status = 'pending';
        scene.leaseExpiresAt = undefined;
        scene.leaseOwner = undefined;
      } else {
        scene.status = 'failed';
        scene.error = { code: 'scene_failed', message: 'Running scene has no durable provider task.' };
      }
    });
    const pendingScenes = configured && job.plan ? job.plan.scenes.filter((scene) => scene.status === 'pending') : [];
    const leaseOwner = crypto.randomUUID();
    const leaseExpiresAt = new Date(Date.now() + 120_000).toISOString();
    const claimLimit = Math.max(1, admission?.concurrency || 1);
    const claimedScenes: typeof pendingScenes = [];
    for (const scene of pendingScenes) {
      if (claimedScenes.length >= claimLimit) break;
      const providerIdempotencyKey = `${job.idempotencyKey}:${scene.sceneId}`;
      const claimed = await adapter.claimScene?.({ jobId: job.jobId, sceneId: scene.sceneId, leaseOwner, leaseExpiresAt, idempotencyKey: providerIdempotencyKey });
      if (!claimed) continue;
      scene.status = 'running';
      scene.providerIdempotencyKey = providerIdempotencyKey;
      scene.leaseOwner = leaseOwner;
      scene.leaseExpiresAt = leaseExpiresAt;
      claimedScenes.push(scene);
    }
    if (configured) await persist(adapter, job);
    const batchScenes = configured && input.plan ? claimedScenes : input.plan?.scenes;
    const resumeTaskIds = Object.fromEntries(claimedScenes.filter((scene) => Boolean(scene.taskId)).map((scene) => [scene.sceneId, scene.taskId as string]));
    if (configured && batchScenes?.length === 0) {
      job.status = job.plan?.scenes.some((scene) => scene.status === 'failed') ? 'partial' : 'running';
      await persist(adapter, job);
      return job;
    }
    const executionPlan = input.plan && batchScenes && configured ? { ...input.plan, executionRevision: execution?.revision, scenes: input.plan.scenes.filter((scene) => batchScenes.some((candidate) => candidate.sceneId === scene.sceneId)).map((scene) => ({ ...scene, providerIdempotencyKey: job.plan?.scenes.find((candidate) => candidate.sceneId === scene.sceneId)?.providerIdempotencyKey })) } : input.plan;
    const generated = await generateVideos(resolvedInput.keyframes, resolvedInput.product, input.script, {
      duration,
      resolution,
      demoMode: !configured,
      failClosed: configured,
      continueOnError: configured,
      totalDeadlineMs: configured && execution ? execution.workerDeadlineSeconds * 1000 : 140_000,
      plan: executionPlan,
      capability,
      execution,
      admission,
      dispatch,
      minCreateIntervalMs: configured && capability ? Math.ceil(60_000 / capability.execution.maxCreatesPerMinute) : undefined,
      nextCreateAt: configured && job.nextCreateAt ? Date.parse(job.nextCreateAt) : undefined,
      onCreateScheduled: async (nextCreateAt) => {
        if (!configured) return;
        job.nextCreateAt = new Date(nextCreateAt).toISOString();
        await persist(adapter, job);
      },
      isLeaseValid: () => claimedScenes.every((scene) => scene.leaseOwner === leaseOwner && Boolean(scene.leaseExpiresAt) && Date.parse(scene.leaseExpiresAt as string) > Date.now()),
      resumeTaskIds,
      onTaskCreated: async (sceneId, taskId) => {
        const scene = job.plan?.scenes.find((item) => item.sceneId === sceneId);
        if (!scene || scene.leaseOwner !== leaseOwner || !scene.leaseExpiresAt || Date.parse(scene.leaseExpiresAt) <= Date.now()) throw new Error('execution_lease_lost');
        scene.status = 'running'; scene.taskId = taskId; scene.leaseExpiresAt = leaseExpiresAt;
        job.checkpoint = { nextSceneIndex: job.plan?.scenes.findIndex((item) => item.sceneId === sceneId) || 0, revision: job.plan?.planHash || '' };
        await persist(adapter, job, { planHash: job.plan?.planHash, sceneId, leaseOwner, leaseExpiresAt });
      },
      onVideo: async (video) => {
        const scene = job.plan?.scenes.find((item) => item.sceneId === video.id);
        if (!scene || scene.leaseOwner !== leaseOwner || !scene.leaseExpiresAt || Date.parse(scene.leaseExpiresAt) <= Date.now()) throw new Error('execution_lease_lost');
        scene.status = 'running'; scene.taskId = video.taskId;
        stage(job, 'video', 'running', {
          source: sourceFor(adapter),
          taskId: video.taskId,
          requestId: video.requestId || job.requestId,
          elapsedMs: video.elapsedMs,
          retryCount: video.status === 'success' ? 0 : 1,
        });
        await persist(adapter, job, { planHash: job.plan?.planHash, sceneId: video.id, leaseOwner, leaseExpiresAt });
      },
      onVideoError: async (video) => {
        const scene = job.plan?.scenes.find((item) => item.sceneId === video.id);
        if (!scene || scene.leaseOwner !== leaseOwner || !scene.leaseExpiresAt || Date.parse(scene.leaseExpiresAt) <= Date.now()) throw new Error('execution_lease_lost');
        const sceneLeaseExpiresAt = scene.leaseExpiresAt;
        scene.status = 'failed'; scene.taskId = video.taskId; scene.error = { code: 'scene_failed', message: video.error || 'Video scene failed' };
        stage(job, 'video', 'failed', {
          source: sourceFor(adapter),
          taskId: video.taskId,
          requestId: video.requestId || job.requestId,
          elapsedMs: video.elapsedMs,
          retryCount: 1,
          error: { code: 'scene_failed', message: video.error || 'Video scene failed' },
          artifactIds: [...artifactIds],
        });
        sceneErrors.push(`${video.id}: ${video.error || 'Video scene failed'}`);
        await persist(adapter, job, { planHash: job.plan?.planHash, sceneId: video.id, leaseOwner, leaseExpiresAt: sceneLeaseExpiresAt });
        scene.leaseOwner = undefined; scene.leaseExpiresAt = undefined;
        await persist(adapter, job);
      },
    });
    const resultVideos: JobVideoResult['videos'] = [];
    const playbackVideos: GeneratedVideo[] = [];
    const posterErrors: string[] = [];

    for (const video of generated) {
      if (configured && video.status !== 'success') {
        if (!sceneErrors.includes(`${video.id}: ${video.error || 'Video scene failed'}`)) {
          sceneErrors.push(`${video.id}: ${video.error || 'Video scene failed'}`);
        }
        continue;
      }
      const claimedScene = job.plan?.scenes.find((item) => item.sceneId === video.id);
      if (configured && (!claimedScene || claimedScene.leaseOwner !== leaseOwner || !claimedScene.leaseExpiresAt || Date.parse(claimedScene.leaseExpiresAt) <= Date.now())) {
        sceneErrors.push(`${video.id}: Scene lease is no longer owned`);
        continue;
      }
      const publicationLeaseExpiresAt = claimedScene?.leaseExpiresAt;
      const providerHosts = capability?.output.hostAllowlist || [];
      const sceneContract = configured && input.plan && claimedScene
        ? { durationSeconds: Math.max(0, (claimedScene.endSeconds || 0) - (claimedScene.startSeconds || 0)), frameRate: capability?.frameRate || 30, width: input.plan.output.width, height: input.plan.output.height, codec: 'h264', pixelFormat: 'yuv420p' }
        : undefined;
      let published: { videoUrl: string; artifactId: string };
      try {
        published = await publishProviderVideo(adapter, job, video, providerHosts, sceneContract);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Provider video failed the stored scene media contract';
        if (claimedScene) {
          claimedScene.status = 'failed';
          claimedScene.error = { code: 'scene_failed', message: 'Provider media did not satisfy the stored scene contract.' };
          claimedScene.leaseOwner = undefined;
          claimedScene.leaseExpiresAt = undefined;
        }
        sceneErrors.push(`${video.id}: ${message}`);
        await persist(adapter, job);
        continue;
      }
      artifactIds.push(published.artifactId);
      let poster: { url: string; artifactId: string } | null = null;
      if (configured) {
        try {
          poster = await publishProviderPoster(adapter, job, video, providerHosts);
          if (poster) artifactIds.push(poster.artifactId);
        } catch {
          posterErrors.push(`${video.id}: Poster artifact publication unavailable`);
        }
      }
      if (configured && (!claimedScene || claimedScene.leaseOwner !== leaseOwner || !claimedScene.leaseExpiresAt || Date.parse(claimedScene.leaseExpiresAt) <= Date.now())) throw new Error('execution_lease_lost');
      playbackVideos.push({ ...video, videoUrl: published.videoUrl, posterUrl: poster?.url || video.posterUrl });
      resultVideos.push(safeVideo(video, published.videoUrl, published.artifactId, configured, poster?.url || '', poster?.artifactId));
      const sceneRecord = job.plan?.scenes.find((item) => item.sceneId === video.id);
      if (sceneRecord) { sceneRecord.status = 'succeeded'; sceneRecord.artifactId = published.artifactId; }
      stage(job, 'video', 'running', {
        source: sourceFor(adapter),
        taskId: video.taskId,
        requestId: video.requestId || job.requestId,
        elapsedMs: video.elapsedMs,
        artifactIds: [...artifactIds],
      });
      await persist(adapter, job, configured ? { planHash: job.plan?.planHash, sceneId: video.id, leaseOwner, leaseExpiresAt: publicationLeaseExpiresAt } : undefined);
      if (sceneRecord) { sceneRecord.leaseExpiresAt = undefined; sceneRecord.leaseOwner = undefined; await persist(adapter, job); }
    }

    if (configured && job.plan) {
      for (const scene of job.plan.scenes) {
        if (scene.status !== 'succeeded' || playbackVideos.some((video) => video.id === scene.sceneId)) continue;
        const keyframe = resolvedInput.keyframes.find((item) => item.id === scene.sourceKeyframeId);
        const artifact = scene.artifactId ? job.artifacts.find((item) => item.artifactId === scene.artifactId && item.status === 'ready' && item.kind === 'video' && item.jobId === job.jobId) : undefined;
        const delivery = artifact ? await adapter.getArtifact(artifact.artifactId, job.requestId, { projectId: job.projectId, jobId: job.jobId }) : null;
        if (!keyframe || !artifact || !delivery?.downloadUrl || !isArtifactUrlAllowed(delivery.downloadUrl, adapter.config)) {
          sceneErrors.push(`${scene.sceneId}: Completed scene artifact is unavailable`);
          continue;
        }
        const previous: GeneratedVideo = { id: scene.sceneId, videoUrl: delivery.downloadUrl, posterUrl: '', title: `${resolvedInput.product.name} | ${keyframe.label}`, platform: resolvedInput.product.platform, caption: input.script.caption, hashtags: input.script.hashtags, createdAt: job.updatedAt, source: 'byteplus', status: 'success', taskId: scene.taskId };
        playbackVideos.push(previous);
        resultVideos.push(safeVideo(previous, delivery.downloadUrl, artifact.artifactId, true));
      }
    }

    if (configured && job.plan) {
      const order = new Map(job.plan.scenes.map((scene, index) => [scene.sceneId, index]));
      playbackVideos.sort((a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER));
      resultVideos.sort((a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER));
    }

    stage(job, 'video', sceneErrors.length > 0 ? 'partial' : 'succeeded', {
      source: sourceFor(adapter),
      taskId: resultVideos.find((video) => video.taskId)?.taskId,
      requestId: job.requestId,
      elapsedMs: Date.now() - startedAt,
      artifactIds: [...artifactIds],
      ...(sceneErrors.length > 0 ? { error: { code: 'scene_failed', message: 'One or more video scenes failed' } } : {}),
    });
    await persist(adapter, job);
    if (configured && job.plan && job.plan.scenes.some((scene) => scene.status !== 'succeeded')) {
      const nextSceneIndex = job.plan.scenes.findIndex((scene) => scene.status !== 'succeeded');
      job.checkpoint = { nextSceneIndex: nextSceneIndex < 0 ? job.plan.scenes.length : nextSceneIndex, revision: job.plan.planHash };
      job.status = sceneErrors.length > 0 ? 'partial' : 'running';
      job.fulfillment = sceneErrors.length > 0 ? 'partial' : 'unavailable';
      job.result = { videos: resultVideos, ...(sceneErrors.length > 0 ? { sceneErrors } : {}), fulfillment: job.fulfillment, selection: job.selection, scenes: job.plan.scenes };
      await persist(adapter, job);
      return job;
    }

    const assembly: AssemblyResult = sceneErrors.length > 0
      ? { videoUrl: null, source: configured ? 'byteplus' : 'fallback', status: 'error', error: 'Assembly waits for every stored-plan scene to succeed.', requestId: job.requestId, elapsedMs: 0, tts: { status: 'unavailable', error: 'TTS is not configured.' } }
      : await assembleVideos(playbackVideos, {
        requestId: job.requestId,
        deadlineMs: 30_000,
        publishable: configured,
        assemblyPlan: input.plan ? { planHash: input.plan.planHash, targetDurationSeconds: input.plan.targetDurationSeconds, frameRate: capability?.frameRate || 30, width: input.plan.output.width, height: input.plan.output.height, codec: 'h264', pixelFormat: 'yuv420p', transitionSeconds: 0.25, scenes: input.plan.scenes.map((scene) => ({ sceneId: scene.sceneId, path: playbackVideos.find((video) => video.id === scene.sceneId)?.videoUrl || '', trimStartSeconds: 0, trimEndSeconds: scene.trimSeconds || 0, startSeconds: scene.startSeconds || 0, endSeconds: scene.endSeconds || 0 })) } : undefined,
        mediaHostAllowlist: configured && adapter.config.artifactDeliveryBaseUrl
          ? [new URL(adapter.config.artifactDeliveryBaseUrl).hostname]
          : [],
      });
    if (assembly.sceneDurations && job.plan) {
      job.plan.scenes.forEach((scene) => {
        const measured = assembly.sceneDurations?.[scene.sceneId];
        if (measured !== undefined) scene.actualDurationSeconds = measured;
      });
    }
    let assemblyArtifactId: string | undefined;
    let assemblyUrl: string | null = configured ? null : assembly.videoUrl;
    if (configured && assembly.outputBytes) {
      const publishedAssembly = await publishBytes(adapter, job, 'video', assembly.outputBytes, 'video/mp4', `${job.jobId}.mp4`);
      if (!publishedAssembly.url) throw new Error('Signed assembled video delivery is unavailable');
      assemblyArtifactId = publishedAssembly.artifact.artifactId;
      artifactIds.push(assemblyArtifactId);
    }
    const assemblyReady = Boolean(assemblyUrl || assemblyArtifactId);
    const assemblyError = assemblyReady ? undefined : assembly.error || 'Durable FFmpeg assembly artifact is unavailable';
    stage(job, 'assembly', assemblyReady
      ? sceneErrors.length > 0 ? 'partial' : 'succeeded'
      : 'failed', {
      source: sourceFor(adapter),
      requestId: job.requestId,
      elapsedMs: assembly.elapsedMs,
      artifactIds: [...artifactIds],
      ...(assemblyError ? { error: { code: 'assembly_failed', message: assemblyError } } : {}),
    });

    const { outputBytes: _outputBytes, ...assemblyRecord } = assembly;
    job.result = {
      videos: resultVideos,
      ...(sceneErrors.length > 0 ? { sceneErrors } : {}),
      ...(posterErrors.length > 0 ? { posterErrors } : {}),
      assembly: { ...assemblyRecord, videoUrl: configured ? null : assemblyUrl, ...(assemblyArtifactId ? { artifactId: assemblyArtifactId } : {}), ...(assemblyError ? { error: assemblyError } : {}) },
      fulfillment: sceneErrors.length > 0 ? 'partial' : assemblyReady ? 'fulfilled' : 'unavailable',
      ...(sceneErrors.length > 0 ? { degradationCode: 'scene_partial_failure' } : {}),
      ...(input.selection ? { selection: input.selection } : {}),
      ...(input.plan ? { scenes: job.plan?.scenes } : {}),
      assemblyMeasurement: { targetDurationSeconds: duration, ...(assembly.actualDurationSeconds !== undefined ? { actualDurationSeconds: assembly.actualDurationSeconds } : {}), ...(assembly.toleranceSeconds !== undefined ? { toleranceSeconds: assembly.toleranceSeconds } : {}), withinTolerance: assembly.actualDurationSeconds !== undefined && assembly.toleranceSeconds !== undefined && Math.abs(assembly.actualDurationSeconds - duration) <= assembly.toleranceSeconds },
      generation: { duration, resolution },
    };
    if (configured) {
      const manifest = await publishBytes(
        adapter,
        job,
        'manifest',
        new TextEncoder().encode(JSON.stringify(job.result)),
        'application/json',
        `${job.jobId}.json`,
      );
      if (!manifest.url) throw new Error('Signed manifest delivery is unavailable');
      artifactIds.push(manifest.artifact.artifactId);
    }
    job.artifacts = job.artifacts.map((artifact) => artifact);
    job.status = !assemblyReady
      ? resultVideos.length > 0 ? 'partial' : 'failed'
      : sceneErrors.length > 0
        ? 'partial'
        : configured || resultVideos.every((video) => video.videoUrl)
          ? 'succeeded'
          : 'partial';
    if (assemblyReady) {
      stage(job, 'assembly', job.status === 'succeeded' ? 'succeeded' : 'partial', { artifactIds: [...artifactIds] });
    }
    await persist(adapter, job);
    return job;
  } catch (error) {
    if (error instanceof Error && (error.message === 'execution_lease_lost' || error.message === 'Job revision is stale' || error.message === 'Scene lease is stale')) return job;
    job.status = 'failed';
    job.error = { code: 'worker_failed', message: error instanceof Error ? error.message : 'Video generation worker failed' };
    const failedStage = job.stages.find((item) => item.stage === 'video' && item.status === 'failed');
    if (!failedStage) {
      stage(job, 'video', 'failed', {
        source: sourceFor(adapter),
        error: job.error,
        elapsedMs: Date.now() - startedAt,
        artifactIds: [...artifactIds],
      });
    } else {
      failedStage.updatedAt = now();
      failedStage.elapsedMs = failedStage.elapsedMs || Date.now() - startedAt;
    }
    await persist(adapter, job);
    return job;
  }
}
