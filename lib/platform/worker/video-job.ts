import { assembleVideos } from '@/lib/wizard/api/assembly';
import { generateVideos } from '@/lib/wizard/api/video-generation';
import type { GeneratedVideo, Keyframe, ProductDraft, VideoScript } from '@/lib/wizard/types';
import { isArtifactUrlAllowed } from '../artifact-url-policy';
import type { PlatformAdapter } from '../adapters';
import type { ArtifactRecord, JobRecord, JobVideoResult, StageRecord } from '../contracts';

const MAX_PROVIDER_BYTES = 250 * 1024 * 1024;
const PROVIDER_FETCH_TIMEOUT_MS = 20_000;

export interface SeedReelVideoJobInput {
  keyframes: Keyframe[];
  product: ProductDraft;
  script: VideoScript;
  duration?: number;
  resolution?: string;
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

async function persist(adapter: PlatformAdapter, job: JobRecord): Promise<void> {
  job.updatedAt = now();
  if (adapter.updateJob) await adapter.updateJob(job);
}

function safeVideo(video: GeneratedVideo, videoUrl: string, artifactId?: string, configured = false, posterUrl = ''): JobVideoResult['videos'][number] {
  return {
    id: video.id,
    title: video.title,
    platform: video.platform,
    posterUrl: configured ? posterUrl : video.posterUrl,
    videoUrl,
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
  };
}

async function publishBytes(
  adapter: PlatformAdapter,
  job: JobRecord,
  kind: 'video' | 'poster' | 'manifest',
  bytes: Uint8Array,
  contentType: string,
  filename: string,
): Promise<{ artifact: ArtifactRecord; url: string | null }> {
  const upload = await adapter.createArtifact({
    projectId: job.projectId,
    jobId: job.jobId,
    kind,
    contentType,
    byteSize: bytes.byteLength,
    filename,
  });
  const artifact = upload.artifact;
  job.artifacts.push(artifact);
  if (upload.uploadUrl) {
    const response = await fetch(upload.uploadUrl, {
      method: 'PUT',
      headers: upload.uploadHeaders,
      body: bytes,
      signal: AbortSignal.timeout(PROVIDER_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error('Artifact upload failed');
  }
  const delivery = await adapter.getArtifact(artifact.artifactId, job.requestId);
  return {
    artifact,
    url: delivery?.downloadUrl && isArtifactUrlAllowed(delivery.downloadUrl, adapter.config)
      ? delivery.downloadUrl
      : null,
  };
}

async function publishProviderVideo(
  adapter: PlatformAdapter,
  job: JobRecord,
  video: GeneratedVideo,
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
    const url = upload.uploadUrl || (await adapter.getArtifact(upload.artifact.artifactId, job.requestId))?.downloadUrl;
    if (!url || !isArtifactUrlAllowed(url, adapter.config)) throw new Error('Local compatibility artifact is unavailable');
    return { videoUrl: url, artifactId: upload.artifact.artifactId };
  }

  if (!/^https:\/\//i.test(video.videoUrl)) throw new Error('Provider video did not return a trusted URL');
  const response = await fetch(video.videoUrl, {
    redirect: 'error',
    signal: AbortSignal.timeout(PROVIDER_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error('Provider video could not be downloaded');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_PROVIDER_BYTES) throw new Error('Provider video exceeded the artifact limit');
  const published = await publishBytes(adapter, job, 'video', bytes, 'video/mp4', `${video.id}.mp4`);
  if (!published.url || !isArtifactUrlAllowed(published.url, adapter.config)) throw new Error('Signed video delivery is unavailable');
  return { videoUrl: published.url, artifactId: published.artifact.artifactId };
}

async function publishProviderPoster(
  adapter: PlatformAdapter,
  job: JobRecord,
  video: GeneratedVideo,
): Promise<{ url: string; artifactId: string } | null> {
  if (adapter.config.mode !== 'byteplus' || !/^https:\/\//i.test(video.posterUrl)) return null;
  const response = await fetch(video.posterUrl, { redirect: 'error', signal: AbortSignal.timeout(PROVIDER_FETCH_TIMEOUT_MS) });
  if (!response.ok) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_PROVIDER_BYTES) return null;
  const contentType = (response.headers.get('content-type') || 'image/jpeg').split(';')[0];
  const published = await publishBytes(adapter, job, 'poster', bytes, contentType, `${video.id}.jpg`);
  return published.url ? { url: published.url, artifactId: published.artifact.artifactId } : null;
}

export async function runSeedReelVideoJob(
  adapter: PlatformAdapter,
  job: JobRecord,
  input: SeedReelVideoJobInput,
): Promise<JobRecord> {
  const startedAt = Date.now();
  job.status = 'running';
  stage(job, 'video', 'running', { source: sourceFor(adapter), requestId: job.requestId });
  await persist(adapter, job);

  try {
    const duration = input.duration || Number.parseInt(input.product.duration, 10) || 30;
    const resolution = input.resolution || '9:16_720p';
    const generated = await generateVideos(input.keyframes, input.product, input.script, {
      duration,
      resolution,
      demoMode: adapter.config.mode !== 'byteplus',
      totalDeadlineMs: 140_000,
    });
    const resultVideos: JobVideoResult['videos'] = [];
    const artifactIds: string[] = [];

    for (const video of generated) {
      if (adapter.config.mode === 'byteplus' && video.status !== 'success') {
        resultVideos.push(safeVideo(video, '', undefined, true));
        continue;
      }
      try {
        const published = await publishProviderVideo(adapter, job, video);
        artifactIds.push(published.artifactId);
        const poster = await publishProviderPoster(adapter, job, video).catch(() => null);
        if (poster) artifactIds.push(poster.artifactId);
        resultVideos.push(safeVideo(video, published.videoUrl, published.artifactId, adapter.config.mode === 'byteplus', poster?.url || ''));
      } catch {
        resultVideos.push(safeVideo(video, '', undefined, adapter.config.mode === 'byteplus'));
      }
    }

    stage(job, 'video', resultVideos.every((video) => video.videoUrl) ? 'succeeded' : 'partial', {
      source: sourceFor(adapter),
      taskId: resultVideos.find((video) => video.taskId)?.taskId,
      requestId: job.requestId,
      elapsedMs: Date.now() - startedAt,
      artifactIds,
    });
    await persist(adapter, job);

    const playable = resultVideos.filter((video) => video.videoUrl).map((video) => ({
      ...video,
      source: video.source === 'byteplus' ? 'byteplus' : 'local',
      status: video.status === 'success' ? 'success' : 'fallback',
    })) as GeneratedVideo[];
    const assembly = playable.length > 0
      ? await assembleVideos(playable, { requestId: job.requestId, deadlineMs: 30_000 })
      : { videoUrl: null, source: 'byteplus' as const, status: 'fallback' as const, error: 'No playable artifact was published.', elapsedMs: 0, tts: { status: 'unavailable' as const, error: 'TTS is not configured.' } };
    stage(job, 'assembly', assembly.videoUrl ? 'succeeded' : 'partial', {
      source: sourceFor(adapter),
      requestId: job.requestId,
      elapsedMs: assembly.elapsedMs,
      artifactIds,
    });

    job.result = {
      videos: resultVideos,
      assembly: { ...assembly, videoUrl: assembly.videoUrl && isArtifactUrlAllowed(assembly.videoUrl, adapter.config) ? assembly.videoUrl : null },
      generation: { duration, resolution },
    };
    if (adapter.config.mode === 'byteplus') {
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
    job.status = resultVideos.every((video) => video.videoUrl) ? 'succeeded' : 'partial';
    if (job.status === 'succeeded') stage(job, 'assembly', 'succeeded');
    await persist(adapter, job);
    return job;
  } catch {
    job.status = 'failed';
    job.error = { code: 'worker_failed', message: 'Video generation worker failed' };
    stage(job, 'video', 'failed', { source: sourceFor(adapter), error: job.error, elapsedMs: Date.now() - startedAt });
    await persist(adapter, job);
    return job;
  }
}
