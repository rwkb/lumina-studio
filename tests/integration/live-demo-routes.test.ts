import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('node:dns/promises', () => ({ default: { lookup: vi.fn(async () => [{ address: '93.184.216.34' }]) } }));

import { POST as generateScript } from '@/app/api/generate-script/route';
import { POST as generateKeyframes } from '@/app/api/generate-keyframes/route';
import { POST as generateVideo } from '@/app/api/generate-video/route';
import { GET as getAvailability } from '@/app/api/selection-availability/route';
import { GET as getJob } from '@/app/api/jobs/[jobId]/route';
import { GET as proxyMedia } from '@/app/api/live-media/route';

const product = { imageUrl: 'https://images.example/source.png', imageSource: 'url', name: 'Serum', description: 'A product', brandNotes: '', platform: 'TikTok', style: 'Clean Luxury', duration: '15s', language: 'English' };
const script = { hook: 'Try this', body: 'A calm ritual.', cta: 'Shop now.', voiceover: 'A calm ritual.', seedancePrompt: 'A premium product reveal.', caption: 'A calm ritual.', hashtags: '#beauty #serum #skincare' };
const keyframes = [{ id: 'a', label: 'Hero Close-up', imageUrl: 'https://cdn.bytepluses.com/a.png' }, { id: 'b', label: 'Lifestyle', imageUrl: 'https://cdn.bytepluses.com/b.png' }];

