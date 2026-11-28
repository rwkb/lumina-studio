import type { SeedanceCapabilityManifest } from './seedance-capabilities';

export const SEEDANCE_CONTENT_ENCODER = 'modelark-content-v1' as const;
export const SEEDANCE_TASK_DECODER = 'modelark-task-v1' as const;

export interface PlannedSceneInput {
  sceneId: string;
  sourceKeyframeId: string;
  requestedDurationSeconds: number;
  prompt: string;
  imageUrl: string;
  idempotencyKey?: string;
  output: { aspectRatio: string; width: number; height: number; providerResolution: string };
}

export interface EncodedSeedanceTask {
  model: string;
  content: Array<{ type: 'text'; text: string } | { type: 'image'; image: { url: string } }>;
  duration: number;
  resolution: string;
}

export function encodeSeedanceScene(scene: PlannedSceneInput, capability: SeedanceCapabilityManifest): EncodedSeedanceTask {
  if (capability.taskCreate.encoder !== SEEDANCE_CONTENT_ENCODER || capability.imageInput.encoder !== SEEDANCE_CONTENT_ENCODER) throw new Error('provider_capability_unverified');
  const output = capability.outputs.find((candidate) => candidate.aspectRatio === scene.output.aspectRatio && candidate.width === scene.output.width && candidate.height === scene.output.height && candidate.providerResolution === scene.output.providerResolution);
  if (!output) throw new Error('provider_capability_unverified');
  if (!Number.isFinite(scene.requestedDurationSeconds) || !scene.imageUrl.startsWith('https://')) throw new Error('invalid_seedance_scene');
  return {
    model: capability.modelId,
    content: [{ type: 'text', text: scene.prompt }, { type: 'image', image: { url: scene.imageUrl } }],
    duration: scene.requestedDurationSeconds,
    resolution: output.providerResolution,
  };
}

export function assertSeedanceDecoder(capability: SeedanceCapabilityManifest): void {
  if (capability.taskStatus.decoder !== SEEDANCE_TASK_DECODER) throw new Error('provider_capability_unverified');
}
