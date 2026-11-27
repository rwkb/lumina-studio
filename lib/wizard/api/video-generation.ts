/** Video generation through BytePlus Seedance with explicit fallback metadata. */

import { BytePlusClientError, generateVideoFromImage, createSeedanceTask, pollSeedanceTask } from '@/lib/api/byteplus-client';
import type { SeedanceCapabilityManifest } from '@/lib/provider/seedance-capabilities';
import type { ScenePlan } from '@/lib/video/scene-planner';
import type { GeneratedVideo, Keyframe, ProductDraft, VideoScript } from '../types';
import { FALLBACK_VIDEO_URL } from '../fallback-data';
import { resolveSelection } from '@/lib/selection/contract';
import { buildDemoResult } from '@/lib/selection/demo';

interface VideoGenerationOptions {
  demoMode?: boolean;
  duration?: number;
  resolution?: string;
  totalDeadlineMs?: number;
  failClosed?: boolean;
  onVideo?: (video: GeneratedVideo, index: number) => void | Promise<void>;
  onVideoError?: (video: GeneratedVideo, index: number, error: unknown) => void | Promise<void>;
  continueOnError?: boolean;
  platformMode?: 'demo' | 'local';
  onTaskCreated?: (sceneId: string, taskId: string, index: number) => void | Promise<void>;
  resumeTaskIds?: Record<string, string>;
  plan?: ScenePlan;
  capability?: SeedanceCapabilityManifest;
}

const DEFAULT_TOTAL_DEADLINE_MS = 140_000;
const MAX_CLIP_DEADLINE_MS = 90_000;

function durationInSeconds(duration: ProductDraft['duration']): number {
  const seconds = Number.parseInt(duration, 10);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 30;
}

function publicError(error: unknown): string {
  if (error instanceof BytePlusClientError && error.code === 'timeout') {
    return 'Video provider timed out before the task completed';
  }
  if (error instanceof BytePlusClientError && error.code === 'configuration') {
    return 'Video provider credentials are not configured';
  }
  return 'Video provider unavailable';
}

function errorMetadata(error: unknown): { requestId?: string; taskId?: string; elapsedMs?: number } {
  if (error instanceof BytePlusClientError) {
    return {
      ...(error.requestId ? { requestId: error.requestId } : {}),
      ...(error.taskId ? { taskId: error.taskId } : {}),
      elapsedMs: error.elapsedMs,
    };
  }
  return {};
}

function scenePrompt(
  keyframe: Keyframe,
  product: ProductDraft,
  script: VideoScript,
  index: number,
  total: number,
  keyframes: Keyframe[],
): string {
  const previous = index > 0 ? keyframes[index - 1].label : 'opening frame';
  const next = index < total - 1 ? keyframes[index + 1].label : 'closing frame';
  const direction =
    script.seedancePrompt ||
    `Create an engaging ${product.platform} video for ${product.name}. ${script.body}`;
  return [
    `Scene ${index + 1} of ${total}: ${keyframe.label}.`,
    `Previous scene: ${previous}. Next scene: ${next}.`,
    'Continue the same product, packaging, color, and identity as one ordered marketing sequence.',
    `Product: ${product.name}. Style: ${product.style}. Platform: ${product.platform}.`,
    `Direction: ${direction}`,
  ].join(' ');
}

function fallbackVideo(
  keyframe: Keyframe,
  product: ProductDraft,
  script: VideoScript,
  error?: string,
  metadata?: { requestId?: string; taskId?: string; elapsedMs?: number },
  index = 0,
): GeneratedVideo {
  return {
    id: `fallback-video-${keyframe.id}-${index}`,
    videoUrl: FALLBACK_VIDEO_URL,
    posterUrl: keyframe.imageUrl,
    title: `${product.name} | ${keyframe.label}`,
    platform: product.platform,
    caption: script.caption,
    hashtags: script.hashtags,
    createdAt: new Date().toISOString(),
    source: 'fallback',
    status: 'fallback',
    ...(error ? { error } : {}),
    ...(metadata?.requestId ? { requestId: metadata.requestId } : {}),
    ...(metadata?.taskId ? { taskId: metadata.taskId } : {}),
    ...(metadata?.elapsedMs !== undefined ? { elapsedMs: metadata.elapsedMs } : {}),
  };
}