function request(path: string, body: Record<string, unknown>): NextRequest {
  return new NextRequest(`https://preview.example${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
}
function liveEnv(): void {
  vi.stubEnv('BYTEPLUS_LIVE_DEMO_ENABLED', 'true');
  vi.stubEnv('ARK_API_KEY', 'server-secret');
  vi.stubEnv('BYTEPLUS_API_BASE', 'https://ark.ap-southeast.bytepluses.com/api/v3');
  vi.stubEnv('BYTEPLUS_SEED_LLM_MODEL', 'seed-llm');
  vi.stubEnv('BYTEPLUS_SEEDREAM_MODEL', 'seedream');
  vi.stubEnv('BYTEPLUS_SEEDANCE_MODEL', 'seedance');
  vi.stubEnv('BYTEPLUS_SEEDANCE_DURATION_MAP', '{"15":15,"30":30,"60":60}');
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('direct live-demo routes', () => {
  it('fails closed when the server live-demo flag is absent', async () => {
    vi.stubEnv('ARK_API_KEY', 'server-secret');
    const response = await generateScript(request('/api/generate-script', { product, liveDemo: true }));
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error.code).toBe('live_demo_unavailable');
    expect(JSON.stringify(body)).not.toContain('server-secret');
  });

  it('fails closed when a required live provider variable is absent', async () => {
    liveEnv();
    vi.stubEnv('BYTEPLUS_API_BASE', '');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const response = await generateScript(request('/api/generate-script', { product, liveDemo: true }));
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe('provider_capability_unverified');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('requires a complete duration map before advertising paid live mode', async () => {
    liveEnv();
    vi.stubEnv('BYTEPLUS_SEEDANCE_DURATION_MAP', '{"15":15}');
    const unavailable = await getAvailability(new NextRequest('https://preview.example/api/selection-availability?liveDemo=true'));
    expect((await unavailable.json()).liveDemoAvailable).toBe(false);

    vi.stubEnv('BYTEPLUS_SEEDANCE_DURATION_MAP', '{"15":15,"30":30,"60":60}');
    const available = await getAvailability(new NextRequest('https://preview.example/api/selection-availability?liveDemo=true'));
    expect((await available.json()).liveDemoAvailable).toBe(true);
  });

  it('uses server credentials and preserves the direct provider request shape', async () => {
    liveEnv();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ output: [{ type: 'message', content: [{ text: JSON.stringify(script) }] }] }), { status: 200, headers: { 'content-type': 'application/json' } }));
    const response = await generateScript(request('/api/generate-script', { product, demoMode: false, liveDemo: true }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.source).toBe('byteplus');
    expect(body.liveDemo).toBe(true);
    expect(body.script.hook).toBe(script.hook);
    expect(JSON.stringify(body)).not.toContain('server-secret');
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/responses');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer server-secret');
    expect(JSON.parse(String(init.body)).model).toBe('seed-llm');
  });

  it('generates keyframes without artifact or control-plane calls', async () => {
    liveEnv();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/images/generations')) return new Response(JSON.stringify({ data: [{ url: 'https://cdn.bytepluses.com/generated.png' }] }), { status: 200 });
      throw new Error(`unexpected network call: ${url}`);
    });
    const response = await generateKeyframes(request('/api/generate-keyframes', { product, script, liveDemo: true }));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.source).toBe('byteplus');
    expect(body.keyframes).toHaveLength(4);
    expect(body.keyframes.every((frame: { imageUrl: string; proxyUrl?: string }) => frame.imageUrl.includes('/api/live-media') && frame.proxyUrl?.includes('/api/live-media'))).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it('creates one live task and polls it through the application status route', async () => {
    liveEnv();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/contents/generations/tasks')) {
        const payload = JSON.parse(String(init?.body));
        expect(payload.model).toBe('seedance');
        expect(payload.content[1].image.url).toBe(keyframes[0].imageUrl);
        expect(payload.duration).toBe(15);
        return new Response(JSON.stringify({ id: 'task-live-1' }), { status: 200 });
      }
      if (url.endsWith('/contents/generations/tasks/task-live-1')) return new Response(JSON.stringify({ status: 'succeeded', output: { url: 'https://cdn.bytepluses.com/final.mp4' } }), { status: 200 });
      throw new Error(`unexpected network call: ${url}`);
    });
    const created = await generateVideo(request('/api/generate-video?iga_token=preview-token&iga_time=123', { product, script, keyframes, liveDemo: true }));
    const createdBody = await created.json();
    expect(created.status).toBe(202);
    expect(createdBody.taskId).toBe('task-live-1');
    expect(createdBody.statusUrl).toContain('liveDemo=true');
    expect(createdBody.statusUrl).toContain('posterUrl=');
    expect(createdBody.statusUrl).toContain('iga_token=preview-token');
    expect(createdBody.statusUrl).toContain('iga_time=123');
    const status = await getJob(new NextRequest(createdBody.statusUrl), { params: { jobId: 'task-live-1' } });
    const statusBody = await status.json();
    expect(status.status).toBe(200);
    expect(statusBody.status).toBe('succeeded');
    expect(statusBody.videos[0].videoUrl).toContain('/api/live-media');
    expect(statusBody.videos[0].posterUrl).toContain('type=image');
    expect(statusBody.videos[0].proxyUrl).toContain('/api/live-media');
    expect(JSON.stringify(statusBody)).not.toContain('server-secret');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('reports video unavailable without an explicit duration mapping', async () => {
    liveEnv();
    vi.stubEnv('BYTEPLUS_SEEDANCE_DURATION_MAP', '');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const response = await generateVideo(request('/api/generate-video', { product, script, keyframes, liveDemo: true }));
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe('live_duration_unavailable');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['15s', 15],
    ['30s', 30],
    ['60s', 60],
  ] as const)('uses the explicit provider duration for %s while preserving the selected duration', async (duration, providerDuration) => {
    liveEnv();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).endsWith('/contents/generations/tasks')) {
        const payload = JSON.parse(String(init?.body));
        expect(payload.duration).toBe(providerDuration);
        return new Response(JSON.stringify({ id: `task-live-${duration}` }), { status: 200 });
      }
      throw new Error(`unexpected network call: ${String(input)}`);
    });
    const response = await generateVideo(request('/api/generate-video', { product: { ...product, duration }, script, keyframes, liveDemo: true }));
    const body = await response.json();
    expect(response.status).toBe(202);
    expect(body.selectedDurationSeconds).toBe(Number.parseInt(duration, 10));
    expect(body.actualDurationSeconds).toBe(providerDuration);
    expect(body.statusUrl).toContain(`selectedDurationSeconds=${Number.parseInt(duration, 10)}`);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('forwards validated range media without provider credentials', async () => {
    liveEnv();
    const upstream = new Response(new Uint8Array([0, 1, 2]), { status: 206, headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-2/10', 'accept-ranges': 'bytes', 'content-length': '3' } });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(upstream);
    const request = new NextRequest('https://preview.example/api/live-media?url=https%3A%2F%2Fcdn.bytepluses.com%2Fvideo.mp4&type=video', { headers: { range: 'bytes=0-2' } });
    const response = await proxyMedia(request);
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 0-2/10');
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([0, 1, 2]));
    expect((fetchSpy.mock.calls[0][1]?.headers as Record<string, string>).Range).toBe('bytes=0-2');
    expect(JSON.stringify(fetchSpy.mock.calls[0][1])).not.toContain('server-secret');
  });

  it('rejects malformed live task IDs before provider access', async () => {
    liveEnv();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const response = await getJob(new NextRequest('https://preview.example/api/jobs/%3Cbad%3E?liveDemo=true'), { params: { jobId: '<bad>' } });
    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
