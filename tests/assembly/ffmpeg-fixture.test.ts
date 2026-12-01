import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { assembleVideos } from '@/lib/wizard/api/assembly';

const hasPinnedMediaTools = Boolean(process.env.FFMPEG_PATH && process.env.FFPROBE_PATH);

describe('FFmpeg and ffprobe fixture assembly', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.skipIf(!hasPinnedMediaTools)('assembles the checked-in MP4 fixture when pinned tools are available', async () => {
    const outputDir = await mkdtemp(path.join(os.tmpdir(), 'seedreel-ffmpeg-out-'));
    try {
      // Local durable storage is only allowed in development without Netlify blobs.
      vi.stubEnv('NODE_ENV', 'development');
      vi.stubEnv('NETLIFY', '');
      vi.stubEnv('SEEDREEL_ARTIFACT_STORE', '');
      vi.stubEnv('FFMPEG_OUTPUT_DIR', outputDir);

      const videos = [
        { id: 'fixture-a', videoUrl: '/fallbacks/sample-video.mp4', posterUrl: '', title: 'a', platform: 'TikTok' as const, caption: '', hashtags: '', createdAt: new Date(0).toISOString(), source: 'byteplus' as const, status: 'success' as const },
        { id: 'fixture-b', videoUrl: '/fallbacks/sample-video.mp4', posterUrl: '', title: 'b', platform: 'TikTok' as const, caption: '', hashtags: '', createdAt: new Date(0).toISOString(), source: 'byteplus' as const, status: 'success' as const },
      ];
      const result = await assembleVideos(videos, { deadlineMs: 30_000, publishable: false });

      expect(result.error).toBeUndefined();
      expect(result.videoUrl).toMatch(/^\/generated\/[a-f0-9]{64}\.mp4$/);
      const filename = path.basename(result.videoUrl as string);
      const written = await stat(path.join(outputDir, filename));
      expect(written.size).toBeGreaterThan(0);
    } finally {
      await rm(outputDir, { recursive: true, force: true });
    }
  });
});
