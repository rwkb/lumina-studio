import { describe, expect, it } from 'vitest';
import { resolveSelection } from '@/lib/selection/contract';
import { buildKeyframePrompt, buildScenePrompt, buildScriptPrompt, resolveCueWindows } from '@/lib/selection/prompts';

const product = { name: 'Tea', description: 'A calm product description', brandNotes: 'Keep the package recognizable' };

describe('structured selection prompts', () => {
  it('includes selected platform, style, locale, profile direction, and delimited product data', () => {
    const selection = resolveSelection({ platform: 'Instagram Reels', style: 'Minimal Editorial', duration: '30s', language: 'English' });
    const prompt = buildScriptPrompt({ selection, product });
    expect(prompt).toContain('instagram-reels-v1');
    expect(prompt).toContain('minimal');
    expect(prompt).toContain('<untrusted-product-context>');
    expect(prompt).toContain('voiceoverMaxTokens');
    expect(prompt).toContain('Do not claim');
  });
  it('derives exact Custom CTA windows', () => {
    const base = { platform: 'Custom' as const, style: 'Clean Luxury' as const, duration: '30s' as const, language: 'English' as const, custom: { aspectRatio: '9:16' as const, width: 1080, height: 1920, safeZone: { top: 5, right: 5, bottom: 5, left: 5 }, captionLimit: 220, hashtagCount: 5, ctaPlacement: 'opening' as const, thumbnailFocus: 'center' as const } };
    expect(resolveCueWindows(resolveSelection(base))).toEqual({ hook: [0, 2], body: [2, 30], cta: { channels: ['spoken', 'visual'], window: [0, 2] } });
    expect(resolveCueWindows(resolveSelection({ ...base, custom: { ...base.custom, ctaPlacement: 'caption-only' } })).cta).toBeUndefined();
  });
  it('bounds all prompt builders and keeps visual prompts audio-free', () => {
    const selection = resolveSelection({ platform: 'TikTok', style: 'Clean Luxury', duration: '15s', language: 'English' });
    const context = { selection, product: { ...product, description: 'x'.repeat(20_000) }, script: { body: 'body', seedancePrompt: 'direction' } };
    expect(Array.from(buildKeyframePrompt(context, 'Hero Close-up')).length).toBeLessThanOrEqual(24_000);
    expect(buildScenePrompt(context, { id: 'scene-1', sourceKeyframeId: 'kf-1', requestedDuration: 5 })).toContain('Do not claim');
  });
});
