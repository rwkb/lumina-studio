import { describe, expect, it } from 'vitest';
import { buildDemoResult } from '@/lib/selection/demo';
import { resolveSelection, PLATFORM_LABELS, STYLE_LABELS, DURATION_LABELS, LANGUAGE_LABELS, CTA_PLACEMENTS } from '@/lib/selection/contract';

const product = { imageUrl: null, imageSource: null, name: 'Serum', description: 'A product description', brandNotes: '', platform: 'TikTok' as const, style: 'Clean Luxury' as const, duration: '30s' as const, language: 'English' as const };

describe('deterministic honest demo contract', () => {
  it('covers every platform, duration, language, and style without selected-media claims', () => {
    for (const platform of PLATFORM_LABELS) for (const style of STYLE_LABELS) for (const duration of DURATION_LABELS) for (const language of LANGUAGE_LABELS) {
      const selection = resolveSelection({ platform, style, duration, language, ...(platform === 'Custom' ? { custom: { aspectRatio: '9:16', width: 1080, height: 1920, safeZone: { top: 5, right: 5, bottom: 5, left: 5 }, captionLimit: 220, hashtagCount: 5, ctaPlacement: 'closing', thumbnailFocus: 'center' } } : {}) });
      const result = buildDemoResult(selection, { ...product, platform, style, duration, language });
      expect(result.videos).toHaveLength(1);
      expect(result.metadata.resolved).toBe('generic-preview-v1');
      expect(result.metadata.fulfillment).toBe('preview-only');
      expect(result.metadata.actualDurationSeconds).toBe(5.568);
      expect(result.metadata.unsupportedDimensions).toContain('duration-media');
      expect(result.metadata.textFulfillment).toBe('fulfilled');
    }
    const clean = buildDemoResult(resolveSelection({ ...product, style: 'Clean Luxury' }), product);
    const cinematic = buildDemoResult(resolveSelection({ ...product, style: 'Cinematic Product Hero' }), { ...product, style: 'Cinematic Product Hero' });
    expect(clean.script.body).not.toBe(cinematic.script.body);
  });

  it('keeps every Custom CTA deterministic and explicit', () => {
    for (const ctaPlacement of CTA_PLACEMENTS) {
      const selection = resolveSelection({ ...product, platform: 'Custom', custom: { aspectRatio: '9:16', width: 1080, height: 1920, safeZone: { top: 5, right: 5, bottom: 5, left: 5 }, captionLimit: 220, hashtagCount: 5, ctaPlacement, thumbnailFocus: 'center' } });
      const first = buildDemoResult(selection, { ...product, platform: 'Custom' });
      const second = buildDemoResult(selection, { ...product, platform: 'Custom' });
      expect(first.videos[0]).toEqual(second.videos[0]);
      expect(first.keyframes.map((frame) => frame.id)).toEqual(second.keyframes.map((frame) => frame.id));
    }
  });
});
