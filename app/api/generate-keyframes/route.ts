/** API route for initial and targeted keyframe generation. */
import { NextRequest, NextResponse } from 'next/server';
import { generateKeyframes, regenerateKeyframe } from '@/lib/wizard/api/keyframe-generation';
import { KEYFRAME_LABELS, type ProductDraft, type VideoScript } from '@/lib/wizard/types';
import { getPlatformAdapter } from '@/lib/platform';
import { getPlatformConfig, isConfiguredBytePlus } from '@/lib/platform/config';
import { isArtifactUrlAllowed } from '@/lib/platform/artifact-url-policy';
import { publicErrorResponse, readBoundedJson, isBoundedBodyError } from '@/lib/platform/http';
import { fetchTrustedImage, mediaArtifactPublicError, MediaArtifactError, uploadArtifactBytes } from '@/lib/platform/media-artifacts';
import { resolveSelection } from '@/lib/selection/contract';
import { selectionGate } from '@/lib/selection/gates';
import { loadSeedreamOutputPolicy } from '@/lib/provider/seedream-output-policy';
import { liveMediaProxyUrl, validateProviderMediaUrl, validateSourceImageUrl, LiveMediaError, liveMediaErrorResponse } from '@/lib/live-demo/media';
import { keyframeRequestSchema, selectionFields } from '@/lib/selection/request-schemas';
export const maxDuration = 180;

