import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as generateVideo } from '@/app/api/generate-video/route';
import { POST as generateScript } from '@/app/api/generate-script/route';
import { POST as generateKeyframes } from '@/app/api/generate-keyframes/route';

const product = { imageUrl: null, imageSource: null, name: 'Serum', description: 'A product', brandNotes: '', platform: 'TikTok', style: 'Clean Luxury', duration: '30s', language: 'English' };
const script = { hook: 'h', body: 'b', cta: 'c', voiceover: 'v', seedancePrompt: 'p', caption: 'c', hashtags: '#x' };
const keyframes = [{ id: 'a', label: 'Hero Close-up', imageUrl: '/a.png' }, { id: 'b', label: 'Lifestyle', imageUrl: '/b.png' }];

describe('explicit demo network boundary', () => {
  it('uses fixed local fallback behavior without provider fetches', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => { throw new Error('network must not be used'); });
    const scriptResponse = await generateScript(new NextRequest('http://localhost/api/generate-script', { method: 'POST', body: JSON.stringify({ product, demoMode: true }), headers: { 'content-type': 'application/json' } }));
    const scriptBody = await scriptResponse.json();
    const keyframeResponse = await generateKeyframes(new NextRequest('http://localhost/api/generate-keyframes', { method: 'POST', body: JSON.stringify({ product, script: scriptBody.script, demoMode: true }), headers: { 'content-type': 'application/json' } }));
    const response = await generateVideo(new NextRequest('http://localhost/api/generate-video', { method: 'POST', body: JSON.stringify({ product, script: scriptBody.script, keyframes, demoMode: true }), headers: { 'content-type': 'application/json' } }));
    expect(scriptResponse.status).toBe(200); expect(keyframeResponse.status).toBe(200); expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.metadata.fulfillment).toBe('preview-only');
    expect(fetchSpy).not.toHaveBeenCalled(); fetchSpy.mockRestore();
  });
});
