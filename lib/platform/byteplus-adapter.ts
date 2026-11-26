import { isConfiguredBoundaryUrl } from './artifact-url-policy';
import { isConfiguredBytePlus, type PlatformConfig } from './config';
import type {
  ArtifactDelivery,
  ArtifactUploadEnvelope,
  JobEnvelope,
  JobRecord,
} from './contracts';
import {
  PlatformAdapterError,
  type CreateArtifactInput,
  type CreateJobInput,
  type PlatformAdapter,
} from './adapters';

const REQUEST_TIMEOUT_MS = 10_000;

function publicRemoteError(): PlatformAdapterError {
  return new PlatformAdapterError('BytePlus platform service is unavailable', 503);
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
      error: typeof value.error === 'string' ? value.error : undefined,
      requestId: typeof value.requestId === 'string' ? value.requestId : crypto.randomUUID(),
      elapsedMs: typeof value.elapsedMs === 'number' ? value.elapsedMs : 0,
      artifact,
      ...(uploadUrl ? { uploadUrl } : {}),
      uploadHeaders: typeof value.uploadHeaders === 'object' && value.uploadHeaders ? value.uploadHeaders as Record<string, string> : undefined,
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
    const artifacts = Array.isArray(value.artifacts)
      ? await Promise.all(value.artifacts.map(async (artifact) => {
          const item = artifact as JobEnvelope['artifacts'][number];
          const delivery = typeof item.artifactId === 'string'
            ? await this.getArtifact(item.artifactId, requestId).catch(() => null)
            : null;
          return { ...item, downloadUrl: delivery?.downloadUrl || null };
        }))
      : [];
    return {
      source: 'byteplus',
      status: typeof value.status === 'string' ? value.status : job.status,
      error: typeof value.error === 'string' ? value.error : undefined,
      requestId: typeof value.requestId === 'string' ? value.requestId : requestId,
      elapsedMs: typeof value.elapsedMs === 'number' ? value.elapsedMs : 0,
      jobId,
      projectId: typeof value.projectId === 'string' ? value.projectId : job.projectId,
      job,
      stages: Array.isArray(value.stages) ? value.stages as JobEnvelope['stages'] : job.stages,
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
    return {
      source: 'byteplus',
      status: typeof value.status === 'string' ? value.status : job.status,
      error: typeof value.error === 'string' ? value.error : undefined,
      requestId: typeof value.requestId === 'string' ? value.requestId : input.requestId,
      elapsedMs: typeof value.elapsedMs === 'number' ? value.elapsedMs : 0,
      jobId: value.jobId,
      projectId: typeof value.projectId === 'string' ? value.projectId : job.projectId,
      job,
      stages: Array.isArray(value.stages) ? value.stages as JobEnvelope['stages'] : job.stages,
      artifacts: Array.isArray(value.artifacts) ? value.artifacts as JobEnvelope['artifacts'] : [],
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
