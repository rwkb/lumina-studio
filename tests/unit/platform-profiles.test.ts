import { describe, expect, it } from 'vitest';
import { PLATFORM_PROFILES } from '@/lib/selection/platform-profiles';
import { STYLE_PROFILES } from '@/lib/selection/style-profiles';

describe('profile completeness', () => {
  it('has exact product-owned output records', () => {
    expect(PLATFORM_PROFILES.find((profile) => profile.id === 'instagram-feed-v1')?.output).toEqual({ aspectRatio: '4:5', width: 1080, height: 1350 });
    expect(PLATFORM_PROFILES.every((profile) => profile.allowedTotals.length === 3)).toBe(true);
  });
  it('keeps all structured style direction fields', () => {
    expect(STYLE_PROFILES.every((profile) => profile.negativePrompts.length > 0 && profile.fallbackPresentation.includes('preview'))).toBe(true);
  });
});
