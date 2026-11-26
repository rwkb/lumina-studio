/** API route for initial and targeted keyframe generation. */

import { NextRequest, NextResponse } from 'next/server';
import {
  generateKeyframes,
  regenerateKeyframe,
} from '@/lib/wizard/api/keyframe-generation';
import { KEYFRAME_LABELS, type ProductDraft, type VideoScript } from '@/lib/wizard/types';
import { getPlatformConfig, isConfiguredBytePlus } from '@/lib/platform/config';
import { errorResponse } from '@/lib/platform/http';

export const maxDuration = 180;

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();
  let configured = false;

  try {
    const body = await request.json();
    const {
      product,
      script,
      regenerateIndex,
      demoMode = false,
    } = body as {
      product?: ProductDraft;
      script?: VideoScript;
      regenerateIndex?: number;
      demoMode?: boolean;
    };

    if (!product || !script) {
      return NextResponse.json(
        { source: 'fallback', status: 'error', error: 'Product and script are required', requestId, elapsedMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const config = getPlatformConfig({ demoMode });
    configured = config.mode === 'byteplus';
    if (configured && (!isConfiguredBytePlus(config) || !process.env.ARK_API_KEY)) {
      return errorResponse(requestId, startedAt, config.configurationError || 'BytePlus keyframe generation is unavailable', 503, config.mode);
    }
    const isTargeted = regenerateIndex !== undefined;
    if (isTargeted && (!Number.isInteger(regenerateIndex) || regenerateIndex < 0 || regenerateIndex >= KEYFRAME_LABELS.length)) {
      return NextResponse.json(
        { source: 'fallback', status: 'error', error: 'regenerateIndex must identify one of the four keyframes', requestId, elapsedMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const result = isTargeted
      ? await regenerateKeyframe(product, script, regenerateIndex as number, { demoMode, failClosed: configured })
      : await generateKeyframes(product, script, { demoMode, failClosed: configured });
    const elapsedMs = Date.now() - startedAt;
    const metadata = {
      source: result.source,
      status: result.status,
      error: result.error,
      requestId: result.requestId || requestId,
      elapsedMs,
    };

    return NextResponse.json({
      success: result.source === 'byteplus',
      keyframes: result.keyframes,
      keyframe: isTargeted ? result.keyframes[0] : undefined,
      regenerateIndex: isTargeted ? regenerateIndex : undefined,
      source: result.source,
      status: result.status,
      error: result.error,
      requestId,
      elapsedMs,
      usedFallback: result.fallbackCount > 0,
      fallbackCount: result.fallbackCount,
      successCount: result.successCount,
      errorDetails: result.errorDetails,
      metadata,
    });
  } catch {
    return NextResponse.json(
      { source: configured ? 'byteplus' : 'fallback', status: 'error', error: configured ? 'Keyframe generation failed in configured BytePlus mode' : 'Failed to generate keyframes', requestId, elapsedMs: Date.now() - startedAt, metadata: { source: configured ? 'byteplus' : 'fallback', status: 'error', requestId } },
      { status: configured ? 503 : 500 },
    );
  }
}
