/** API route for initial and targeted keyframe generation. */

import { NextRequest, NextResponse } from 'next/server';
import {
  generateKeyframes,
  regenerateKeyframe,
} from '@/lib/wizard/api/keyframe-generation';
import { KEYFRAME_LABELS, type ProductDraft, type VideoScript } from '@/lib/wizard/types';
import { getPlatformAdapter } from '@/lib/platform';
import { getPlatformConfig, isConfiguredBytePlus } from '@/lib/platform/config';
import { isArtifactUrlAllowed } from '@/lib/platform/artifact-url-policy';
import { errorResponse, boundedString } from '@/lib/platform/http';
import { fetchTrustedImage, uploadArtifactBytes } from '@/lib/platform/media-artifacts';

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
      projectId,
      sourceArtifactId,
    } = body as {
      product?: ProductDraft;
      script?: VideoScript;
      regenerateIndex?: number;
      demoMode?: boolean;
      projectId?: string;
      sourceArtifactId?: string;
    };

    if (!product || !script) {
      return NextResponse.json(
        { source: 'fallback', status: 'error', error: 'Product and script are required', requestId, elapsedMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const config = getPlatformConfig({ demoMode });
    configured = config.mode === 'byteplus';
    const adapter = getPlatformAdapter(config);
    if (configured && (!isConfiguredBytePlus(config) || !process.env.ARK_API_KEY)) {
      return errorResponse(requestId, startedAt, config.configurationError || 'BytePlus keyframe generation is unavailable', 503, config.mode);
    }
    if (configured && product.imageUrl && !boundedString(sourceArtifactId, 128)) {
      return errorResponse(requestId, startedAt, 'Configured BytePlus keyframe generation requires a source artifact reference', 400, config.mode);
    }
    let generationProduct = product;
    if (configured && sourceArtifactId) {
      const source = await adapter.getArtifact(sourceArtifactId, requestId);
      if (!source?.downloadUrl || !isArtifactUrlAllowed(source.downloadUrl, config)) {
        return errorResponse(requestId, startedAt, 'Configured BytePlus source artifact delivery is unavailable', 503, config.mode);
      }
      generationProduct = { ...product, imageUrl: source.downloadUrl };
    }
    const isTargeted = regenerateIndex !== undefined;
    if (isTargeted && (!Number.isInteger(regenerateIndex) || regenerateIndex < 0 || regenerateIndex >= KEYFRAME_LABELS.length)) {
      return NextResponse.json(
        { source: 'fallback', status: 'error', error: 'regenerateIndex must identify one of the four keyframes', requestId, elapsedMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const result = isTargeted
      ? await regenerateKeyframe(generationProduct, script, regenerateIndex as number, { demoMode, failClosed: configured })
      : await generateKeyframes(generationProduct, script, { demoMode, failClosed: configured });
    let responseKeyframes = result.keyframes;
    if (configured && responseKeyframes.length > 0) {
      const providerHosts = (process.env.SEEDREEL_PROVIDER_HOST_ALLOWLIST || '').split(',').map((item) => item.trim()).filter(Boolean);
      if (providerHosts.length === 0) {
        try {
          providerHosts.push(new URL(process.env.BYTEPLUS_API_BASE || 'https://ark.ap-southeast.bytepluses.com/api/v3').hostname);
        } catch {
          throw new Error('BytePlus provider host is not configured');
        }
      }
      const uploaded = await Promise.all(responseKeyframes.map(async (keyframe) => {
        const media = await fetchTrustedImage(keyframe.imageUrl, { hostAllowlist: providerHosts });
        const published = await uploadArtifactBytes(adapter, {
          projectId: boundedString(projectId, 128),
          kind: 'keyframe',
          contentType: media.contentType,
          filename: `${keyframe.id}.image`,
        }, media, requestId);
        if (!published.delivery?.downloadUrl) throw new Error('Signed keyframe delivery is unavailable');
        return {
          ...keyframe,
          artifactId: published.artifact.artifactId,
          imageUrl: published.delivery.downloadUrl,
        };
      }));
      responseKeyframes = uploaded;
    }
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
      keyframes: responseKeyframes,
      keyframe: isTargeted ? responseKeyframes[0] : undefined,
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
