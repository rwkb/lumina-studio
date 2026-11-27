import { isArtifactUrlAllowed, isConfiguredBoundaryUrl } from './artifact-url-policy';
import { isConfiguredBytePlus, type PlatformConfig } from './config';
import type {
  ArtifactDelivery,
  ArtifactRecord,
  ArtifactUploadEnvelope,
  JobEnvelope,
  JobRecord,
  JobVideoResult,
  StageRecord,
} from './contracts';
import {
  PlatformAdapterError,
  type CompleteArtifactInput,
  type CreateArtifactInput,
  type CreateJobInput,
  type PlatformAdapter,
} from './adapters';

const REQUEST_TIMEOUT_MS = 10_000;
const PUBLIC_REMOTE_ERROR = 'BytePlus platform service is unavailable';
const PUBLIC_ERROR_CODES = new Set(['artifact_unavailable', 'assembly_failed', 'job_failed', 'platform_unavailable', 'scene_failed']);

function publicRemoteError(): PlatformAdapterError {
  return new PlatformAdapterError(PUBLIC_REMOTE_ERROR, 503);
}

function publicRemoteErrorMessage(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? PUBLIC_REMOTE_ERROR : undefined;
}

function safePublicError(value: unknown): { code: string; message: string } | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const code = (value as Record<string, unknown>).code;
  return {
    code: typeof code === 'string' && PUBLIC_ERROR_CODES.has(code) ? code : 'platform_unavailable',
    message: PUBLIC_REMOTE_ERROR,
  };
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function textValue(value: unknown, maxLength = 512): string | undefined {
  return typeof value === 'string' && value.length <= maxLength ? value : undefined;
}

function safeSource(value: unknown): JobRecord['source'] {
  return value === 'demo' || value === 'local' || value === 'byteplus' ? value : 'byteplus';
}

function safeJobStatus(value: unknown, fallback: JobRecord['status']): JobRecord['status'] {
  return value === 'queued' || value === 'running' || value === 'succeeded' || value === 'partial' || value === 'failed' || value === 'cancelled'
    ? value
    : fallback;
}

function safeStageStatus(value: unknown): StageRecord['status'] {
  return value === 'queued' || value === 'running' || value === 'succeeded' || value === 'partial' || value === 'failed'
    ? value
    : 'queued';
}

function safeMetadata(value: unknown): Record<string, string | number | boolean> | undefined {
  const input = recordValue(value);
  if (!input) return undefined;
  const allowed = new Set(['adapter', 'region', 'asynchronous', 'duration', 'resolution', 'keyframeCount', 'localOnly', 'fetchedServerSide', 'signedDeliveryValidated', 'sourceArtifactId', 'observedContentType', 'observedByteSize', 'sha256']);
  const output: Record<string, string | number | boolean> = {};
  for (const [key, item] of Object.entries(input)) {
    if (!allowed.has(key)) continue;
    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') output[key] = item;
  }
  return Object.keys(output).length > 0 ? output : undefined;
}

function safeArtifactKind(value: unknown): ArtifactRecord['kind'] {
  return value === 'source-image' || value === 'keyframe' || value === 'video' || value === 'poster' || value === 'manifest'
    ? value
    : 'manifest';
}

function sanitizeArtifact(value: unknown): ArtifactRecord | null {
  const item = recordValue(value);
  const artifactId = textValue(item?.artifactId, 128);
  if (!artifactId || item?.deliveryPolicy !== 'signed-tos-cdn') return null;
  return {
    artifactId,
    projectId: textValue(item?.projectId, 128),
    jobId: textValue(item?.jobId, 128),
    kind: safeArtifactKind(item?.kind),
    objectKey: textValue(item?.objectKey, 1_024) || '',
    contentType: textValue(item?.contentType, 96) || 'application/octet-stream',
    byteSize: typeof item?.byteSize === 'number' && Number.isFinite(item.byteSize) ? item.byteSize : undefined,
    source: safeSource(item?.source),
    status: item?.status === 'ready' || item?.status === 'failed' ? item.status : 'pending',
    expiresAt: textValue(item?.expiresAt, 128),
    deliveryPolicy: 'signed-tos-cdn',
    createdAt: textValue(item?.createdAt, 128) || new Date(0).toISOString(),
    metadata: safeMetadata(item?.metadata),
  };
}

