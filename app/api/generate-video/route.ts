/** Compatibility facade for local video generation and asynchronous BytePlus jobs. */

import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { assembleVideos } from '@/lib/wizard/api/assembly';
import { generateVideos } from '@/lib/wizard/api/video-generation';
import { getPlatformAdapter } from '@/lib/platform';
import { isAdapterError } from '@/lib/platform/adapters';
import { getPlatformConfig, isConfiguredBytePlus } from '@/lib/platform/config';
import { stageUrl } from '@/lib/platform/adapters';
import type { Keyframe, ProductDraft, VideoScript } from '@/lib/wizard/types';

export const maxDuration = 180;
const VIDEO_GENERATION_BUDGET_MS = 140_000;
const ASSEMBLY_BUDGET_MS = 30_000;

function idempotencyKey(body: {
  keyframes: Keyframe[];
  product: ProductDraft;
  script: VideoScript;
  duration?: number;
  resolution?: string;
  sourceArtifactId?: string;
}): string {
  return createHash('sha256')
    .update(JSON.stringify({
      keyframeIds: body.keyframes.map((keyframe) => keyframe.id),
      product: body.product,
      script: body.script,
      duration: body.duration,
      resolution: body.resolution,
      sourceArtifactId: body.sourceArtifactId,
    }))
    .digest('hex');
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();

  try {
    const body = await request.json();
    const {
      keyframes,
      product,
      script,
      demoMode = false,
      duration,
      resolution,
      projectId,
      sourceArtifactId,
    } = body as {
      keyframes?: Keyframe[];
      product?: ProductDraft;
      script?: VideoScript;
      demoMode?: boolean;
      duration?: number;
      resolution?: string;
      projectId?: string;
      sourceArtifactId?: string;
    };

    if (!keyframes || keyframes.length === 0) {
      return NextResponse.json(
        { source: 'fallback', status: 'error', error: 'At least one keyframe is required', requestId, elapsedMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    if (!product || !script) {
      return NextResponse.json(
        { source: 'fallback', status: 'error', error: 'Product and script are required', requestId, elapsedMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const config = getPlatformConfig({ demoMode });
    const adapter = getPlatformAdapter(config);
    if (config.mode === 'byteplus') {
      if (!isConfiguredBytePlus(config) || !adapter.dispatchJob) {
        return NextResponse.json(
          { source: 'byteplus', status: 'error', error: config.configurationError || 'BytePlus asynchronous job dispatch is unavailable', requestId, elapsedMs: Date.now() - startedAt },
          { status: 503 },
        );
      }

      const job = await adapter.createOrResumeJob({
        projectId,
        type: 'video',
        requestId,
        idempotencyKey: idempotencyKey({ keyframes, product, script, duration, resolution, sourceArtifactId }),
        metadata: {
          duration: duration || Number.parseInt(product.duration, 10) || 30,
          resolution: resolution || '9:16_720p',
          keyframeCount: keyframes.length,
        },
      });
      if (job.status === 'queued' && job.job.result === undefined) {
        await adapter.dispatchJob({
          jobId: job.jobId,
          payload: { keyframes, product, script, duration, resolution, sourceArtifactId },
        });
      }
      const statusUrl = stageUrl(request.url, job.jobId);
      return NextResponse.json(
        {
          ...job,
          success: false,
          source: 'byteplus',
          status: job.status === 'succeeded' || job.status === 'partial' ? job.status : 'queued',
          statusUrl,
          videos: job.job.result?.videos || [],
          requestId,
          elapsedMs: Date.now() - startedAt,
          metadata: {
            adapter: 'byteplus',
            asynchronous: true,
            sourceArtifactId,
            generation: { duration: duration || Number.parseInt(product.duration, 10) || 30, resolution: resolution || '9:16_720p' },
          },
        },
        { status: 202 },
      );
    }

    // Demo/local mode intentionally retains the existing immediate compatibility response.
    const videos = await generateVideos(keyframes, product, script, {
      demoMode: config.mode === 'demo' || config.mode === 'local' && (demoMode || !process.env.ARK_API_KEY),
      duration,
      resolution,
      totalDeadlineMs: VIDEO_GENERATION_BUDGET_MS,
    });
    const successfulCount = videos.filter((video) => video.status === 'success').length;
    const source = successfulCount === videos.length ? 'byteplus' : 'fallback';
    const status = successfulCount === videos.length
      ? 'success'
      : successfulCount > 0
        ? 'partial'
        : 'fallback';
    const elapsedMs = Date.now() - startedAt;
    const requestedDuration = duration || Number.parseInt(product.duration, 10) || 30;
    const requestedResolution = resolution || '9:16_720p';
    const assembly = await assembleVideos(videos, {
      requestId,
      deadlineMs: ASSEMBLY_BUDGET_MS,
    });
    const assemblySucceeded = Boolean(
      assembly.videoUrl && (assembly.status === 'success' || assembly.status === 'partial'),
    );
    const resultVideos = assemblySucceeded
      ? videos.map((video, index) =>
          index === 0
            ? {
                ...video,
                videoUrl: assembly.videoUrl as string,
                title: `${product.name} | Assembled video`,
                source: assembly.source,
                status: assembly.status,
                requestId: assembly.requestId || video.requestId || requestId,
                elapsedMs: assembly.elapsedMs,
              }
            : video,
        )
      : videos;
    const error = videos.find((video) => video.error)?.error || assembly.error;
    const metadata = {
      source,
      status,
      error,
      requestId,
      elapsedMs,
      taskIds: videos.map((video) => video.taskId).filter(Boolean),
      providerRequestIds: videos.map((video) => video.requestId).filter(Boolean),
      generation: { duration: requestedDuration, resolution: requestedResolution },
      assembly,
    };

    return NextResponse.json({
      success: source === 'byteplus' && status === 'success',
      videos: resultVideos.map((video) => ({
        ...video,
        requestId: video.requestId || requestId,
        elapsedMs: video.elapsedMs ?? elapsedMs,
      })),
      source,
      status,
      error,
      requestId,
      elapsedMs,
      assembly,
      generation: { duration: requestedDuration, resolution: requestedResolution },
      metadata,
    });
  } catch (error) {
    if (isAdapterError(error)) {
      return NextResponse.json(
        { source: 'byteplus', status: 'error', error: error.publicMessage, requestId, elapsedMs: Date.now() - startedAt },
        { status: error.statusCode },
      );
    }
    return NextResponse.json(
      { source: 'fallback', status: 'error', error: 'Failed to generate video', requestId, elapsedMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
}
