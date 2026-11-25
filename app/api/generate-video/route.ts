/** API route for video generation with explicit provider/fallback metadata. */

import { NextRequest, NextResponse } from 'next/server';
import { generateVideos } from '@/lib/wizard/api/video-generation';
import type { Keyframe, ProductDraft, VideoScript } from '@/lib/wizard/types';

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();

  try {
    const body = await request.json();
    const { keyframes, product, script, demoMode = false } = body as {
      keyframes?: Keyframe[];
      product?: ProductDraft;
      script?: VideoScript;
      demoMode?: boolean;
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

    const videos = await generateVideos(keyframes, product, script, { demoMode });
    const source = videos.every((video) => video.source === 'byteplus') ? 'byteplus' : 'fallback';
    const status = videos.every((video) => video.status === 'success') ? 'success' : 'fallback';
    const elapsedMs = Date.now() - startedAt;
    const error = videos.find((video) => video.error)?.error;
    const metadata = { source, status, error, requestId, elapsedMs };

    return NextResponse.json({
      success: source === 'byteplus',
      videos: videos.map((video) => ({ ...video, requestId, elapsedMs })),
      source,
      status,
      error,
      requestId,
      elapsedMs,
      metadata,
    });
  } catch {
    return NextResponse.json(
      { source: 'fallback', status: 'error', error: 'Failed to generate video', requestId, elapsedMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
}
