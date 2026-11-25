/** Video generation through BytePlus Seedance with explicit fallback metadata. */

import { generateVideoFromImage } from '@/lib/api/byteplus-client';
import type { GeneratedVideo, Keyframe, ProductDraft, VideoScript } from '../types';
import { FALLBACK_VIDEO_URL } from '../fallback-data';

function publicError(): string {
  return 'Video provider unavailable';
}

function fallbackVideo(
  keyframe: Keyframe,
  product: ProductDraft,
  script: VideoScript,
  error?: string,
): GeneratedVideo {
  return {
    id: `video-${Date.now()}`,
    videoUrl: FALLBACK_VIDEO_URL,
    posterUrl: keyframe.imageUrl,
    title: product.name,
    platform: product.platform,
    caption: script.caption,
    hashtags: script.hashtags,
    createdAt: new Date().toISOString(),
    source: 'fallback',
    status: 'fallback',
    ...(error ? { error } : {}),
  };
}

/** Generate a video from the selected keyframes. */
export async function generateVideos(
  keyframes: Keyframe[],
  product: ProductDraft,
  script: VideoScript,
  options?: { demoMode?: boolean },
): Promise<GeneratedVideo[]> {
  if (keyframes.length === 0) throw new Error('No keyframes provided');

  const primaryKeyframe = keyframes[0];
  const demoMode = options?.demoMode || process.env.DEMO_MODE === 'true' || !process.env.ARK_API_KEY;
  if (demoMode) return [fallbackVideo(primaryKeyframe, product, script, 'Demo/fallback mode enabled')];

  try {
    const videoUrl = await generateVideoFromImage(primaryKeyframe.imageUrl, {
      prompt: script.seedancePrompt || `Create an engaging ${product.platform} video for ${product.name}. ${script.body}`,
      duration: 10,
      resolution: '9:16_720p',
    });

    return [{
      id: `video-${Date.now()}`,
      videoUrl,
      posterUrl: primaryKeyframe.imageUrl,
      title: product.name,
      platform: product.platform,
      caption: script.caption,
      hashtags: script.hashtags,
      createdAt: new Date().toISOString(),
      source: 'byteplus',
      status: 'success',
    }];
  } catch {
    return [fallbackVideo(primaryKeyframe, product, script, publicError())];
  }
}

export async function regenerateVideo(
  keyframe: Keyframe,
  product: ProductDraft,
  script: VideoScript,
  variant = 0,
): Promise<GeneratedVideo> {
  const demoMode = process.env.DEMO_MODE === 'true' || !process.env.ARK_API_KEY;
  if (demoMode) return fallbackVideo(keyframe, product, script, 'Demo/fallback mode enabled');

  try {
    const videoUrl = await generateVideoFromImage(keyframe.imageUrl, {
      prompt: `${script.seedancePrompt} (variant ${variant + 1})`,
      duration: 10,
      resolution: '9:16_720p',
    });

    return {
      id: `video-${Date.now()}`,
      videoUrl,
      posterUrl: keyframe.imageUrl,
      title: product.name,
      platform: product.platform,
      caption: script.caption,
      hashtags: script.hashtags,
      createdAt: new Date().toISOString(),
      source: 'byteplus',
      status: 'success',
    };
  } catch {
    return fallbackVideo(keyframe, product, script, publicError());
  }
}

export function getEstimatedGenerationTime(): number {
  return 75;
}
