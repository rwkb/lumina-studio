import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as generateVideo } from '@/app/api/generate-video/route';

const product = { imageUrl: null, imageSource: null, name: 'Serum', description: 'A product', brandNotes: '', platform: 'TikTok', style: 'Clean Luxury', duration: '30s', language: 'English' };
const script = { hook: 'h', body: 'b', cta: 'c', voiceover: 'v', seedancePrompt: 'p', caption: 'c', hashtags: '#x' };
const keyframes = [{ id: 'a', label: 'Hero Close-up', imageUrl: '/a.png' }, { id: 'b', label: 'Lifestyle', imageUrl: '/b.png' }];

describe('explicit demo network boundary', () => {
  it('uses fixed local fallback behavior without provider fetches', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const response = await generateVideo(new NextRequest('http://localhost/api/generate-video', { method: 'POST', body: JSON.stringify({ product, script, keyframes, demoMode: true }), headers: { 'content-type': 'application/json' } }));
    expect(response.status).toBe(200); expect(fetchSpy).not.toHaveBeenCalled(); fetchSpy.mockRestore();
  });
});