function sanitizeVideo(value: unknown): JobVideoResult['videos'][number] | null {
  const item = recordValue(value);
  const id = textValue(item?.id, 128);
  if (!id) return null;
  return {
    id,
    title: textValue(item?.title, 512) || '',
    platform: textValue(item?.platform, 128) || '',
    posterUrl: '',
    videoUrl: '',
    caption: textValue(item?.caption, 8_000) || '',
    hashtags: textValue(item?.hashtags, 8_000) || '',
    createdAt: textValue(item?.createdAt, 128) || new Date(0).toISOString(),
    source: safeSource(item?.source),
    status: textValue(item?.status, 64),
    ...(item?.error ? { error: PUBLIC_REMOTE_ERROR } : {}),
    requestId: textValue(item?.requestId, 128),
    taskId: textValue(item?.taskId, 256),
    elapsedMs: typeof item?.elapsedMs === 'number' && Number.isFinite(item.elapsedMs) ? item.elapsedMs : undefined,
    artifactId: textValue(item?.artifactId, 128),
    posterArtifactId: textValue(item?.posterArtifactId, 128),
  };
}

function sanitizeResult(result: unknown): JobVideoResult | undefined {
  const item = recordValue(result);
  if (!item) return undefined;
  const videos = Array.isArray(item.videos)
    ? item.videos.map(sanitizeVideo).filter((video): video is JobVideoResult['videos'][number] => Boolean(video))
    : [];
  const assemblyValue = recordValue(item.assembly);
  const assembly = assemblyValue ? {
    videoUrl: null,
    ...(textValue(assemblyValue.artifactId, 128) ? { artifactId: textValue(assemblyValue.artifactId, 128) } : {}),
    ...(textValue(assemblyValue.status, 64) ? { status: textValue(assemblyValue.status, 64) } : {}),
    ...(textValue(assemblyValue.source, 32) ? { source: safeSource(assemblyValue.source) } : {}),
    ...(textValue(assemblyValue.requestId, 128) ? { requestId: textValue(assemblyValue.requestId, 128) } : {}),
    ...(typeof assemblyValue.elapsedMs === 'number' && Number.isFinite(assemblyValue.elapsedMs) ? { elapsedMs: assemblyValue.elapsedMs } : {}),
    ...(assemblyValue.error ? { error: PUBLIC_REMOTE_ERROR } : {}),
    tts: { status: 'unavailable' as const, error: 'TTS is not configured; the returned video remains playable without voiceover audio.' },
  } : undefined;
  const generationValue = recordValue(item.generation);
  const generation = generationValue && typeof generationValue.duration === 'number' && Number.isFinite(generationValue.duration) && typeof generationValue.resolution === 'string'
    ? { duration: generationValue.duration, resolution: generationValue.resolution.slice(0, 32) }
    : undefined;
  const sceneErrors = Array.isArray(item.sceneErrors) ? item.sceneErrors.filter((error): error is string => typeof error === 'string').map((error) => error.slice(0, 512)) : [];
  const posterErrors = Array.isArray(item.posterErrors) ? item.posterErrors.filter((error): error is string => typeof error === 'string').map((error) => error.slice(0, 512)) : [];
  return {
    videos,
    ...(sceneErrors.length > 0 ? { sceneErrors } : {}),
    ...(posterErrors.length > 0 ? { posterErrors } : {}),
    ...(assembly ? { assembly } : {}),
    ...(generation ? { generation } : {}),
  };
}

