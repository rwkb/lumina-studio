export type PlatformMode = 'demo' | 'local' | 'byteplus';
export type PlatformSource = 'demo' | 'local' | 'byteplus';
export type JobType = 'script' | 'keyframes' | 'video' | 'assembly';
export type JobStatus = 'queued' | 'running' | 'succeeded' | 'partial' | 'failed' | 'cancelled';
export type StageName = 'script' | 'keyframes' | 'video' | 'assembly';
export type StageStatus = 'queued' | 'running' | 'succeeded' | 'partial' | 'failed';
export type ArtifactKind = 'source-image' | 'keyframe' | 'video' | 'poster' | 'manifest';

export interface PublicError {
  code: string;
  message: string;
}

export interface SelectionSnapshot {
  contractVersion: string;
  platform: string;
  style: string;
  language: string;
  durationSeconds: 15 | 30 | 60;
  keyframeIds: string[];
  selected?: Record<string, string | number | boolean>;
  resolved?: Record<string, string | number | boolean>;
}
export interface SceneResult {
  sceneId: string;
  sourceKeyframeId: string;
  status: 'pending' | 'running' | 'succeeded' | 'failed';
  requestedDurationSeconds: number;
  actualDurationSeconds?: number;
  trimSeconds?: number;
  startSeconds?: number;
  endSeconds?: number;
  artifactId?: string;
  taskId?: string;
  /** Stable provider-create key retained across lease recovery and process crashes. */
  providerIdempotencyKey?: string;
  leaseExpiresAt?: string;
  leaseOwner?: string;
  error?: PublicError;
}
export type Fulfillment = 'fulfilled' | 'partial' | 'preview-only' | 'unavailable';
export interface AssemblyMeasurement { targetDurationSeconds: number; actualDurationSeconds?: number; toleranceSeconds?: number; withinTolerance?: boolean; }
export interface ScenePlanRecord { planId: string; planHash: string; capabilityRevision: string; executionRevision?: string; scenes: SceneResult[]; transitionSeconds: number; targetDurationSeconds: number; }
export interface ProjectRecord {
  projectId: string;
  ownerId?: string;
  createdAt: string;
  updatedAt: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface ArtifactRecord {
  artifactId: string;
  projectId?: string;
  jobId?: string;
  kind: ArtifactKind;
  objectKey: string;
  contentType: string;
  byteSize?: number;
  source: PlatformSource;
  status: 'pending' | 'ready' | 'failed';
  expiresAt?: string;
  deliveryPolicy: 'local-fallback' | 'local-compatibility' | 'signed-tos-cdn';
  createdAt: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface StageRecord {
  stage: StageName;
  status: StageStatus;
  source: PlatformSource;
  error?: PublicError;
  requestId?: string;
  providerRequestId?: string;
  taskId?: string;
  elapsedMs?: number;
  retryCount: number;
  artifactIds: string[];
  updatedAt: string;
}

export interface JobVideoResult {
  videos: Array<{
    id: string;
    title: string;
    platform: string;
    posterUrl: string;
    videoUrl: string;
    caption: string;
    hashtags: string;
    createdAt: string;
    source?: PlatformSource;
    status?: string;
    error?: string;
    requestId?: string;
    taskId?: string;
    elapsedMs?: number;
    artifactId?: string;
    posterArtifactId?: string;
  }>;
  posterErrors?: string[];
  sceneErrors?: string[];
  assembly?: {
    artifactId?: string;
    videoUrl?: string | null;
    [key: string]: unknown;
  };
  generation?: { duration: number; resolution: string };
  selection?: SelectionSnapshot;
  scenes?: SceneResult[];
  fulfillment?: Fulfillment;
  degradationCode?: string;
  assemblyMeasurement?: AssemblyMeasurement;
}

export interface JobRecord {
  jobId: string;
  projectId?: string;
  type: JobType;
  status: JobStatus;
  source: PlatformSource;
  requestId: string;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
  error?: PublicError;
  stages: StageRecord[];
  artifacts: ArtifactRecord[];
  metadata?: Record<string, string | number | boolean>;
  selection?: SelectionSnapshot;
  plan?: ScenePlanRecord;
  fulfillment?: Fulfillment;
  degradationCode?: string;
  retryGeneration?: number;
  checkpoint?: { nextSceneIndex: number; revision: string };
  nextCreateAt?: string;
  assemblyMeasurement?: AssemblyMeasurement;
  telemetry?: Record<string, string | number | boolean>;
  result?: JobVideoResult;
}

export interface ArtifactDelivery {
  artifactId: string;
  downloadUrl: string | null;
  expiresAt?: string;
}

export interface PlatformEnvelope {
  source: PlatformSource;
  status: string;
  error?: string;
  requestId: string;
  elapsedMs: number;
  metadata?: Record<string, unknown>;
}

export interface JobEnvelope extends PlatformEnvelope {
  jobId: string;
  projectId?: string;
  job: JobRecord;
  stages: StageRecord[];
  artifacts: Array<ArtifactRecord & { downloadUrl?: string | null }>;
  statusUrl: string;
}

export interface ArtifactUploadEnvelope extends PlatformEnvelope {
  artifact: ArtifactRecord;
  uploadUrl?: string;
  uploadHeaders?: Record<string, string>;
}

export function serializeJob(record: JobRecord): string {
  return JSON.stringify(record);
}

export function deserializeJob(value: string): JobRecord {
  return JSON.parse(value) as JobRecord;
}
