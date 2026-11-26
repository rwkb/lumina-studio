/** Keyframe generation through BytePlus Seedream with explicit fallback metadata. */

import { BytePlusClientError, generateImageFromPromptWithMetadata } from '@/lib/api/byteplus-client';
import { FALLBACK_KEYFRAMES } from '../fallback-data';
import { KEYFRAME_LABELS, type Keyframe, type ProductDraft, type VideoScript } from '../types';
import type { GenerationSource, GenerationStatus } from '../types';

export interface KeyframeGenerationResult {
  keyframes: Keyframe[];
  successCount: number;
  fallbackCount: number;
  errorDetails: string[];
  source: GenerationSource;
  status: GenerationStatus;
  error?: string;
  requestId?: string;
  elapsedMs?: number;
}

function publicError(error: unknown): string {
  if (error instanceof BytePlusClientError && error.code === 'timeout') {
    return 'Keyframe provider timed out';
  }
  if (error instanceof BytePlusClientError && error.code === 'configuration') {
    return 'Keyframe provider credentials are not configured';
  }
  return error instanceof Error && error.message.includes('invalid')
    ? 'Provider returned an invalid image response'
    : 'Keyframe provider unavailable';
}

function errorMetadata(error: unknown): { requestId?: string; elapsedMs?: number } {
  if (error instanceof BytePlusClientError) {
    return {
      ...(error.requestId ? { requestId: error.requestId } : {}),
      elapsedMs: error.elapsedMs,
    };
  }
  return {};
}

function fallbackFrame(
  index: number,
  error?: string,
  metadata?: { requestId?: string; elapsedMs?: number },
): Keyframe {
  const frame = FALLBACK_KEYFRAMES[index];
  return {
    ...frame,
    id: `kf-${Date.now()}-${index}`,
    ...(error ? { error } : {}),
    ...(metadata?.requestId ? { requestId: metadata.requestId } : {}),
    ...(metadata?.elapsedMs !== undefined ? { elapsedMs: metadata.elapsedMs } : {}),
  };
}

function resultMetadata(
  keyframes: Keyframe[],
  successCount: number,
  errorDetails: string[],
  startedAt: number,
): KeyframeGenerationResult {
  const fallbackCount = keyframes.length - successCount;
  const status: GenerationStatus =
    successCount === keyframes.length
      ? 'success'
      : successCount > 0
        ? 'partial'
        : 'fallback';
  const requestId = keyframes.find((frame) => frame.requestId)?.requestId;
  return {
    keyframes,
    successCount,
    fallbackCount,
    errorDetails,
    source: successCount === keyframes.length ? 'byteplus' : 'fallback',
    status,
    ...(errorDetails[0] ? { error: errorDetails[0] } : {}),
    ...(requestId ? { requestId } : {}),
    elapsedMs: Date.now() - startedAt,
  };
}

/** Generate the initial four keyframes sequentially. */
export async function generateKeyframes(
  product: ProductDraft,
  script: VideoScript,
  options?: { demoMode?: boolean; failClosed?: boolean },
): Promise<KeyframeGenerationResult> {
  const failClosed = options?.failClosed === true;
  const startedAt = Date.now();
  const demoMode = options?.demoMode || process.env.DEMO_MODE === 'true' || (!failClosed && !process.env.ARK_API_KEY);
  if (demoMode) {
    return resultMetadata(
      FALLBACK_KEYFRAMES.map((frame, index) => fallbackFrame(index, 'Demo/fallback mode enabled')),
      0,
      ['Demo/fallback mode enabled'],
      startedAt,
    );
  }

  const keyframes: Keyframe[] = [];
  const errorDetails: string[] = [];
  let successCount = 0;

  for (let index = 0; index < KEYFRAME_LABELS.length; index++) {
    const label = KEYFRAME_LABELS[index];
    const frameStartedAt = Date.now();
    try {
      const generated = await generateImageFromPromptWithMetadata(
        buildKeyframePrompt(product, script, label),
        {
          size: '2k',
          referenceImageUrl: product.imageUrl || undefined,
        },
      );
      keyframes.push({
        id: `kf-${startedAt}-${index}`,
        label,
        imageUrl: generated.imageUrl,
        source: 'byteplus',
        status: 'success',
        ...(generated.requestId ? { requestId: generated.requestId } : {}),
        elapsedMs: generated.elapsedMs,
      });
      successCount++;
    } catch (error) {
      if (failClosed) throw error;
      const message = publicError(error);
      errorDetails.push(`[${label}] ${message}`);
      keyframes.push(fallbackFrame(index, message, {
        ...errorMetadata(error),
        elapsedMs: errorMetadata(error).elapsedMs || Date.now() - frameStartedAt,
      }));
    }
  }

  return resultMetadata(keyframes, successCount, errorDetails, startedAt);
}

/** Regenerate only one requested keyframe and return its replacement metadata. */
export async function regenerateKeyframe(
  product: ProductDraft,
  script: VideoScript,
  index: number,
  options?: { demoMode?: boolean; failClosed?: boolean },
): Promise<KeyframeGenerationResult> {
  const startedAt = Date.now();
  const failClosed = options?.failClosed === true;
  const label = KEYFRAME_LABELS[index];
  const demoMode = options?.demoMode || process.env.DEMO_MODE === 'true' || (!failClosed && !process.env.ARK_API_KEY);
  if (demoMode) {
    return resultMetadata(
      [fallbackFrame(index, 'Demo/fallback mode enabled')],
      0,
      ['Demo/fallback mode enabled'],
      startedAt,
    );
  }

  try {
    const generated = await generateImageFromPromptWithMetadata(
      buildKeyframePrompt(product, script, label),
      {
        size: '2k',
        referenceImageUrl: product.imageUrl || undefined,
      },
    );
    return resultMetadata(
      [{
        id: `kf-${startedAt}-${index}`,
        label,
        imageUrl: generated.imageUrl,
        source: 'byteplus',
        status: 'success',
        ...(generated.requestId ? { requestId: generated.requestId } : {}),
        elapsedMs: generated.elapsedMs,
      }],
      1,
      [],
      startedAt,
    );
  } catch (error) {
    if (failClosed) throw error;
    const message = publicError(error);
    return resultMetadata([fallbackFrame(index, message, errorMetadata(error))], 0, [message], startedAt);
  }
}

function buildKeyframePrompt(
  product: ProductDraft,
  script: VideoScript,
  label: string,
): string {
  const labelSpecifics: Record<string, string> = {
    'Hero Close-up': 'extreme close-up of the product texture with shallow depth of field',
    Lifestyle: 'the product in an aspirational natural lifestyle setting',
    'Dynamic Shot': 'the product in a dynamic angle with energetic movement',
    'End Frame': 'a clean product hero shot suitable for a CTA',
  };

  return `Professional ${product.style} fashion and beauty product photography.
Shot type: ${labelSpecifics[label]}.
Product name: ${product.name}.
Product description: ${product.description}.
Story context: ${script.body}.
Uploaded product image reference: ${product.imageUrl || 'not provided'}.
Platform: ${product.platform}.
Duration: ${product.duration}.
Language: ${product.language}.
Brand notes: ${product.brandNotes || 'None provided'}.
Output a vertical 9:16 high-resolution image with no text, logos, or watermarks.`;
}
