import { describe, expect, it } from 'vitest';
import { buildArchivedLibraryItem } from '@/lib/wizard/library';
import { preferredVideoPlaybackUrl } from '@/lib/wizard/media-url';
import type { GeneratedVideo } from '@/lib/wizard/types';

function liveVideo(overrides: Partial<GeneratedVideo> = {}): GeneratedVideo {
  return {
    id: 'live-video-1',
    title: 'Live product video',
    platform: 'TikTok',
    posterUrl: 'https://provider.example/video-poster.jpg',
    videoUrl: 'https://provider.example/video.mp4',
    proxyUrl: '/api/live-media?url=https%3A%2F%2Fprovider.example%2Fvideo.mp4',
    caption: 'Live caption',
    hashtags: '#live',
    createdAt: '2026-12-02T00:00:00.000Z',
    source: 'byteplus',
    status: 'success',
    ...overrides,
  };
}

describe('live demo browser media contract', () => {
  it('uses the application proxy when a live record has no direct provider URL', () => {
    const video = liveVideo({ videoUrl: '' });
    expect(preferredVideoPlaybackUrl(video)).toBe(video.proxyUrl);
  });

  it('does not substitute local sample media for a live record', () => {
    expect(preferredVideoPlaybackUrl(liveVideo({ videoUrl: '', proxyUrl: '' }))).toBe('');
  });

  it('prefers the validated image poster for the live archive thumbnail', () => {
    const video = liveVideo({
      posterUrl: '/api/live-media?url=https%3A%2F%2Fprovider.example%2Fvideo.mp4&type=video',
      proxyPosterUrl: '/api/live-media?url=https%3A%2F%2Fprovider.example%2Fposter.jpg&type=image',
    });
    expect(buildArchivedLibraryItem(video, { name: 'Live product' })?.thumbnailUrl).toBe(video.proxyPosterUrl);
  });
  it('keeps a proxy-backed live result in the browser-local library projection', () => {
    const video = liveVideo({
      videoUrl: '',
      posterUrl: '',
      proxyPosterUrl: '/api/live-media?url=https%3A%2F%2Fprovider.example%2Fposter.jpg',
    });
    const item = buildArchivedLibraryItem(video, { name: 'Live product' });
    expect(item).toMatchObject({
      id: video.id,
      status: 'Ready',
      thumbnailUrl: video.proxyPosterUrl,
    });
  });

  it('keeps local fallback playback on its existing direct URL', () => {
    expect(preferredVideoPlaybackUrl(liveVideo({ source: 'fallback', videoUrl: '/fallbacks/sample-video.mp4', proxyUrl: '' })))
      .toBe('/fallbacks/sample-video.mp4');
  });
});
