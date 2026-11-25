/** API route for video generation with explicit provider/fallback and assembly metadata. */

import { NextRequest, NextResponse } from 'next/server';
import { assembleVideos } from '@/lib/wizard/api/assembly';
import { generateVideos } from '@/lib/wizard/api/video-generation';
import type { Keyframe, ProductDraft, VideoScript } from '@/lib/wizard/types';

export const maxDuration = 180;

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
    } = body as {
      keyframes?: Keyframe[];
      product?: ProductDraft;
      script?: VideoScript;
      demoMode?: boolean;
      duration?: number;
      resolution?: string;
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

    const videos = await generateVideos(keyframes, product, script, {
      demoMode,
      duration,
      resolution,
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
    const assembly = await assembleVideos(videos, { requestId });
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
      videos: videos.map((video) => ({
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
  } catch {
    return NextResponse.json(
      { source: 'fallback', status: 'error', error: 'Failed to generate video', requestId, elapsedMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
}
