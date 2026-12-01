import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as generateScript } from '@/app/api/generate-script/route';
import { POST as generateKeyframes } from '@/app/api/generate-keyframes/route';
import { POST as generateVideo } from '@/app/api/generate-video/route';
import { POST as uploadArtifact } from '@/app/api/artifacts/upload/route';
import { LocalPlatformAdapter } from '@/lib/platform/local-adapters';

const product = {
  imageUrl: null,
  imageSource: null,
  name: 'Serum',
  description: 'A product',
  brandNotes: '',
  platform: 'TikTok',
  style: 'Clean Luxury',
  duration: '30s',
  language: 'English',
};
const script = { hook: 'h', body: 'b', cta: 'c', voiceover: 'v', seedancePrompt: 'p', caption: 'c', hashtags: '#x' };
const keyframes = [
  { id: 'a', label: 'Hero Close-up', imageUrl: '/a.png', artifactId: 'artifact-a' },
  { id: 'b', label: 'Lifestyle', imageUrl: '/b.png', artifactId: 'artifact-b' },
];

function request(path: string, body: Record<string, unknown>): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
}

function useIncompleteBytePlusConfig(): void {
  vi.stubEnv('BYTEPLUS_PLATFORM_MODE', 'byteplus');
  vi.stubEnv('BYTEPLUS_CONTROL_PLANE_BASE_URL', '');
  vi.stubEnv('BYTEPLUS_ARTIFACT_UPLOAD_BASE_URL', '');
  vi.stubEnv('BYTEPLUS_ARTIFACT_DELIVERY_BASE_URL', '');
  vi.stubEnv('BYTEPLUS_REGION', '');
  vi.stubEnv('ARK_API_KEY', '');
}

afterEach(() => { vi.unstubAllEnvs(); });

describe('configured mode fails closed without provider prerequisites', () => {
  it('does not turn missing script prerequisites into fallback output', async () => {
    useIncompleteBytePlusConfig();
    const response = await generateScript(request('/api/generate-script', { product, demoMode: false }));
    const body = await response.json();
    expect(response.status).toBe(503);
    expect(body.source).toBe('byteplus');
    expect(body.error.code).toBe('provider_capability_unverified');
    expect(JSON.stringify(body)).not.toMatch(/fallback|local/i);
  });

  it('does not turn missing keyframe prerequisites into fallback output', async () => {
    useIncompleteBytePlusConfig();
    const response = await generateKeyframes(request('/api/generate-keyframes', { product, script, demoMode: false, projectId: 'project-a', sourceArtifactId: 'source-a' }));
    const body = await response.json();
    expect(response.status).toBe(503);
    expect(body.source).toBe('byteplus');
    expect(body.error.code).toBe('provider_capability_unverified');
    expect(JSON.stringify(body)).not.toMatch(/fallback|local|\/a\.png/i);
  });

  it('does not dispatch video work without configured control-plane and evidence prerequisites', async () => {
    useIncompleteBytePlusConfig();
    const response = await generateVideo(request('/api/generate-video', { product, script, keyframes, demoMode: false, projectId: 'project-a', sourceArtifactId: 'source-a' }));
    const body = await response.json();
    expect(response.status).toBe(503);
    expect(body.source).toBe('byteplus');
    expect(body.error.code).toBe('provider_capability_unverified');
    expect(body.videos).toBeUndefined();
    expect(JSON.stringify(body)).not.toMatch(/fallback|local|\/a\.png/i);
  });

  it('does not create a local or unsigned artifact when configured prerequisites are missing', async () => {
    useIncompleteBytePlusConfig();
    const response = await uploadArtifact(request('/api/artifacts/upload', {
      demoMode: false,
      projectId: 'project-a',
      kind: 'source-image',
      contentType: 'image/png',
      byteSize: 8,
    }));
    const body = await response.json();
    expect(response.status).toBe(503);
    expect(body.source).toBe('byteplus');
    expect(body.uploadUrl).toBeUndefined();
    expect(body.artifact).toBeUndefined();
    expect(JSON.stringify(body)).not.toMatch(/fallback|local|https?:\/\//i);
  });

  it('keeps artifact delivery scoped to the owning project', async () => {
    const adapter = new LocalPlatformAdapter({ mode: 'local' });
    const created = await adapter.createArtifact({ projectId: 'project-a', kind: 'video', contentType: 'video/mp4' });
    expect((await adapter.getArtifact(created.artifact.artifactId, 'request', { projectId: 'project-a' }))?.downloadUrl).toBe('/fallbacks/sample-video.mp4');
    expect(await adapter.getArtifact(created.artifact.artifactId, 'request', { projectId: 'project-b' })).toBeNull();
  });
});
