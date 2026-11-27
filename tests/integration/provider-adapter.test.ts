import { describe, expect, it } from 'vitest';
import { loadSeedanceCapabilities } from '@/lib/provider/seedance-capabilities';
import { loadExecutionCapabilities } from '@/lib/platform/execution-capabilities';
describe('provider adapter capability boundary', () => { it('blocks absent production evidence without calls', async () => { const provider = await loadSeedanceCapabilities({} as NodeJS.ProcessEnv); const execution = await loadExecutionCapabilities({} as NodeJS.ProcessEnv); expect(provider.manifest).toBeUndefined(); expect(execution.manifest).toBeUndefined(); expect(provider.code).toBe('provider_capability_unverified'); }); });
