import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { isDecisionUnresolved } from '@/lib/selection/decision-gates';

export const SEEDANCE_CAPABILITY_SCHEMA = 'seedance-capability-v1' as const;
const ratioSchema = z.enum(['9:16', '4:5', '3:4', '1:1', '16:9']);
const positiveInt = z.number().int().positive();

export const seedanceCapabilitySchema = z.object({
  schemaVersion: z.literal(SEEDANCE_CAPABILITY_SCHEMA),
  verificationStatus: z.literal('verified'),
  revision: z.string().regex(/^[A-Za-z0-9._:-]{8,256}$/),
  verifiedAt: z.string().datetime({ offset: true }),
  expiresAt: z.string().datetime({ offset: true }),
  region: z.string().trim().min(1).max(64),
  endpointOrigin: z.string().url().refine((value) => new URL(value).protocol === 'https:'),
  modelId: z.string().trim().min(1).max(128),
  duration: z.object({ unit: z.literal('seconds'), acceptedValues: z.array(z.number().positive().finite()).min(1).max(32) }),
  maxScenes: positiveInt.max(12),
  frameRate: z.number().positive().finite().min(1).max(120),
  execution: z.object({ maxConcurrentTasks: positiveInt.max(64), maxCreatesPerMinute: positiveInt.max(10_000), perTaskDeadlineSeconds: positiveInt.max(86_400) }),
  outputs: z.array(z.object({ aspectRatio: ratioSchema, width: positiveInt.max(8_192), height: positiveInt.max(8_192), providerResolution: z.string().trim().min(1).max(64) })).min(1).max(16),
  imageInput: z.object({ encoder: z.string().regex(/^[a-z0-9-]+$/) }),
  taskCreate: z.object({ encoder: z.string().regex(/^[a-z0-9-]+$/) }),
  taskStatus: z.object({ decoder: z.string().regex(/^[a-z0-9-]+$/) }),
  output: z.object({ contentTypes: z.tuple([z.literal('video/mp4')]), hostAllowlist: z.array(z.string().min(1).max(253)).min(1).max(32), observedUrlTtlSeconds: positiveInt.max(86_400).optional() }),
  evidence: z.object({ contractTestVersion: z.string().min(1).max(128), redactedFixtureSha256: z.string().regex(/^[a-f0-9]{64}$/) }),
}).superRefine((manifest, ctx) => {
  const accepted = [...manifest.duration.acceptedValues].sort((a, b) => a - b);
  if (accepted.some((value, index) => index > 0 && value === accepted[index - 1])) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['duration', 'acceptedValues'], message: 'accepted durations must be unique' });
  const seen = new Set<string>();
  for (const output of manifest.outputs) {
    const key = `${output.aspectRatio}:${output.width}x${output.height}`;
    if (seen.has(key)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['outputs'], message: 'outputs must be unique' });
    seen.add(key);
    const [w, h] = output.aspectRatio.split(':').map(Number);
    if (Math.abs(output.width / output.height - w / h) > 0.03) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['outputs'], message: 'output raster does not match aspect ratio' });
  }
});

export type SeedanceCapabilityManifest = z.infer<typeof seedanceCapabilitySchema>;
export interface CapabilityLoadResult { manifest?: SeedanceCapabilityManifest; code?: 'provider_capability_unverified'; reason?: string; }

function validateFresh(manifest: SeedanceCapabilityManifest, now = new Date()): CapabilityLoadResult {
  const verified = Date.parse(manifest.verifiedAt);
  const expires = Date.parse(manifest.expiresAt);
  if (!Number.isFinite(verified) || !Number.isFinite(expires) || expires <= verified || now.getTime() >= expires) return { code: 'provider_capability_unverified', reason: 'provider capability evidence is absent or stale' };
  if (manifest.imageInput.encoder !== 'modelark-content-v1' || manifest.taskCreate.encoder !== 'modelark-content-v1' || manifest.taskStatus.decoder !== 'modelark-task-v1') return { code: 'provider_capability_unverified', reason: 'provider encoder or decoder is not approved' };
  const configuredOrigin = process.env.BYTEPLUS_API_BASE ? new URL(process.env.BYTEPLUS_API_BASE).origin : undefined;
  if (configuredOrigin && configuredOrigin !== new URL(manifest.endpointOrigin).origin) return { code: 'provider_capability_unverified', reason: 'provider endpoint does not match configured origin' };
  if (process.env.BYTEPLUS_REGION && process.env.BYTEPLUS_REGION !== manifest.region) return { code: 'provider_capability_unverified', reason: 'provider region does not match configured region' };
  return { manifest };
}

export function parseSeedanceCapabilities(value: unknown, now = new Date()): CapabilityLoadResult {
  const parsed = seedanceCapabilitySchema.safeParse(value);
  return parsed.success ? validateFresh(parsed.data, now) : { code: 'provider_capability_unverified', reason: 'provider capability manifest is invalid' };
}
export const parseSeedanceCapabilityManifest = parseSeedanceCapabilities;

async function readSource(env: NodeJS.ProcessEnv): Promise<unknown> {
  const inline = env.SEEDREEL_SEEDANCE_CAPABILITIES_JSON;
  const file = env.SEEDREEL_SEEDANCE_CAPABILITIES_FILE;
  if (inline && file) throw new Error('provider capability manifest has multiple sources');
  if (inline) return JSON.parse(inline);
  if (file) return JSON.parse(await readFile(file, 'utf8'));
  return undefined;
}

export async function loadSeedanceCapabilities(env: NodeJS.ProcessEnv = process.env, now = new Date()): Promise<CapabilityLoadResult> {
  try {
    const value = await readSource(env);
    return value === undefined ? { code: 'provider_capability_unverified', reason: 'provider capability evidence is not configured' } : parseSeedanceCapabilities(value, now);
  } catch {
    return { code: 'provider_capability_unverified', reason: 'provider capability manifest could not be loaded' };
  }
}
export function capabilityRevisionHash(manifest: SeedanceCapabilityManifest): string { return createHash('sha256').update(JSON.stringify(manifest)).digest('hex'); }
export function capabilityEvidenceApproved(manifest: SeedanceCapabilityManifest): boolean {
  // DEC-007 has no reviewed evidence record yet. A manifest string cannot approve
  // provider work, regardless of operator environment flags or fixture contents.
  return !isDecisionUnresolved('DEC-007') && manifest.evidence.contractTestVersion === 'seedance-contract-v2';
}
