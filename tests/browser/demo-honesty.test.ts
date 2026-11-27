import { describe, expect, it } from 'vitest';
import { buildDemoResult } from '@/lib/selection/demo';
import { resolveSelection } from '@/lib/selection/contract';

describe('demo result disclosures', () => {
  it('labels fixed media as preview-only and separates mode from source', () => {
    const selection = resolveSelection({ platform: 'YouTube Shorts', style: 'Soft Girl', duration: '60s', language: '简体中文' });
    const result = buildDemoResult(selection, { imageUrl: null, imageSource: null, name: '产品', description: '产品描述', brandNotes: '', platform: selection.platform, style: selection.style, duration: selection.duration, language: selection.language }, { platformMode: 'demo' });
    expect(result.metadata.platformMode).toBe('demo');
    expect(result.metadata.source).toBe('fallback');
    expect(result.metadata.fulfillment).toBe('preview-only');
    expect(result.videos[0].videoUrl).toBe('/fallbacks/sample-video.mp4');
    expect(result.videos[0].actualDurationSeconds).toBe(5.568);
  });
});
