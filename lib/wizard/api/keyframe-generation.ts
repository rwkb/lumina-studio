/** Keyframe generation through BytePlus Seedream with explicit fallback metadata. */

import { BytePlusClientError, generateImageFromPromptWithMetadata } from '@/lib/api/byteplus-client';
import { FALLBACK_KEYFRAMES } from '../fallback-data';
import { KEYFRAME_LABELS, type Keyframe, type ProductDraft, type VideoScript } from '../types';
import type { GenerationSource, GenerationStatus } from '../types';
import { resolveSelection } from '@/lib/selection/contract';
import { buildDemoKeyframes } from '@/lib/selection/demo';
import { buildKeyframePrompt as buildStructuredKeyframePrompt } from '@/lib/selection/prompts';
import { getPlatformConfig, isConfiguredBytePlus, isLocalProviderEnabled } from '@/lib/platform/config';
import { isDecisionUnresolved } from '@/lib/selection/decision-gates';
import { selectionGate } from '@/lib/selection/gates';
import { loadSeedreamOutputPolicy } from '@/lib/provider/seedream-output-policy';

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
    id: `fallback-kf-${index}`,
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
  options?: { demoMode?: boolean; failClosed?: boolean; liveDemo?: boolean },
): Promise<KeyframeGenerationResult> {
  const failClosed = options?.failClosed === true;
  const startedAt = Date.now();
  const platform = getPlatformConfig({ liveDemo: options?.liveDemo });
  const selection = resolveSelection({ platform: product.platform, style: product.style, duration: product.duration, language: product.language, ...(product.custom ? { custom: product.custom } : {}) });
  const gate = options?.liveDemo ? undefined : selectionGate(selection, platform.mode, 'keyframes');
  const outputPolicy = platform.mode === 'byteplus' && !options?.liveDemo ? await loadSeedreamOutputPolicy() : undefined;
  const configuredProviderAllowed = isConfiguredBytePlus(platform) && Boolean(process.env.ARK_API_KEY) && (options?.liveDemo === true || Boolean(outputPolicy?.policy)) && !gate;
  const directProviderAllowed = configuredProviderAllowed || (isLocalProviderEnabled(platform) && !isDecisionUnresolved('DEC-006'));
  const demoMode = options?.demoMode || process.env.DEMO_MODE === 'true' || !directProviderAllowed;
  if (demoMode) {
    const demoKeyframes = buildDemoKeyframes(selection, product);
    return resultMetadata(demoKeyframes, 0, ['Demo preview-only mode enabled'], startedAt);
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
  options?: { demoMode?: boolean; failClosed?: boolean; liveDemo?: boolean },
): Promise<KeyframeGenerationResult> {
  const startedAt = Date.now();
  const failClosed = options?.failClosed === true;
  const label = KEYFRAME_LABELS[index];
  const platform = getPlatformConfig({ liveDemo: options?.liveDemo });
  const selection = resolveSelection({ platform: product.platform, style: product.style, duration: product.duration, language: product.language, ...(product.custom ? { custom: product.custom } : {}) });
  const gate = options?.liveDemo ? undefined : selectionGate(selection, platform.mode, 'keyframes');
  const outputPolicy = platform.mode === 'byteplus' && !options?.liveDemo ? await loadSeedreamOutputPolicy() : undefined;
  const configuredProviderAllowed = isConfiguredBytePlus(platform) && Boolean(process.env.ARK_API_KEY) && (options?.liveDemo === true || Boolean(outputPolicy?.policy)) && !gate;
  const directProviderAllowed = configuredProviderAllowed || (isLocalProviderEnabled(platform) && !isDecisionUnresolved('DEC-006'));
  const demoMode = options?.demoMode || process.env.DEMO_MODE === 'true' || !directProviderAllowed;
  if (demoMode) {
    return resultMetadata([buildDemoKeyframes(selection, product)[index]], 0, ['Demo preview-only mode enabled'], startedAt);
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

function buildKeyframePrompt(product: ProductDraft, script: VideoScript, label: string): string {
  const selection = resolveSelection({ platform: product.platform, style: product.style, duration: product.duration, language: product.language, ...(product.custom ? { custom: product.custom } : {}) });
  return buildStructuredKeyframePrompt({ selection, product, script }, label);
}
