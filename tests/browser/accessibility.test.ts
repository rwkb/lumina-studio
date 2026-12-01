import { describe, expect, it } from 'vitest';
import { buildSelectionAvailability } from '@/lib/selection/availability';

describe('configured safe disabled state', () => {
  it('provides a decision status that the step can announce', () => {
    const availability = buildSelectionAvailability('byteplus');
    expect(availability.profiles['instagram-feed-v1'].status).toBe('capability-unavailable');
    expect(availability.profiles['instagram-feed-v1'].reasonCode).toBe('provider_capability_unverified');
  });
});
