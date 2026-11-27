import { readFile } from 'node:fs/promises';
import { z } from 'zod';

export const EXECUTION_CAPABILITY_SCHEMA = 'seedreel-execution-v1' as const;
export const executionCapabilitySchema = z.object({
  schemaVersion: z.literal(EXECUTION_CAPABILITY_SCHEMA),
  verificationStatus: z.literal('verified'),
  revision: z.string().regex(/^[A-Za-z0-9._:-]{8,256}$/),
  verifiedAt: z.string().datetime({ offset: true }),
  expiresAt: z.string().datetime({ offset: true }),
  durableContinuation: z.literal(true),
  workerDeadlineSeconds: z.number().int().positive().max(86_400),
  requestReserveSeconds: z.number().int().positive().max(86_400),
  checkpointReserveSeconds: z.number().int().positive().max(86_400),
  mediaIngestProbeSecondsPerScene: z.number().positive().finite().max(86_400),
  assemblyReserveSeconds: z.number().int().positive().max(86_400),
  maxJobWallSeconds: z.number().int().positive().max(604_800),
  evidence: z.object({ revision: z.string().min(1).max(256), source: z.literal('read-only-iga-runtime') }),
}).superRefine((manifest, ctx) => {
  if (manifest.maxJobWallSeconds < manifest.workerDeadlineSeconds) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['maxJobWallSeconds'], message: 'job wall time must cover one worker invocation' });
});
export type ExecutionCapabilityManifest = z.infer<typeof executionCapabilitySchema>;
export interface ExecutionCapabilityLoadResult { manifest?: ExecutionCapabilityManifest; code?: 'provider_capability_unverified'; reason?: string; }

export function parseExecutionCapabilities(value: unknown, now = new Date()): ExecutionCapabilityLoadResult {
  const parsed = executionCapabilitySchema.safeParse(value);
  if (!parsed.success) return { code: 'provider_capability_unverified', reason: 'execution capability manifest is invalid' };
  const verified = Date.parse(parsed.data.verifiedAt);
  const expires = Date.parse(parsed.data.expiresAt);
  if (!Number.isFinite(verified) || !Number.isFinite(expires) || expires <= verified || now.getTime() >= expires) return { code: 'provider_capability_unverified', reason: 'execution capability evidence is absent or stale' };
  return { manifest: parsed.data };
}
export const parseExecutionCapabilityManifest = parseExecutionCapabilities;

async function readSource(env: NodeJS.ProcessEnv): Promise<unknown> {
  const inline = env.SEEDREEL_EXECUTION_CAPABILITIES_JSON;
  const file = env.SEEDREEL_EXECUTION_CAPABILITIES_FILE;
  if (inline && file) throw new Error('execution capability manifest has multiple sources');
  if (inline) return JSON.parse(inline);
  if (file) return JSON.parse(await readFile(file, 'utf8'));
  return undefined;
}
export async function loadExecutionCapabilities(env: NodeJS.ProcessEnv = process.env, now = new Date()): Promise<ExecutionCapabilityLoadResult> {
  try {
    const value = await readSource(env);
    return value === undefined ? { code: 'provider_capability_unverified', reason: 'execution capability evidence is not configured' } : parseExecutionCapabilities(value, now);
  } catch {
    return { code: 'provider_capability_unverified', reason: 'execution capability manifest could not be loaded' };
  }
}
export const loadExecutionCapabilityManifest = loadExecutionCapabilities;
