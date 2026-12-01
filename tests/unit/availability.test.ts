import { describe, expect, it } from 'vitest';
import { buildSelectionAvailability } from '@/lib/selection/availability';

describe('selection availability', () => {
  it('redacts provider details and marks demo as preview-only', () => {
    const result = buildSelectionAvailability('demo');
    expect(Object.values(result.profiles).every((profile) => profile.status === 'preview-only')).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/endpoint|host|quota|deadline|model/i);
  });
  it('keeps configured choices closed when provider capability evidence is missing', () => {
    const result = buildSelectionAvailability('byteplus');
    expect(result.profiles['instagram-feed-v1'].status).toBe('capability-unavailable');
    expect(result.profiles['custom-v1'].status).toBe('capability-unavailable');
    expect(result.profiles['tiktok-v1'].allowedDurations).toEqual([]);
  });
});
