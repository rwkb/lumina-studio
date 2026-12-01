import { describe, expect, it } from 'vitest';
import { FALLBACK_LIBRARY_THUMBNAIL } from '@/lib/wizard/fallback-data';
import { buildArchivedLibraryItem } from '@/lib/wizard/library';
import type { GeneratedVideo } from '@/lib/wizard/types';

function makeVideo(overrides: Partial<GeneratedVideo> = {}): GeneratedVideo {
  return {
    id: 'generated-video-1',
    title: 'New product story',
    platform: 'TikTok',
    posterUrl: 'https://cdn.example.com/poster.jpg',
    videoUrl: 'https://cdn.example.com/video.mp4',
    caption: 'A product story',
    hashtags: '#product',
    createdAt: '2026-11-25T12:00:00.000Z',
    source: 'byteplus',
    status: 'success',
    ...overrides,
  };
}

describe('buildArchivedLibraryItem', () => {
  it('maps a signed BytePlus result to the existing library shape', () => {
    const poster = 'https://cdn.example.com/poster.jpg?X-Amz-Signature=fixture';
    const item = buildArchivedLibraryItem(
      makeVideo({ posterUrl: poster, artifactId: 'artifact-video-1' }),
      { name: 'Velvet Tint' },
    );

    expect(item).toEqual({
      id: 'generated-video-1',
      title: 'New product story',
      platform: 'TikTok',
      createdAt: '2026-11-25T12:00:00.000Z',
      status: 'Ready',
      thumbnailUrl: poster,
    });
  });

  it('keeps a local/demo result as its own title without labeling it BytePlus', () => {
    const item = buildArchivedLibraryItem(
      makeVideo({
        title: 'Velvet Tint | Generic preview',
        source: 'fallback',
        platformMode: 'local',
        status: 'fallback',
        posterUrl: '/fallbacks/keyframes/hero.jpg',
      }),
      { name: 'Velvet Tint' },
    );

    expect(item?.title).toBe('Velvet Tint | Generic preview');
    expect(item?.title).not.toContain('BytePlus');
    expect(item?.status).toBe('Draft');
  });

  it('uses the checked-in thumbnail when the result has no poster', () => {
    const item = buildArchivedLibraryItem(makeVideo({ posterUrl: '' }), { name: 'Velvet Tint' });

    expect(item?.thumbnailUrl).toBe(FALLBACK_LIBRARY_THUMBNAIL);
  });

  it('maps persisted generated-video fields without requiring a new persistence shape', () => {
    const item = buildArchivedLibraryItem(
      makeVideo({
        id: 'persisted-video-7',
        title: 'Persisted result',
        createdAt: '2026-11-24T08:30:00.000Z',
        artifactId: 'artifact-video-7',
        projectId: 'project-7',
        jobId: 'job-7',
        requestId: 'request-7',
      }),
      { name: 'Persisted product' },
    );

    expect(item).toMatchObject({
      id: 'persisted-video-7',
      title: 'Persisted result',
      createdAt: '2026-11-24T08:30:00.000Z',
      thumbnailUrl: 'https://cdn.example.com/poster.jpg',
    });
  });

  it('maps partial results as processing and excludes errors from the archive', () => {
    expect(buildArchivedLibraryItem(makeVideo({ status: 'partial' }), { name: 'Velvet Tint' })?.status).toBe('Processing');
    expect(buildArchivedLibraryItem(makeVideo({ status: 'error' }), { name: 'Velvet Tint' })).toBeNull();
  });
});
