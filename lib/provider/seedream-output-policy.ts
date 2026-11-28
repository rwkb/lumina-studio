import { readFile } from 'node:fs/promises';
import { z } from 'zod';

export const SEEDREAM_OUTPUT_POLICY_SCHEMA = 'seedream-output-v1' as const;
const policySchema = z.object({
  schemaVersion: z.literal(SEEDREAM_OUTPUT_POLICY_SCHEMA),
  verificationStatus: z.literal('verified'),
  revision: z.string().regex(/^[A-Za-z0-9._:-]{8,256}$/),
  verifiedAt: z.string().datetime({ offset: true }),
  expiresAt: z.string().datetime({ offset: true }),
  provider: z.literal('seedream'),
  hostAllowlist: z.array(z.string().min(1).max(253)).min(1).max(32),
  contentTypes: z.array(z.enum(['image/jpeg', 'image/png', 'image/webp'])).min(1).max(3),
}).superRefine((policy, ctx) => {
  if (Date.parse(policy.expiresAt) <= Date.parse(policy.verifiedAt)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['expiresAt'], message: 'policy expiry must follow verification' });
});
export type SeedreamOutputPolicy = z.infer<typeof policySchema>;

export async function loadSeedreamOutputPolicy(env: NodeJS.ProcessEnv = process.env, now = new Date()): Promise<{ policy?: SeedreamOutputPolicy; code?: 'provider_capability_unverified'; reason?: string }> {
  try {
    const inline = env.SEEDREEL_SEEDREAM_OUTPUT_POLICY_JSON;
    const file = env.SEEDREEL_SEEDREAM_OUTPUT_POLICY_FILE;
    if (inline && file) return { code: 'provider_capability_unverified', reason: 'Seedream output policy has multiple sources' };
    const raw = inline ? JSON.parse(inline) : file ? JSON.parse(await readFile(file, 'utf8')) : undefined;
    const parsed = policySchema.safeParse(raw);
    if (!parsed.success || Date.parse(parsed.data.verifiedAt) > now.getTime() || Date.parse(parsed.data.expiresAt) <= now.getTime()) return { code: 'provider_capability_unverified', reason: 'Seedream output policy is absent or stale' };
    return { policy: parsed.data };
  } catch {
    return { code: 'provider_capability_unverified', reason: 'Seedream output policy could not be loaded' };
  }
}
