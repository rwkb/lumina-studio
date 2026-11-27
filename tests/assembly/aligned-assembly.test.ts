import { describe, expect, it } from 'vitest';
import { durationTolerance, isWithinDurationTolerance } from '@/lib/video/assembly-plan';
describe('aligned assembly tolerance', () => { it('rejects missing or out-of-tolerance measurements', () => { expect(isWithinDurationTolerance(15, 15, 30)).toBe(true); expect(isWithinDurationTolerance(15.11, 15, 30)).toBe(false); expect(durationTolerance(24)).toBe(0.1); }); });
