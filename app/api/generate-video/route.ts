/** Compatibility facade for local video generation and asynchronous BytePlus jobs. */

import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { assembleVideos } from '@/lib/wizard/api/assembly';
import { generateVideos } from '@/lib/wizard/api/video-generation';
import { getPlatformAdapter } from '@/lib/platform';
import { isAdapterError } from '@/lib/platform/adapters';
import { getPlatformConfig, isConfiguredBytePlus } from '@/lib/platform/config';
import { boundedNumber, boundedString, errorResponse, readBoundedJson } from '@/lib/platform/http';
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

function validGenerationInput(
  keyframes: unknown,
  product: unknown,
  script: unknown,
): keyframes is Keyframe[] {
  if (!Array.isArray(keyframes) || keyframes.length < 1 || keyframes.length > 4) return false;
  if (!product || typeof product !== 'object' || !script || typeof script !== 'object') return false;
  const productRecord = product as Record<string, unknown>;
  const scriptRecord = script as Record<string, unknown>;
  if (!boundedString(productRecord.name, 200) || !boundedString(productRecord.description, 4_000)) return false;
  if (productRecord.brandNotes !== undefined && typeof productRecord.brandNotes !== 'string' || typeof productRecord.imageUrl === 'string' && productRecord.imageUrl.length > 8_192) return false;
  const scriptFields = ['hook', 'body', 'cta', 'voiceover', 'seedancePrompt', 'caption', 'hashtags'];
  if (!scriptFields.every((field) => boundedString(scriptRecord[field], 8_000))) return false;
  return keyframes.every((keyframe) => {
    if (!keyframe || typeof keyframe !== 'object') return false;
    const record = keyframe as Record<string, unknown>;
    return Boolean(boundedString(record.id, 128) && boundedString(record.label, 100) && boundedString(record.imageUrl, 8_192));
  });
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();
  let responseSource: 'demo' | 'local' | 'byteplus' = 'local';
  let body: Record<string, unknown>;
  try {
    body = await readBoundedJson(request);
  } catch (error) {
    return NextResponse.json(
      { source: 'fallback', status: 'error', error: error instanceof Error ? error.message : 'Request body is invalid', requestId, elapsedMs: Date.now() - startedAt },
      { status: 400 },
    );
  }

  try {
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
      keyframes: Keyframe[];
      product: ProductDraft;
      script: VideoScript;
      demoMode?: boolean;
      duration?: number;
      resolution?: string;
      projectId?: string;
      sourceArtifactId?: string;
    };

    if (!validGenerationInput(keyframes, product, script)) {
      return NextResponse.json(
        { source: 'fallback', status: 'error', error: 'A bounded product, script, and one to four keyframes are required', requestId, elapsedMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const config = getPlatformConfig({ demoMode: demoMode === true });
    responseSource = config.mode;
    const adapter = getPlatformAdapter(config);
    const boundedDuration = boundedNumber(duration, 60);
    const boundedResolution = boundedString(resolution, 32);
    const boundedProjectId = boundedString(projectId, 128);
    const boundedSourceArtifactId = boundedString(sourceArtifactId, 128);
    if (config.mode === 'byteplus') {
      if (!isConfiguredBytePlus(config) || !adapter.dispatchJob) {
        return errorResponse(requestId, startedAt, config.configurationError || 'BytePlus asynchronous job dispatch is unavailable', 503, config.mode);
      }
      if (!boundedSourceArtifactId && product.imageUrl) {
        return errorResponse(requestId, startedAt, 'Configured BytePlus jobs require a source artifact reference', 400, config.mode);
      }
      const dispatchKeyframes = keyframes.map((keyframe) => ({
        ...keyframe,
        artifactId: boundedString(keyframe.artifactId, 128),
        imageUrl: '',
      }));
      if (dispatchKeyframes.some((keyframe) => !keyframe.artifactId)) {
        return errorResponse(requestId, startedAt, 'Configured BytePlus jobs require artifact references for every keyframe', 400, config.mode);
      }
      const dispatchProduct = { ...product, imageUrl: null };

      const job = await adapter.createOrResumeJob({
        projectId: boundedProjectId,
        type: 'video',
        requestId,
        idempotencyKey: idempotencyKey({ keyframes, product, script, duration: boundedDuration, resolution: boundedResolution, sourceArtifactId: boundedSourceArtifactId }),
        metadata: {
          duration: boundedDuration || Number.parseInt(product.duration, 10) || 30,
          resolution: boundedResolution || '9:16_720p',
          keyframeCount: keyframes.length,
        },
      });
      if (job.status === 'queued' && job.job.result === undefined) {
        await adapter.dispatchJob({
          jobId: job.jobId,
          payload: { keyframes: dispatchKeyframes, product: dispatchProduct, script, duration: boundedDuration, resolution: boundedResolution, sourceArtifactId: boundedSourceArtifactId },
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
            sourceArtifactId: boundedSourceArtifactId,
            generation: { duration: boundedDuration || Number.parseInt(product.duration, 10) || 30, resolution: boundedResolution || '9:16_720p' },
          },
        },
        { status: 202 },
      );
    }

    // Demo/local mode intentionally retains the existing immediate compatibility response.
    const videos = await generateVideos(keyframes, product, script, {
      demoMode: config.mode === 'demo' || config.mode === 'local' && (demoMode === true || !process.env.ARK_API_KEY),
      duration: boundedDuration,
      resolution: boundedResolution,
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
    const requestedDuration = boundedDuration || Number.parseInt(product.duration, 10) || 30;
    const requestedResolution = boundedResolution || '9:16_720p';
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
        { source: responseSource, status: 'error', error: error.publicMessage, requestId, elapsedMs: Date.now() - startedAt },
        { status: error.statusCode },
      );
    }
    return NextResponse.json(
      { source: 'fallback', status: 'error', error: 'Failed to generate video', requestId, elapsedMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
}
