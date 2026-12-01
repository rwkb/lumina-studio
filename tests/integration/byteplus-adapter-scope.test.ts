import { afterEach, describe, expect, it, vi } from 'vitest';
import { BytePlusPlatformAdapter } from '@/lib/platform/byteplus-adapter';
import type { PlatformConfig } from '@/lib/platform/config';

const config: PlatformConfig = {
  mode: 'byteplus',
  region: 'overseas',
  controlPlaneBaseUrl: 'https://control.example.com/v1',
  artifactUploadBaseUrl: 'https://upload.example.com/v1',
  artifactDeliveryBaseUrl: 'https://delivery.example.com/v1',
};

function artifact(artifactId: string, kind: string) {
  return {
    artifactId,
    projectId: 'project-remote',
    jobId: 'job-remote',
    kind,
    objectKey: `projects/project-remote/jobs/job-remote/${artifactId}`,
    contentType: kind === 'video' ? 'video/mp4' : 'image/jpeg',
    status: 'ready',
    source: 'byteplus',
    deliveryPolicy: 'signed-tos-cdn',
    createdAt: '2026-11-25T12:00:00.000Z',
  };
}

describe('BytePlus remote scoped artifact projection', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('passes the remote project and job scope to every artifact delivery lookup', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === 'https://control.example.com/v1/jobs/job-remote') {
        return new Response(JSON.stringify({
          status: 'succeeded',
          projectId: 'project-remote',
          jobId: 'job-remote',
          job: {
            jobId: 'job-remote',
            projectId: 'project-remote',
            type: 'video',
            status: 'succeeded',
            source: 'byteplus',
            requestId: 'request-remote',
            idempotencyKey: 'idempotency-remote',
            createdAt: '2026-11-25T12:00:00.000Z',
            updatedAt: '2026-11-25T12:01:00.000Z',
            artifacts: [artifact('artifact-video', 'video'), artifact('artifact-poster', 'poster'), artifact('artifact-assembly', 'video')],
            result: {
              videos: [{
                id: 'generated-video-remote',
                title: 'Remote result',
                platform: 'TikTok',
                caption: 'caption',
                hashtags: '#demo',
                createdAt: '2026-11-25T12:01:00.000Z',
                source: 'byteplus',
                status: 'success',
                artifactId: 'artifact-video',
                posterArtifactId: 'artifact-poster',
              }],
              assembly: { artifactId: 'artifact-assembly', status: 'succeeded', source: 'byteplus' },
            },
          },
          artifacts: [artifact('artifact-video', 'video'), artifact('artifact-poster', 'poster'), artifact('artifact-assembly', 'video')],
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      const artifactMatch = url.match(/\/artifacts\/([^/]+)\/download$/);
      if (!artifactMatch) return new Response('{}', { status: 404 });
      return new Response(JSON.stringify({ downloadUrl: `https://delivery.example.com/v1/signed/${artifactMatch[1]}`, expiresAt: '2026-11-25T13:00:00.000Z' }), { status: 200, headers: { 'content-type': 'application/json' } });
    });

    const envelope = await new BytePlusPlatformAdapter(config).getJob('job-remote', 'request-remote');

    expect(envelope?.job?.result?.videos[0].videoUrl).toBe('https://delivery.example.com/v1/signed/artifact-video');
    expect(envelope?.job?.result?.videos[0].posterUrl).toBe('https://delivery.example.com/v1/signed/artifact-poster');
    expect(envelope?.job?.result?.assembly?.videoUrl).toBe('https://delivery.example.com/v1/signed/artifact-assembly');

    const deliveryRequests = fetchMock.mock.calls.filter(([input]) => String(input).includes('/artifacts/'));
    expect(deliveryRequests).toHaveLength(3);
    for (const [, init] of deliveryRequests) {
      expect(new Headers(init?.headers).get('X-Project-Id')).toBe('project-remote');
      expect(new Headers(init?.headers).get('X-Job-Id')).toBe('job-remote');
      expect(new Headers(init?.headers).get('X-Request-Id')).toBe('request-remote');
    }
  });
});
