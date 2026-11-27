import { describe, expect, it } from 'vitest';
import { DEFAULT_SELECTION, DURATION_LABELS, KEYFRAME_LABELS, LANGUAGE_LABELS, PLATFORM_LABELS, SELECTION_CONTRACT_VERSION, STYLE_LABELS, resolveSelection } from '@/lib/selection/contract';
import { PLATFORM_PROFILES } from '@/lib/selection/platform-profiles';
import { STYLE_PROFILES } from '@/lib/selection/style-profiles';

describe('selection-v1 registry', () => {
  it('contains the compatibility labels and canonical order', () => {
    expect(SELECTION_CONTRACT_VERSION).toBe('selection-v1');
    expect(PLATFORM_LABELS).toHaveLength(6); expect(STYLE_LABELS).toHaveLength(5);
    expect(DURATION_LABELS).toEqual(['15s', '30s', '60s']); expect(LANGUAGE_LABELS).toHaveLength(3);
    expect(KEYFRAME_LABELS).toEqual(['Hero Close-up', 'Lifestyle', 'Dynamic Shot', 'End Frame']);
    expect(PLATFORM_PROFILES.map((profile) => profile.label)).toEqual(PLATFORM_LABELS);
    expect(STYLE_PROFILES.map((profile) => profile.label)).toEqual(STYLE_LABELS);
  });
  it('rejects custom fields outside the Custom platform and approved raster registry', () => {
    expect(() => resolveSelection({ platform: 'TikTok', style: 'Clean Luxury', duration: '30s', language: 'English', custom: { aspectRatio: '9:16', width: 1, height: 1, safeZone: { top: 5, right: 5, bottom: 5, left: 5 }, captionLimit: 220, hashtagCount: 5, ctaPlacement: 'closing', thumbnailFocus: 'center' } })).toThrow();
  });
});