/** Generate an ordered video record for every selected keyframe. */
export async function generateVideos(
  keyframes: Keyframe[],
  product: ProductDraft,
  script: VideoScript,
  options?: VideoGenerationOptions,
): Promise<GeneratedVideo[]> {
  if (keyframes.length === 0) throw new Error('No keyframes provided');

  const duration = options?.duration || durationInSeconds(product.duration);
  const resolution = options?.resolution || '9:16_720p';
  const failClosed = options?.failClosed === true;
  const demoMode = options?.demoMode || process.env.DEMO_MODE === 'true' || (!failClosed && !process.env.ARK_API_KEY);
  if (demoMode) {
    const selection = resolveSelection({ platform: product.platform, style: product.style, duration: product.duration, language: product.language, ...(product.custom ? { custom: product.custom } : {}) });
    return buildDemoResult(selection, product, { platformMode: options?.platformMode || 'demo' }).videos;
  }
  const videos: GeneratedVideo[] = [];
  const appendVideo = async (video: GeneratedVideo, index = videos.length) => {
    videos.push(video);
    await options?.onVideo?.(video, index);
  };
  if (failClosed && (!options?.plan || !options.capability)) throw new Error('provider_capability_unverified');
  const plannedScenes = options?.plan?.scenes;
  if (plannedScenes && options.capability) {
    const plannedVideos: GeneratedVideo[] = [];
    for (let index = 0; index < plannedScenes.length; index += 1) {
      const planned = plannedScenes[index];
      const keyframe = keyframes.find((item) => item.id === planned.sourceKeyframeId);
      if (!keyframe) throw new Error('selection_unavailable');
      const startedAt = Date.now();
      try {
        const prompt = scenePrompt(keyframe, product, script, index, plannedScenes.length, keyframes);
        const existingTaskId = options.resumeTaskIds?.[planned.sceneId];
        const created = existingTaskId ? { taskId: existingTaskId } : await createSeedanceTask({ sceneId: planned.sceneId, sourceKeyframeId: planned.sourceKeyframeId, requestedDurationSeconds: planned.requestedDurationSeconds, prompt, imageUrl: keyframe.imageUrl, output: options.plan!.output }, options.capability);
        if (!existingTaskId) await options?.onTaskCreated?.(planned.sceneId, created.taskId, index);
        const generated = await pollSeedanceTask(created.taskId, options.capability);
        const video: GeneratedVideo = { id: planned.sceneId, videoUrl: generated.videoUrl, posterUrl: keyframe.imageUrl, title: `${product.name} | ${keyframe.label}`, platform: product.platform, caption: script.caption, hashtags: script.hashtags, createdAt: new Date().toISOString(), source: 'byteplus', status: 'success', taskId: generated.taskId, requestId: generated.requestId || created.requestId, elapsedMs: generated.elapsedMs };
        plannedVideos.push(video); await appendVideo(video, index);
      } catch (error) {
        const metadata = errorMetadata(error);
        const failed: GeneratedVideo = { id: planned.sceneId, videoUrl: '', posterUrl: '', title: `${product.name} | ${keyframe.label}`, platform: product.platform, caption: script.caption, hashtags: script.hashtags, createdAt: new Date().toISOString(), source: 'byteplus', status: 'error', error: publicError(error), ...(metadata.requestId ? { requestId: metadata.requestId } : {}), ...(metadata.taskId ? { taskId: metadata.taskId } : {}), elapsedMs: metadata.elapsedMs || Date.now() - startedAt };
        await options?.onVideoError?.(failed, index, error); plannedVideos.push(failed); await appendVideo(failed, index);
        if (!options.continueOnError) throw error;
      }
    }
    return videos;
  }
  const totalDeadlineMs = Math.min(
    Math.max(options?.totalDeadlineMs || DEFAULT_TOTAL_DEADLINE_MS, 1_000),
    DEFAULT_TOTAL_DEADLINE_MS,
  );
  const orchestrationStartedAt = Date.now();
  for (let index = 0; index < keyframes.length; index++) {
    const keyframe = keyframes[index];
    const startedAt = Date.now();
    const remainingMs = totalDeadlineMs - (Date.now() - orchestrationStartedAt);
    const remainingClips = keyframes.length - index;
    const clipDeadlineMs = Math.min(
      MAX_CLIP_DEADLINE_MS,
      Math.floor(remainingMs / remainingClips),
    );

    if (clipDeadlineMs < 1_000) {
      if (failClosed) throw new Error('Video generation budget exhausted before this clip started');
      await appendVideo(
        fallbackVideo(
          keyframe,
          product,
          script,
          'Video generation budget exhausted before this clip started',
          { elapsedMs: Date.now() - startedAt },
          index,
        ),
      );
      continue;
    }
    if (demoMode) {
      await appendVideo(
        fallbackVideo(keyframe, product, script, 'Demo/fallback mode enabled', {
          elapsedMs: Date.now() - startedAt,
        }, index),
      );
      continue;
    }

    try {
      const generated = await generateVideoFromImage(keyframe.imageUrl, {
        prompt: scenePrompt(keyframe, product, script, index, keyframes.length, keyframes),
        duration,
        resolution,
        deadlineMs: clipDeadlineMs,
      });
      await appendVideo({
        id: `video-${Date.now()}-${index}`,
        videoUrl: generated.videoUrl,
        posterUrl: keyframe.imageUrl,
        title: `${product.name} | ${keyframe.label}`,
        platform: product.platform,
        caption: script.caption,
        hashtags: script.hashtags,
        createdAt: new Date().toISOString(),
        source: 'byteplus',
        status: 'success',
        ...(generated.requestId ? { requestId: generated.requestId } : {}),
        taskId: generated.taskId,
        elapsedMs: generated.elapsedMs,
      });
    } catch (error) {
      if (failClosed) {
        const metadata = errorMetadata(error);
        await options?.onVideoError?.({
          ...fallbackVideo(
            keyframe,
            product,
            script,
            publicError(error),
            { ...metadata, elapsedMs: metadata.elapsedMs || Date.now() - startedAt },
            index,
          ),
          videoUrl: '',
          source: 'byteplus',
          status: 'error',
        }, index, error);
        if (options?.continueOnError) {
          await appendVideo({
            ...fallbackVideo(
              keyframe,
              product,
              script,
              publicError(error),
              { ...metadata, elapsedMs: metadata.elapsedMs || Date.now() - startedAt },
              index,
            ),
            videoUrl: '',
            source: 'byteplus',
            status: 'error',
          }, index);
          continue;
        }
        throw error;
      }
      await appendVideo(
        fallbackVideo(
          keyframe,
          product,
          script,
          publicError(error),
          { ...errorMetadata(error), elapsedMs: errorMetadata(error).elapsedMs || Date.now() - startedAt },
          index,
        ),
      );
    }
  }

  return videos;
}