export async function POST(request: NextRequest) {
  const startedAt = Date.now(); const requestId = crypto.randomUUID(); let config = getPlatformConfig(); let configured = config.mode === 'byteplus';
  try {
    const raw = await readBoundedJson(request); const parsed = keyframeRequestSchema.safeParse(raw);
    if (!parsed.success) return publicErrorResponse(requestId, startedAt, 'invalid_selection', 'The selected product, script, or keyframes are invalid.', 400, config.mode);
    const { product, script, regenerateIndex, demoMode, liveDemo, projectId, sourceArtifactId } = parsed.data;
    const selection = resolveSelection(selectionFields(product));
    config = getPlatformConfig({ demoMode, liveDemo }); configured = config.mode === 'byteplus';
    if (liveDemo && !config.liveDemo) return publicErrorResponse(requestId, startedAt, 'live_demo_unavailable', 'Live demo mode is not enabled for this preview.', 503, config.mode);
    const gate = config.liveDemo ? undefined : selectionGate(selection, config.mode, 'keyframes');
    if (gate) return publicErrorResponse(requestId, startedAt, gate.code, gate.message, gate.status, config.mode);
    if (regenerateIndex !== undefined && regenerateIndex >= KEYFRAME_LABELS.length) return publicErrorResponse(requestId, startedAt, 'invalid_selection', 'The selected keyframe is invalid.', 400, config.mode);
    if (configured && (!isConfiguredBytePlus(config) || !process.env.ARK_API_KEY)) return publicErrorResponse(requestId, startedAt, 'provider_capability_unverified', config.configurationError || 'Configured keyframe generation is unavailable.', 503, config.mode);
    if (config.liveDemo) {
      if (product.imageUrl && !product.imageUrl.startsWith('data:image/')) validateSourceImageUrl(product.imageUrl);
      const result = regenerateIndex !== undefined
        ? await regenerateKeyframe(product as ProductDraft, script as VideoScript, regenerateIndex, { failClosed: true, liveDemo: true })
        : await generateKeyframes(product as ProductDraft, script as VideoScript, { failClosed: true, liveDemo: true });
      const responseKeyframes = await Promise.all(result.keyframes.map(async (keyframe) => {
        const mediaUrl = await validateProviderMediaUrl(keyframe.imageUrl, 'image');
        const proxyUrl = liveMediaProxyUrl(request.url, mediaUrl.toString(), 'image');
        return { ...keyframe, imageUrl: proxyUrl, proxyUrl };
      }));
      const elapsedMs = Date.now() - startedAt;
      return NextResponse.json({ success: true, keyframes: responseKeyframes, keyframe: regenerateIndex !== undefined ? responseKeyframes[0] : undefined, regenerateIndex: regenerateIndex !== undefined ? regenerateIndex : undefined, source: 'byteplus', platformMode: 'byteplus', status: result.status, requestId, elapsedMs, liveDemo: true, disclosure: 'Live demo output uses provider URLs and is not a durable cross-user archive.', metadata: { source: 'byteplus', platformMode: 'byteplus', status: result.status, requestId, elapsedMs, liveDemo: true, disclosure: 'Live demo output uses provider URLs and is not a durable cross-user archive.' } });
    }
    const outputPolicy = configured ? await loadSeedreamOutputPolicy() : undefined;
    if (configured && !outputPolicy?.policy) return publicErrorResponse(requestId, startedAt, 'provider_capability_unverified', 'Configured keyframe output policy is unavailable until reviewed media evidence is present.', 503, config.mode);
    if (configured && sourceArtifactId && !projectId) return publicErrorResponse(requestId, startedAt, 'artifact_ownership_required', 'Configured keyframe generation requires a project ownership scope.', 400, config.mode);
    if (configured && product.imageUrl && !sourceArtifactId) return publicErrorResponse(requestId, startedAt, 'artifact_ownership_required', 'Configured keyframe generation requires an owned source artifact.', 400, config.mode);
    const adapter = getPlatformAdapter(config);
    let generationProduct = product as ProductDraft;
    if (configured && sourceArtifactId) {
      const source = await adapter.getArtifact(sourceArtifactId, requestId, { projectId });
      if (!source?.downloadUrl || !isArtifactUrlAllowed(source.downloadUrl, config)) return publicErrorResponse(requestId, startedAt, 'artifact_unavailable', 'Configured source artifact delivery is unavailable.', 503, config.mode);
      generationProduct = { ...product, imageUrl: source.downloadUrl };
    }
    const result = regenerateIndex !== undefined
      ? await regenerateKeyframe(generationProduct, script as VideoScript, regenerateIndex, { demoMode: demoMode || config.mode !== 'byteplus', failClosed: configured })
      : await generateKeyframes(generationProduct, script as VideoScript, { demoMode: demoMode || config.mode !== 'byteplus', failClosed: configured });
    let responseKeyframes = result.keyframes;
    if (configured && responseKeyframes.length > 0) {
      const providerHosts = outputPolicy?.policy?.hostAllowlist || [];
      responseKeyframes = await Promise.all(responseKeyframes.map(async (keyframe) => {
        const media = await fetchTrustedImage(keyframe.imageUrl, { hostAllowlist: providerHosts });
        if (!outputPolicy?.policy?.contentTypes.includes(media.contentType as 'image/jpeg' | 'image/png' | 'image/webp')) throw new MediaArtifactError('unsupported_type', 'Image media type is not approved by the reviewed output policy.');
        const published = await uploadArtifactBytes(adapter, { projectId, kind: 'keyframe', contentType: media.contentType, filename: `${keyframe.id}.image` }, media, requestId);
        if (!published.delivery?.downloadUrl) throw new Error('Signed keyframe delivery is unavailable');
        return { ...keyframe, artifactId: published.artifact.artifactId, imageUrl: published.delivery.downloadUrl };
      }));
    }
    const elapsedMs = Date.now() - startedAt; const metadata = { source: result.source, platformMode: config.mode, status: result.status, ...(result.source === 'fallback' ? { fulfillment: 'preview-only' as const, resolved: 'generic-preview-v1', degradationCode: 'demo_asset_not_selection_aligned' } : {}), error: result.error, requestId: result.requestId || requestId, elapsedMs };
    return NextResponse.json({ success: result.source === 'byteplus', keyframes: responseKeyframes, keyframe: regenerateIndex !== undefined ? responseKeyframes[0] : undefined, regenerateIndex: regenerateIndex !== undefined ? regenerateIndex : undefined, source: result.source, platformMode: config.mode, status: result.status, error: result.error, requestId, elapsedMs, usedFallback: result.fallbackCount > 0, fallbackCount: result.fallbackCount, successCount: result.successCount, errorDetails: result.errorDetails, metadata });
  } catch (error) {
    if (error instanceof LiveMediaError) {
      const mapped = liveMediaErrorResponse(error);
      return publicErrorResponse(requestId, startedAt, mapped.code, mapped.message, mapped.status, config.mode);
    }
    if (error instanceof MediaArtifactError) {
      const mapped = mediaArtifactPublicError(error);
      return publicErrorResponse(requestId, startedAt, mapped.code, mapped.message, mapped.status, config.mode);
    }
    if (isBoundedBodyError(error)) return publicErrorResponse(requestId, startedAt, 'invalid_body', error.message, 400, config.mode);
    return publicErrorResponse(requestId, startedAt, configured ? 'generation_failed' : 'fallback_unavailable', configured ? 'Configured keyframe generation failed.' : 'Failed to generate keyframes.', configured ? 503 : 500, config.mode);
  }
}
