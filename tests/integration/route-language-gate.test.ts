import { describe, expect, it, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as generateScript } from '@/app/api/generate-script/route';
import { POST as generateVideo } from '@/app/api/generate-video/route';

const product = { imageUrl: null, imageSource: null, name: 'Serum', description: 'A product', brandNotes: '', platform: 'TikTok', style: 'Clean Luxury', duration: '30s', language: '繁體中文' };
const script = { hook: '測試', body: '測試', cta: '測試', voiceover: '測試', seedancePrompt: 'visual', caption: '測試', hashtags: '#測試' };
const keyframes = [{ id: 'a', label: 'Hero Close-up', imageUrl: '/a.png' }, { id: 'b', label: 'Lifestyle', imageUrl: '/b.png' }];

describe('configured Chinese selection', () => {
  afterEach(() => { delete process.env.BYTEPLUS_PLATFORM_MODE; });
  it('passes the approved language gate and fails closed at provider prerequisites', async () => {
    process.env.BYTEPLUS_PLATFORM_MODE = 'byteplus';
    const scriptResponse = await generateScript(new NextRequest('http://localhost/api/generate-script', { method: 'POST', body: JSON.stringify({ product }), headers: { 'content-type': 'application/json' } }));
    const videoResponse = await generateVideo(new NextRequest('http://localhost/api/generate-video', { method: 'POST', body: JSON.stringify({ product, script, keyframes }), headers: { 'content-type': 'application/json' } }));
    expect(scriptResponse.status).toBe(503); expect(videoResponse.status).toBe(503);
    expect((await scriptResponse.json()).error.code).toBe('provider_capability_unverified');
    expect((await videoResponse.json()).error.code).toBe('provider_capability_unverified');
  });
});