function sanitizeStage(value: unknown): StageRecord | null {
  const item = recordValue(value);
  const stage = item?.stage === 'script' || item?.stage === 'keyframes' || item?.stage === 'video' || item?.stage === 'assembly' ? item.stage : null;
  if (!stage) return null;
  const error = item?.error ? safePublicError(item.error) : undefined;
  return {
    stage,
    status: safeStageStatus(item?.status),
    source: safeSource(item?.source),
    ...(error ? { error } : {}),
    requestId: textValue(item?.requestId, 128),
    providerRequestId: textValue(item?.providerRequestId, 256),
    taskId: textValue(item?.taskId, 256),
    elapsedMs: typeof item?.elapsedMs === 'number' && Number.isFinite(item.elapsedMs) ? item.elapsedMs : undefined,
    retryCount: typeof item?.retryCount === 'number' && Number.isFinite(item.retryCount) ? Math.max(0, Math.min(20, Math.floor(item.retryCount))) : 0,
    artifactIds: Array.isArray(item?.artifactIds) ? (item?.artifactIds as unknown[]).filter((id): id is string => typeof id === 'string' && id.length <= 128).slice(0, 32) : [],
    updatedAt: textValue(item?.updatedAt, 128) || new Date(0).toISOString(),
  };
}

function sanitizeStages(value: unknown): StageRecord[] {
  if (!Array.isArray(value)) return [];
  return value.map(sanitizeStage).filter((stage): stage is StageRecord => Boolean(stage));
}

function sanitizeJob(value: unknown): JobRecord {
  const item = recordValue(value) || {};
  const fallbackStatus = safeJobStatus(item.status, 'queued');
  return {
    jobId: textValue(item.jobId, 128) || '',
    projectId: textValue(item.projectId, 128),
    type: item.type === 'script' || item.type === 'keyframes' || item.type === 'video' || item.type === 'assembly' ? item.type : 'video',
    status: fallbackStatus,
    source: safeSource(item.source),
    requestId: textValue(item.requestId, 128) || '',
    idempotencyKey: textValue(item.idempotencyKey, 256) || '',
    createdAt: textValue(item.createdAt, 128) || new Date(0).toISOString(),
    updatedAt: textValue(item.updatedAt, 128) || new Date(0).toISOString(),
    ...(item.error ? { error: safePublicError(item.error) } : {}),
    stages: sanitizeStages(item.stages),
    artifacts: Array.isArray(item.artifacts)
      ? item.artifacts.map(sanitizeArtifact).filter((artifact): artifact is ArtifactRecord => Boolean(artifact))
      : [],
    metadata: safeMetadata(item.metadata),
    result: sanitizeResult(item.result),
  };
}


async function fetchJson(url: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: { Accept: 'application/json', ...(init.headers || {}) },
    });
    if (!response.ok) throw publicRemoteError();
    const value = (await response.json()) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw publicRemoteError();
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof PlatformAdapterError) throw error;
    throw publicRemoteError();
  } finally {
    clearTimeout(timeout);
  }
}

function requiredUrl(value: unknown, baseUrl: string | undefined): string | undefined {
  return typeof value === 'string' && isConfiguredBoundaryUrl(value, baseUrl) ? value : undefined;
}

function safeUploadHeaders(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const allowed = new Set(['cache-control', 'content-md5', 'content-type']);
  const headers: Record<string, string> = {};
  Object.entries(value as Record<string, unknown>).forEach(([name, headerValue]) => {
    const normalizedName = name.toLowerCase();
    const checksumHeader = /^x-(?:amz|tos)-checksum-[a-z0-9-]+$/.test(normalizedName);
    if ((!allowed.has(normalizedName) && !checksumHeader) || typeof headerValue !== 'string' || headerValue.length > 256) return;
    headers[normalizedName] = headerValue;
  });
  return Object.keys(headers).length > 0 ? headers : undefined;
}

function projectJobResult(
  result: JobVideoResult | undefined,
  deliveries: Map<string, ArtifactDelivery>,
): JobVideoResult | undefined {
  const safeResult = sanitizeResult(result);
  if (!safeResult) return undefined;
  return {
    ...safeResult,
    videos: Array.isArray(safeResult.videos)
      ? safeResult.videos.map((video) => ({
          ...video,
          videoUrl: video.artifactId ? deliveries.get(video.artifactId)?.downloadUrl || '' : '',
          posterUrl: video.posterArtifactId ? deliveries.get(video.posterArtifactId)?.downloadUrl || '' : '',
        }))
      : [],
    ...(safeResult.assembly
      ? {
          assembly: {
            ...safeResult.assembly,
            videoUrl: safeResult.assembly.artifactId
              ? deliveries.get(safeResult.assembly.artifactId)?.downloadUrl || null
              : null,
          },
        }
      : {}),
  };
}

