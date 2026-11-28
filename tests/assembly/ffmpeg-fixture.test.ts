import { describe, expect, it } from 'vitest';
import { assembleVideos } from '@/lib/wizard/api/assembly';

const hasPinnedMediaTools = Boolean(process.env.FFMPEG_PATH && process.env.FFPROBE_PATH);

describe('FFmpeg and ffprobe fixture assembly', () => {
  it('assembles the checked-in MP4 fixture when pinned tools are available', async () => {
    if (!hasPinnedMediaTools) {
      console.warn('ASSEMBLY_EVIDENCE_BLOCKED: set pinned FFMPEG_PATH and FFPROBE_PATH to prove real fixture assembly.');
      return;
    }
    const videos = [
      { id: 'fixture-a', videoUrl: '/fallbacks/sample-video.mp4', posterUrl: '', title: 'a', platform: 'TikTok' as const, caption: '', hashtags: '', createdAt: new Date(0).toISOString(), source: 'byteplus' as const, status: 'success' as const },
      { id: 'fixture-b', videoUrl: '/fallbacks/sample-video.mp4', posterUrl: '', title: 'b', platform: 'TikTok' as const, caption: '', hashtags: '', createdAt: new Date(0).toISOString(), source: 'byteplus' as const, status: 'success' as const },
    ];
    const result = await assembleVideos(videos, { deadlineMs: 30_000, publishable: false });
    expect(result.videoUrl).toBeTruthy();
    expect(result.error).toBeUndefined();
  });
});
