import type {
  ArtifactDelivery,
  ArtifactRecord,
  ArtifactUploadEnvelope,
  JobEnvelope,
  JobRecord,
  ProjectRecord,
  StageRecord,
} from './contracts';
import type { PlatformConfig } from './config';

export interface CreateArtifactInput {
  artifactId?: string;
  projectId?: string;
  jobId?: string;
  kind: ArtifactRecord['kind'];
  contentType: string;
  byteSize?: number;
  filename?: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface CreateJobInput {
  projectId?: string;
  type: JobRecord['type'];
  requestId: string;
  idempotencyKey: string;
  metadata?: Record<string, string | number | boolean>;
  selection?: import('./contracts').SelectionSnapshot;
}

export interface DispatchJobInput {
  jobId: string;
  payload: Record<string, unknown>;
}

export interface CompleteArtifactInput {
  artifactId: string;
  requestId: string;
  outcome: 'ready' | 'failed';
  attestation?: { observedContentType: string; observedByteSize: number; observedMagicBytes: string; sha256: string };
}

export interface ArtifactOwnershipScope {
  projectId?: string;
  jobId?: string;
}

export interface PlatformAdapter {
  readonly config: PlatformConfig;
  createArtifact(input: CreateArtifactInput): Promise<ArtifactUploadEnvelope>;
  getArtifact(artifactId: string, requestId: string, scope?: ArtifactOwnershipScope): Promise<ArtifactDelivery | null>;
  getJob(jobId: string, requestId: string): Promise<JobEnvelope | null>;
  createOrResumeJob(input: CreateJobInput): Promise<JobEnvelope>;
  dispatchJob?(input: DispatchJobInput): Promise<void>;
  updateJob?(job: JobRecord, condition?: {
    planHash?: string;
    sceneId?: string;
    leaseOwner?: string;
    leaseExpiresAt?: string;
  }): Promise<void>;
  /** Atomically leases a pending scene before any provider task is created. */
  claimScene?(input: { jobId: string; sceneId: string; leaseOwner: string; leaseExpiresAt: string; idempotencyKey: string }): Promise<boolean>;
  /**
   * Explicit, idempotent completion transition for a signed artifact upload. When present,
   * the adapter must verify the remote record atomically advanced to the requested outcome
   * before returning; callers treat an unconfirmed transition as upload failure.
   */
  completeArtifact?(input: CompleteArtifactInput): Promise<ArtifactRecord>;
  /** Reads authoritative stored-object metadata before a ready transition. */
  attestArtifact?(input: { artifactId: string; requestId: string }): Promise<CompleteArtifactInput['attestation']>;
}

export interface AdapterErrorShape {
  source: 'local' | 'demo' | 'byteplus';
  status: 'error';
  error: string;
  requestId: string;
  elapsedMs: number;
  metadata?: Record<string, unknown>;
}

export class PlatformAdapterError extends Error {
  readonly publicMessage: string;
  readonly statusCode: number;

  constructor(publicMessage: string, statusCode = 503) {
    super(publicMessage);
    this.name = 'PlatformAdapterError';
    this.publicMessage = publicMessage;
    this.statusCode = statusCode;
  }
}

export function isAdapterError(error: unknown): error is PlatformAdapterError {
  return error instanceof PlatformAdapterError;
}

export function stageUrl(requestUrl: string, jobId: string): string {
  return new URL(`/api/jobs/${encodeURIComponent(jobId)}`, requestUrl).toString();
}

export type { ArtifactRecord, JobEnvelope, JobRecord, ProjectRecord, StageRecord };
