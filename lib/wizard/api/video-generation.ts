/** Video generation through BytePlus Seedance with explicit fallback metadata. */

import { BytePlusClientError, createSeedanceTask, pollSeedanceTask } from '@/lib/api/byteplus-client';
import type { SeedanceCapabilityManifest } from '@/lib/provider/seedance-capabilities';
import type { ScenePlan } from '@/lib/video/scene-planner';
import type { GeneratedVideo, Keyframe, ProductDraft, VideoScript } from '../types';
import { FALLBACK_VIDEO_URL } from '../fallback-data';
import { resolveSelection } from '@/lib/selection/contract';
import { buildDemoResult } from '@/lib/selection/demo';
import { buildScenePrompt } from '@/lib/selection/prompts';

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

  const selection = resolveSelection({ platform: product.platform, style: product.style, duration: product.duration, language: product.language, ...(product.custom ? { custom: product.custom } : {}) });
  const demoMode = options?.demoMode || process.env.DEMO_MODE === 'true';
  if (demoMode) {
    return buildDemoResult(selection, product, { platformMode: options?.platformMode || 'demo' }).videos;
  }
  if (!options?.plan || !options.capability) throw new Error('provider_capability_unverified');
  const videos: GeneratedVideo[] = [];
  const appendVideo = async (video: GeneratedVideo, index = videos.length) => {
    videos.push(video);
    await options?.onVideo?.(video, index);
  };
  const plannedScenes = options.plan.scenes;
  for (let index = 0; index < plannedScenes.length; index += 1) {
    const planned = plannedScenes[index];
    const keyframe = keyframes.find((item) => item.id === planned.sourceKeyframeId);
    if (!keyframe) throw new Error('selection_unavailable');
    const startedAt = Date.now();
    try {
      const prompt = buildScenePrompt({ selection, product, script }, {
        sceneId: planned.sceneId,
        sourceKeyframeId: planned.sourceKeyframeId,
        requestedDuration: planned.requestedDurationSeconds,
        start: planned.startSeconds,
        end: planned.endSeconds,
        previous: index > 0 ? plannedScenes[index - 1].sourceKeyframeId : 'opening frame',
        next: index < plannedScenes.length - 1 ? plannedScenes[index + 1].sourceKeyframeId : 'closing frame',
      });
      const existingTaskId = options.resumeTaskIds?.[planned.sceneId];
      const created = existingTaskId ? { taskId: existingTaskId } : await createSeedanceTask({ sceneId: planned.sceneId, sourceKeyframeId: planned.sourceKeyframeId, requestedDurationSeconds: planned.requestedDurationSeconds, prompt, imageUrl: keyframe.imageUrl, output: options.plan.output }, options.capability);
      if (!existingTaskId) await options.onTaskCreated?.(planned.sceneId, created.taskId, index);
      const generated = await pollSeedanceTask(created.taskId, options.capability);
      const video: GeneratedVideo = { id: planned.sceneId, videoUrl: generated.videoUrl, posterUrl: keyframe.imageUrl, title: `${product.name} | ${keyframe.label}`, platform: product.platform, caption: script.caption, hashtags: script.hashtags, createdAt: new Date().toISOString(), source: 'byteplus', status: 'success', taskId: generated.taskId, requestId: generated.requestId || created.requestId, elapsedMs: generated.elapsedMs };
      await appendVideo(video, index);
    } catch (error) {
      const metadata = errorMetadata(error);
      const failed: GeneratedVideo = { id: planned.sceneId, videoUrl: '', posterUrl: '', title: `${product.name} | ${keyframe.label}`, platform: product.platform, caption: script.caption, hashtags: script.hashtags, createdAt: new Date().toISOString(), source: 'byteplus', status: 'error', error: publicError(error), ...(metadata.requestId ? { requestId: metadata.requestId } : {}), ...(metadata.taskId ? { taskId: metadata.taskId } : {}), elapsedMs: metadata.elapsedMs || Date.now() - startedAt };
      await options.onVideoError?.(failed, index, error); await appendVideo(failed, index);
      if (!options.continueOnError) throw error;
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
  const demoMode = options?.demoMode || process.env.DEMO_MODE === 'true';
  const selection = resolveSelection({ platform: product.platform, style: product.style, duration: product.duration, language: product.language, ...(product.custom ? { custom: product.custom } : {}) });
  if (demoMode) return buildDemoResult(selection, product, { platformMode: 'demo', variant }).videos[0];
  throw new Error('provider_capability_unverified');
}

export function getEstimatedGenerationTime(): number {
  return 75;
}