export class BytePlusPlatformAdapter implements PlatformAdapter {
  readonly config: PlatformConfig;

  constructor(config: PlatformConfig) {
    this.config = config;
  }

  private ensureConfigured(): void {
    if (!isConfiguredBytePlus(this.config)) {
      throw new PlatformAdapterError(this.config.configurationError || 'BytePlus platform configuration is unavailable', 503);
    }
  }

  async createArtifact(input: CreateArtifactInput): Promise<ArtifactUploadEnvelope> {
    this.ensureConfigured();
    const base = this.config.artifactUploadBaseUrl as string;
    const value = await fetchJson(`${base}/artifacts/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        artifactId: input.artifactId,
        projectId: input.projectId,
        jobId: input.jobId,
        kind: input.kind,
        contentType: input.contentType,
        byteSize: input.byteSize,
        filename: input.filename,
        metadata: input.metadata,
      }),
    });
    const rawArtifact = recordValue(value.artifact);
    const artifact = sanitizeArtifact(rawArtifact);
    if (!rawArtifact || rawArtifact.deliveryPolicy !== 'signed-tos-cdn' || !artifact) {
      throw publicRemoteError();
    }
    const uploadUrl = requiredUrl(value.uploadUrl, this.config.artifactUploadBaseUrl);
    return {
      source: 'byteplus',
      status: typeof value.status === 'string' ? value.status : 'success',
      error: publicRemoteErrorMessage(value.error),
      requestId: typeof value.requestId === 'string' ? value.requestId : crypto.randomUUID(),
      elapsedMs: typeof value.elapsedMs === 'number' ? value.elapsedMs : 0,
      artifact,
      ...(uploadUrl ? { uploadUrl } : {}),
      uploadHeaders: safeUploadHeaders(value.uploadHeaders),
      metadata: { adapter: 'byteplus', region: this.config.region as string },
    };
  }

  /**
   * Advances a signed artifact upload from pending to a terminal state. The remote service
   * must confirm the exact requested outcome atomically; any mismatch or unparsable response
   * is treated as a remote failure so callers never assume readiness without confirmation.
   */
  async completeArtifact(input: CompleteArtifactInput): Promise<ArtifactRecord> {
    this.ensureConfigured();
    const base = this.config.artifactUploadBaseUrl as string;
    const value = await fetchJson(`${base}/artifacts/${encodeURIComponent(input.artifactId)}/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Request-Id': input.requestId,
        'X-Idempotency-Key': `${input.artifactId}:${input.outcome}`,
      },
      body: JSON.stringify({ outcome: input.outcome }),
    });
    const artifact = sanitizeArtifact(value.artifact);
    if (!artifact || artifact.artifactId !== input.artifactId || artifact.status !== input.outcome) {
      throw publicRemoteError();
    }
    return artifact;
  }

  async getArtifact(artifactId: string, requestId: string): Promise<ArtifactDelivery | null> {
    this.ensureConfigured();
    const base = this.config.artifactDeliveryBaseUrl as string;
    const value = await fetchJson(`${base}/artifacts/${encodeURIComponent(artifactId)}/download`, {
      headers: { 'X-Request-Id': requestId },
    });
    const candidateUrl = requiredUrl(value.downloadUrl, this.config.artifactDeliveryBaseUrl);
    const downloadUrl = candidateUrl && isArtifactUrlAllowed(candidateUrl, this.config) ? candidateUrl : undefined;
    if (!downloadUrl) return null;
    return {
      artifactId,
      downloadUrl,
      expiresAt: typeof value.expiresAt === 'string' ? value.expiresAt : undefined,
    };
  }

  async getJob(jobId: string, requestId: string): Promise<JobEnvelope | null> {
    this.ensureConfigured();
    const base = this.config.controlPlaneBaseUrl as string;
    const value = await fetchJson(`${base}/jobs/${encodeURIComponent(jobId)}`, {
      headers: { 'X-Request-Id': requestId },
    });
    if (!value.job || typeof value.job !== 'object') return null;
    const rawJob = recordValue(value.job);
    if (!rawJob) return null;
    const rawArtifacts = Array.isArray(value.artifacts)
      ? value.artifacts
      : Array.isArray(rawJob.artifacts) ? rawJob.artifacts : [];
    const sanitizedArtifacts = rawArtifacts.map(sanitizeArtifact).filter((artifact): artifact is ArtifactRecord => Boolean(artifact));
    const deliveries = new Map<string, ArtifactDelivery>();
    const artifacts = await Promise.all(sanitizedArtifacts.map(async (artifact) => {
      const delivery = await this.getArtifact(artifact.artifactId, requestId).catch(() => null);
      if (delivery?.downloadUrl) deliveries.set(artifact.artifactId, delivery);
      return { ...artifact, downloadUrl: delivery?.downloadUrl || null };
    }));
    const projectedJob = sanitizeJob(rawJob);
    projectedJob.artifacts = sanitizedArtifacts;
    projectedJob.result = projectJobResult(projectedJob.result, deliveries);
    const status = safeJobStatus(value.status, projectedJob.status);
    return {
      source: 'byteplus',
      status,
      error: publicRemoteErrorMessage(value.error) || projectedJob.error?.message,
      requestId: typeof value.requestId === 'string' ? value.requestId : requestId,
      elapsedMs: typeof value.elapsedMs === 'number' ? value.elapsedMs : 0,
      jobId,
      projectId: typeof value.projectId === 'string' ? value.projectId : projectedJob.projectId,
      job: projectedJob,
      stages: Array.isArray(value.stages) ? sanitizeStages(value.stages) : projectedJob.stages,
      artifacts,
      statusUrl: `/api/jobs/${encodeURIComponent(jobId)}`,
    };
  }

  async createOrResumeJob(input: CreateJobInput): Promise<JobEnvelope> {
    this.ensureConfigured();
    const base = this.config.controlPlaneBaseUrl as string;
    const value = await fetchJson(`${base}/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': input.idempotencyKey },
      body: JSON.stringify(input),
    });
    if (!value.job || typeof value.job !== 'object' || typeof value.jobId !== 'string') throw publicRemoteError();
    const rawJob = recordValue(value.job);
    if (!rawJob || typeof value.jobId !== 'string') throw publicRemoteError();
    const projectedJob = sanitizeJob(rawJob);
    const rawResult = projectedJob.result;
    projectedJob.result = projectJobResult(rawResult, new Map());
    const artifacts = Array.isArray(value.artifacts)
      ? value.artifacts.map(sanitizeArtifact).filter((artifact): artifact is ArtifactRecord => Boolean(artifact)).map((artifact) => ({ ...artifact, downloadUrl: null }))
      : [];
    return {
      source: 'byteplus',
      status: safeJobStatus(value.status, projectedJob.status),
      error: publicRemoteErrorMessage(value.error) || projectedJob.error?.message,
      requestId: typeof value.requestId === 'string' ? value.requestId : input.requestId,
      elapsedMs: typeof value.elapsedMs === 'number' ? value.elapsedMs : 0,
      jobId: value.jobId,
      projectId: typeof value.projectId === 'string' ? value.projectId : projectedJob.projectId,
      job: projectedJob,
      stages: Array.isArray(value.stages) ? sanitizeStages(value.stages) : projectedJob.stages,
      artifacts,
      statusUrl: `/api/jobs/${encodeURIComponent(value.jobId)}`,
    };
  }

  async dispatchJob(input: { jobId: string; payload: Record<string, unknown> }): Promise<void> {
    this.ensureConfigured();
    const base = this.config.controlPlaneBaseUrl as string;
    await fetchJson(`${base}/jobs/${encodeURIComponent(input.jobId)}/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': input.jobId },
      body: JSON.stringify(input.payload),
    });
  }

  async updateJob(job: JobRecord): Promise<void> {
    this.ensureConfigured();
    const base = this.config.controlPlaneBaseUrl as string;
    await fetchJson(`${base}/jobs/${encodeURIComponent(job.jobId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Request-Id': job.requestId },
      body: JSON.stringify({ job }),
    });
  }
}
