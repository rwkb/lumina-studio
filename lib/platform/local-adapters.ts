import { isArtifactUrlAllowed } from './artifact-url-policy';
import type { PlatformConfig } from './config';
import type {
  ArtifactDelivery,
  ArtifactRecord,
  ArtifactUploadEnvelope,
  JobEnvelope,
  JobRecord,
  StageRecord,
} from './contracts';
import {
  PlatformAdapterError,
  type CreateArtifactInput,
  type CreateJobInput,
  type CompleteArtifactInput,
  type PlatformAdapter,
  type ArtifactOwnershipScope,
} from './adapters';

const artifacts = new Map<string, ArtifactRecord>();
const jobs = new Map<string, JobRecord>();
const idempotentJobs = new Map<string, string>();

function now(): string {
  return new Date().toISOString();
}

function localSource(config: PlatformConfig): 'local' | 'demo' {
  return config.mode === 'demo' ? 'demo' : 'local';
}

function artifactUrl(record: ArtifactRecord): string | null {
  if (record.status !== 'ready') return null;
  if (record.objectKey.startsWith('fallbacks/')) return `/${record.objectKey}`;
  return null;
}

function envelope(record: JobRecord): JobEnvelope {
  return {
    source: record.source,
    status: record.status,
    error: record.error?.message,
    requestId: record.requestId,
    elapsedMs: 0,
    jobId: record.jobId,
    projectId: record.projectId,
    job: record,
    stages: record.stages,
    artifacts: record.artifacts.map((artifact) => ({
      ...artifact,
      downloadUrl: artifactUrl(artifact),
    })),
    statusUrl: `/api/jobs/${encodeURIComponent(record.jobId)}`,
  };
}

function localArtifact(input: CreateArtifactInput, source: 'local' | 'demo'): ArtifactRecord {
  const artifactId = input.artifactId || crypto.randomUUID();
  const isVideo = input.kind === 'video';
  const objectKey = isVideo ? 'fallbacks/sample-video.mp4' : `local/${artifactId}${input.filename ? `-${input.filename.replace(/[^a-zA-Z0-9_.-]/g, '')}` : ''}`;
  const record: ArtifactRecord = {
    artifactId,
    projectId: input.projectId,
    jobId: input.jobId,
    kind: input.kind,
    objectKey,
    contentType: input.contentType,
    byteSize: input.byteSize,
    source,
    status: isVideo ? 'ready' : 'pending',
    deliveryPolicy: isVideo ? 'local-fallback' : 'local-compatibility',
    createdAt: now(),
    metadata: input.metadata,
  };
  artifacts.set(artifactId, record);
  return record;
}

export class LocalPlatformAdapter implements PlatformAdapter {
  readonly config: PlatformConfig;

  constructor(config: PlatformConfig) {
    if (config.mode !== 'local' && config.mode !== 'demo') {
      throw new PlatformAdapterError('Local adapter cannot be used for BytePlus mode', 500);
    }
    this.config = config;
  }

  async createArtifact(input: CreateArtifactInput): Promise<ArtifactUploadEnvelope> {
    const startedAt = Date.now();
    const source = localSource(this.config);
    const artifact = localArtifact(input, source);
    const downloadUrl = artifactUrl(artifact);
    return {
      source,
      status: artifact.status === 'ready' ? 'success' : 'partial',
      requestId: crypto.randomUUID(),
      elapsedMs: Date.now() - startedAt,
      artifact,
      ...(downloadUrl && isArtifactUrlAllowed(downloadUrl, this.config) ? { uploadUrl: downloadUrl } : {}),
      metadata: { adapter: source, localOnly: true },
    };
  }

  async getArtifact(artifactId: string, _requestId: string, scope?: ArtifactOwnershipScope): Promise<ArtifactDelivery | null> {
    const artifact = artifacts.get(artifactId);
    if (!artifact || (scope?.projectId !== undefined && artifact.projectId !== scope.projectId) || (scope?.jobId !== undefined && artifact.jobId !== scope.jobId)) return null;
    return { artifactId, downloadUrl: artifactUrl(artifact), expiresAt: artifact.expiresAt };
  }

  async getJob(jobId: string, _requestId: string): Promise<JobEnvelope | null> {
    const job = jobs.get(jobId);
    return job ? envelope(job) : null;
  }

