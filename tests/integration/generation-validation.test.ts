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
  it('rejects trusted duration and resolution overrides', async () => {
    const response = await generateVideo(new NextRequest('http://localhost/api/generate-video', { method: 'POST', body: JSON.stringify({ product, script, keyframes: [frame('a', 'Hero Close-up'), frame('b', 'Lifestyle')], duration: 15 }), headers: { 'content-type': 'application/json' } }));
    expect(response.status).toBe(400); expect((await response.json()).error.code).toBe('selection_conflict');
  });
});
