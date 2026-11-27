import { describe, expect, it } from 'vitest';
import { publicJobProjection } from '@/lib/selection/telemetry';
describe('public job projection', () => { it('keeps selected metadata while removing provider details', () => { const result = publicJobProjection({ selected: { duration: 15 }, capabilityRevision: 'fixture', endpoint: 'https://provider.example.test', prompt: 'secret' }); expect(result.selected).toEqual({ duration: 15 }); expect(result.endpoint).toBeUndefined(); expect(result.prompt).toBeUndefined(); }); });