export async function regenerateVideo(
  keyframe: Keyframe,
  product: ProductDraft,
  script: VideoScript,
  variant = 0,
  options?: Omit<VideoGenerationOptions, 'demoMode'> & { demoMode?: boolean },
): Promise<GeneratedVideo> {
  const startedAt = Date.now();
  const demoMode = options?.demoMode || process.env.DEMO_MODE === 'true' || !process.env.ARK_API_KEY;
  const duration = options?.duration || durationInSeconds(product.duration);
  const resolution = options?.resolution || '9:16_720p';
  if (demoMode) {
    const selection = resolveSelection({ platform: product.platform, style: product.style, duration: product.duration, language: product.language, ...(product.custom ? { custom: product.custom } : {}) });
    return buildDemoResult(selection, product, { platformMode: 'demo', variant }).videos[0];
  }

  try {
    const generated = await generateVideoFromImage(keyframe.imageUrl, {
      prompt: `${scenePrompt(keyframe, product, script, 0, 1, [keyframe])} Variant ${variant + 1}.`,
      duration,
      resolution,
    });

    return {
      id: `video-${Date.now()}`,
      videoUrl: generated.videoUrl,
      posterUrl: keyframe.imageUrl,
      title: `${product.name} | ${keyframe.label}`,
      platform: product.platform,
      caption: script.caption,
      hashtags: script.hashtags,
      createdAt: new Date().toISOString(),
      source: 'byteplus',
      status: 'success',
      ...(generated.requestId ? { requestId: generated.requestId } : {}),
      taskId: generated.taskId,
      elapsedMs: generated.elapsedMs,
    };
  } catch (error) {
    return fallbackVideo(keyframe, product, script, publicError(error), {
      ...errorMetadata(error),
      elapsedMs: errorMetadata(error).elapsedMs || Date.now() - startedAt,
    });
  }
}

export function getEstimatedGenerationTime(): number {
  return 75;
}