  async createOrResumeJob(input: CreateJobInput): Promise<JobEnvelope> {
    const existingId = idempotentJobs.get(input.idempotencyKey);
    if (existingId) {
      const existing = jobs.get(existingId);
      if (existing) return envelope(existing);
    }
    const timestamp = now();
    const job: JobRecord = {
      jobId: crypto.randomUUID(),
      projectId: input.projectId,
      type: input.type,
      status: 'queued',
      source: localSource(this.config),
      requestId: input.requestId,
      idempotencyKey: input.idempotencyKey,
      createdAt: timestamp,
      updatedAt: timestamp,
      stages: [],
      artifacts: [],
      metadata: input.metadata,
      ...(input.selection ? { selection: input.selection } : {}),
    };
    jobs.set(job.jobId, job);
    idempotentJobs.set(input.idempotencyKey, job.jobId);
    return envelope(job);
  }

  async updateJob(job: JobRecord, condition?: { planHash?: string; sceneId?: string; leaseOwner?: string; leaseExpiresAt?: string }): Promise<void> {
    const current = jobs.get(job.jobId);
    if (!current) throw new PlatformAdapterError('Job update is unavailable', 404);
    if (condition?.planHash && current.plan?.planHash !== condition.planHash) throw new PlatformAdapterError('Job revision is stale', 409);
    if (condition?.sceneId) {
      const scene = current.plan?.scenes.find((item) => item.sceneId === condition.sceneId);
      if (!scene || scene.leaseOwner !== condition.leaseOwner || scene.leaseExpiresAt !== condition.leaseExpiresAt || Date.parse(scene.leaseExpiresAt || '') <= Date.now()) throw new PlatformAdapterError('Scene lease is stale', 409);
    }
    jobs.set(job.jobId, job);
  }

  async claimScene(input: { jobId: string; sceneId: string; leaseOwner: string; leaseExpiresAt: string; idempotencyKey: string }): Promise<boolean> {
    const job = jobs.get(input.jobId);
    if (!job) return false;
    const scene = job.plan?.scenes.find((item) => item.sceneId === input.sceneId);
    if (!scene || scene.status !== 'pending') return false;
    scene.status = 'running';
    scene.leaseOwner = input.leaseOwner;
    scene.leaseExpiresAt = input.leaseExpiresAt;
    job.updatedAt = now();
    jobs.set(job.jobId, job);
    return true;
  }
  async attestArtifact(input: { artifactId: string; requestId: string }): Promise<CompleteArtifactInput['attestation']> {
    const artifact = artifacts.get(input.artifactId);
    if (!artifact || artifact.status !== 'pending') throw new PlatformAdapterError('Artifact attestation is unavailable', 409);
    const metadata = artifact.metadata || {};
    if (typeof metadata.observedContentType !== 'string' || typeof metadata.observedByteSize !== 'number' || typeof metadata.observedMagicBytes !== 'string' || typeof metadata.sha256 !== 'string') throw new PlatformAdapterError('Artifact attestation is unavailable', 409);
    return { observedContentType: metadata.observedContentType, observedByteSize: metadata.observedByteSize, observedMagicBytes: metadata.observedMagicBytes, sha256: metadata.sha256 };
  }

  async completeArtifact(input: CompleteArtifactInput): Promise<ArtifactRecord> {
    const artifact = artifacts.get(input.artifactId);
    if (!artifact || artifact.status !== 'pending') throw new PlatformAdapterError('Artifact completion is unavailable', 409);
    if (input.outcome === 'ready') {
      const metadata = artifact.metadata || {};
      const attestation = input.attestation;
      if (!attestation || attestation.observedContentType !== artifact.contentType || attestation.observedByteSize !== artifact.byteSize || typeof attestation.observedMagicBytes !== 'string' || typeof attestation.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(attestation.sha256)
        || metadata.observedContentType !== attestation.observedContentType || metadata.observedByteSize !== attestation.observedByteSize || metadata.observedMagicBytes !== attestation.observedMagicBytes || metadata.sha256 !== attestation.sha256) throw new PlatformAdapterError('Artifact attestation is invalid', 400);
    }
    artifact.status = input.outcome;
    artifacts.set(artifact.artifactId, artifact);
    return artifact;
  }

}

export function resetLocalAdapterState(): void {
  artifacts.clear();
  jobs.clear();
  idempotentJobs.clear();
}
