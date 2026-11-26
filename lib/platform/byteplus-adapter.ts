import { isConfiguredBoundaryUrl } from './artifact-url-policy';
import { isConfiguredBytePlus, type PlatformConfig } from './config';
import type {
  ArtifactDelivery,
  ArtifactUploadEnvelope,
  JobEnvelope,
  JobRecord,
  JobVideoResult,
  StageRecord,
} from './contracts';
import {
  PlatformAdapterError,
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

function sanitizeResult(result: JobVideoResult | undefined): JobVideoResult | undefined {
  if (!result) return undefined;
  return {
    ...result,
    videos: Array.isArray(result.videos)
      ? result.videos.map((video) => ({
          ...video,
          ...(video.error ? { error: PUBLIC_REMOTE_ERROR } : {}),
        }))
      : [],
    ...(result.assembly
      ? {
          assembly: (() => {
            const { error: _error, ...assembly } = result.assembly;
            return { ...assembly, ...(_error ? { error: PUBLIC_REMOTE_ERROR } : {}) };
          })(),
        }
      : {}),
  };
}

function sanitizeStages(value: unknown): StageRecord[] {
  if (!Array.isArray(value)) return [];
  return (value as StageRecord[]).map((stage) => ({
    ...stage,
    ...(stage.error ? { error: safePublicError(stage.error) } : {}),
  }));
}

function sanitizeJob(job: JobRecord): JobRecord {
  return {
    ...job,
    ...(job.error ? { error: safePublicError(job.error) } : {}),
    stages: job.stages.map((stage) => ({
      ...stage,
      ...(stage.error ? { error: safePublicError(stage.error) } : {}),
    })),
    result: sanitizeResult(job.result),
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
  if (typeof value !== 'string' || !baseUrl) return undefined;
  try {
    const actual = new URL(value);
    const expected = new URL(baseUrl);
    return actual.protocol === 'https:' && actual.origin === expected.origin
      && actual.pathname.startsWith(`${expected.pathname.replace(/\/$/, '')}/`)
      ? value
      : undefined;
  } catch {
    return undefined;
  }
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
      }),
    });
    const artifact = value.artifact as ArtifactUploadEnvelope['artifact'] | undefined;
    if (!artifact || typeof artifact.artifactId !== 'string' || artifact.deliveryPolicy !== 'signed-tos-cdn') {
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

  async getArtifact(artifactId: string, requestId: string): Promise<ArtifactDelivery | null> {
    this.ensureConfigured();
    const base = this.config.artifactDeliveryBaseUrl as string;
    const value = await fetchJson(`${base}/artifacts/${encodeURIComponent(artifactId)}/download`, {
      headers: { 'X-Request-Id': requestId },
    });
    const downloadUrl = requiredUrl(value.downloadUrl, this.config.artifactDeliveryBaseUrl);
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
    const job = value.job as JobRecord;
    const rawArtifacts = Array.isArray(value.artifacts)
      ? value.artifacts
      : Array.isArray(job.artifacts) ? job.artifacts : [];
    const deliveries = new Map<string, ArtifactDelivery>();
    const artifacts = await Promise.all(rawArtifacts.map(async (artifact) => {
      const item = artifact as JobEnvelope['artifacts'][number];
      const delivery = typeof item.artifactId === 'string'
        ? await this.getArtifact(item.artifactId, requestId).catch(() => null)
        : null;
      if (delivery?.downloadUrl) deliveries.set(item.artifactId, delivery);
      return { ...item, downloadUrl: delivery?.downloadUrl || null };
    }));
    const projectedJob = sanitizeJob({
      ...job,
      stages: sanitizeStages(job.stages),
      artifacts: artifacts.map(({ downloadUrl: _downloadUrl, ...artifact }) => artifact),
      result: projectJobResult(job.result, deliveries),
    });
    return {
      source: 'byteplus',
      status: typeof value.status === 'string' ? value.status : projectedJob.status,
      error: publicRemoteErrorMessage(value.error),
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
    const job = value.job as JobRecord;
    const projectedJob = sanitizeJob({
      ...job,
      stages: sanitizeStages(job.stages),
      result: projectJobResult(job.result, new Map()),
    });
    return {
      source: 'byteplus',
      status: typeof value.status === 'string' ? value.status : projectedJob.status,
      error: publicRemoteErrorMessage(value.error),
      requestId: typeof value.requestId === 'string' ? value.requestId : input.requestId,
      elapsedMs: typeof value.elapsedMs === 'number' ? value.elapsedMs : 0,
      jobId: value.jobId,
      projectId: typeof value.projectId === 'string' ? value.projectId : projectedJob.projectId,
      job: projectedJob,
      stages: Array.isArray(value.stages) ? sanitizeStages(value.stages) : projectedJob.stages,
      artifacts: Array.isArray(value.artifacts) ? value.artifacts.map((artifact) => {
        const item = artifact as JobEnvelope['artifacts'][number];
        return { ...item, downloadUrl: null };
      }) : [],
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
