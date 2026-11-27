import { describe, expect, it } from 'vitest';
import { buildSelectionAvailability } from '@/lib/selection/availability';
describe('configured browser fail closed', () => { it('does not expose an admitted profile without evidence', () => { const result = buildSelectionAvailability('byteplus'); expect(Object.values(result.profiles).some((profile) => profile.status === 'available')).toBe(false); }); });
