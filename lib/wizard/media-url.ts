import { FALLBACK_VIDEO_URL } from './fallback-data';
import type { GeneratedVideo } from './types';

const CURRENT_ARTIFACT = /^\/generated\/[a-f0-9]{64}\.mp4$/;
const LEGACY_ARTIFACT = /^\/generated\/seedreel-\d+\.mp4$/;

export function isCurrentArtifactUrl(url: string): boolean {
  return CURRENT_ARTIFACT.test(url);
}

export function isStaleGeneratedUrl(url: string): boolean {
  return url.startsWith('/generated/') && !isCurrentArtifactUrl(url);
}

/** Keep version-1 wizard state, but never revive an old local assembly filename. */
export function normalizePersistedVideoUrl(url: string): string {
  return LEGACY_ARTIFACT.test(url) || isStaleGeneratedUrl(url) ? FALLBACK_VIDEO_URL : url;
}

export function preferredVideoPlaybackUrl(video: Pick<GeneratedVideo, 'source' | 'videoUrl' | 'proxyUrl'>): string {
  return video.source === 'byteplus'
    ? video.videoUrl || video.proxyUrl || ''
    : video.videoUrl;
}
