import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as generateVideo } from '@/app/api/generate-video/route';

const script = { hook: 'h', body: 'b', cta: 'c', voiceover: 'v', seedancePrompt: 'p', caption: 'c', hashtags: '#x' };
const product = { imageUrl: null, imageSource: null, name: 'Serum', description: 'A product', brandNotes: '', platform: 'TikTok', style: 'Clean Luxury', duration: '30s', language: 'English' };
const frame = (id: string, label: string) => ({ id, label, imageUrl: '/frame.png' });

describe('generation validation boundary', () => {
  it('rejects noncanonical keyframes before an adapter/provider path', async () => {
    const response = await generateVideo(new NextRequest('http://localhost/api/generate-video', { method: 'POST', body: JSON.stringify({ product, script, keyframes: [frame('a', 'Lifestyle'), frame('b', 'Hero Close-up')], demoMode: false }), headers: { 'content-type': 'application/json' } }));
    const body = await response.json();
    expect(response.status).toBe(400); expect(body.error.code).toBe('invalid_selection'); expect(body.platformMode).toBe('local');
  });
  it('reports the resolved configured mode for malformed bodies', async () => {
    const previous = process.env.BYTEPLUS_PLATFORM_MODE;
    process.env.BYTEPLUS_PLATFORM_MODE = 'byteplus';
    try {
      const response = await generateVideo(new NextRequest('http://localhost/api/generate-video', { method: 'POST', body: '{', headers: { 'content-type': 'application/json' } }));
      const body = await response.json();
      expect(response.status).toBe(400); expect(body.error.code).toBe('invalid_body'); expect(body.platformMode).toBe('byteplus');
    } finally {
      if (previous === undefined) delete process.env.BYTEPLUS_PLATFORM_MODE; else process.env.BYTEPLUS_PLATFORM_MODE = previous;
    }
  });
});
