/** Compatibility facade for local preview generation and asynchronous BytePlus jobs. */
import { NextRequest, NextResponse } from 'next/server';
import { FALLBACK_VIDEO_URL } from '@/lib/wizard/fallback-data';
import { getPlatformAdapter } from '@/lib/platform';
import { isAdapterError } from '@/lib/platform/adapters';
import { getPlatformConfig, isConfiguredBytePlus } from '@/lib/platform/config';
import { publicErrorResponse, readBoundedJson } from '@/lib/platform/http';
import { stageUrl } from '@/lib/platform/adapters';
import { resolveSelection } from '@/lib/selection/contract';
import { selectionGate } from '@/lib/selection/gates';
import { buildDemoResult } from '@/lib/selection/demo';
import { hasConflictingVideoOverride, selectionFields, videoRequestSchema } from '@/lib/selection/request-schemas';
import type { Keyframe, ProductDraft, VideoScript } from '@/lib/wizard/types';
export const maxDuration = 180;

function idempotencyKey(keyframes: Keyframe[], product: ProductDraft, script: VideoScript, sourceArtifactId?: string): string {
  return `${product.platform}:${product.style}:${product.duration}:${product.language}:${sourceArtifactId || ''}:${keyframes.map((keyframe) => keyframe.id).join(',')}:${script.voiceover}`;
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now(); const requestId = crypto.randomUUID(); let responseMode: 'demo' | 'local' | 'byteplus' = 'local';
  try {
    const raw = await readBoundedJson(request);
    if (hasConflictingVideoOverride(raw)) return publicErrorResponse(requestId, startedAt, 'selection_conflict', 'Duration and resolution are resolved from the selected contract.', 400, 'local');
    const parsed = videoRequestSchema.safeParse(raw);
    if (!parsed.success) return publicErrorResponse(requestId, startedAt, 'invalid_selection', 'The selected product, script, or keyframes are invalid.', 400, 'local');
    const { keyframes, product, script, demoMode, projectId, sourceArtifactId } = parsed.data;
    const selection = resolveSelection(selectionFields(product));
    const config = getPlatformConfig({ demoMode }); responseMode = config.mode;
    const gate = selectionGate(selection, config.mode, 'video');
    if (gate) return publicErrorResponse(requestId, startedAt, gate.code, gate.message, gate.status, config.mode);
    if (config.mode === 'byteplus') {
      if (!isConfiguredBytePlus(config)) return publicErrorResponse(requestId, startedAt, 'provider_capability_unverified', config.configurationError || 'Configured video generation is unavailable.', 503, config.mode);
      if (!process.env.ARK_API_KEY) return publicErrorResponse(requestId, startedAt, 'provider_capability_unverified', 'Configured video generation is unavailable.', 503, config.mode);
      const adapter = getPlatformAdapter(config);
      if (!adapter.dispatchJob) return publicErrorResponse(requestId, startedAt, 'provider_capability_unverified', 'Configured asynchronous video dispatch is unavailable.', 503, config.mode);
      if (product.imageUrl && !sourceArtifactId) return publicErrorResponse(requestId, startedAt, 'artifact_ownership_required', 'Configured video generation requires an owned source artifact.', 400, config.mode);
      if (keyframes.some((keyframe) => !keyframe.artifactId)) return publicErrorResponse(requestId, startedAt, 'artifact_ownership_required', 'Configured video generation requires owned keyframe artifacts.', 400, config.mode);
      const job = await adapter.createOrResumeJob({ projectId, type: 'video', requestId, idempotencyKey: idempotencyKey(keyframes as Keyframe[], product as ProductDraft, script as VideoScript, sourceArtifactId), metadata: { keyframeCount: keyframes.length, contractVersion: 'selection-v1' } });
      if (job.status === 'queued' && job.job.result === undefined) await adapter.dispatchJob({ jobId: job.jobId, payload: { keyframes: keyframes.map((keyframe) => ({ ...keyframe, imageUrl: '' })), product: { ...product, imageUrl: null }, script, sourceArtifactId } });
      return NextResponse.json({ ...job, success: false, source: 'byteplus', platformMode: config.mode, status: job.status, error: job.error || job.job.error?.message, statusUrl: stageUrl(request.url, job.jobId), videos: job.job.result?.videos || [], requestId, elapsedMs: Date.now() - startedAt, metadata: { source: 'byteplus', platformMode: config.mode, asynchronous: true, contractVersion: 'selection-v1' } }, { status: 202 });
    }
    // Demo and local preview remain explicit and make no provider, worker, or artifact request.
    const demo = buildDemoResult(selection, product as ProductDraft, { platformMode: config.mode === 'demo' ? 'demo' : 'local' });
    return NextResponse.json({ success: false, videos: demo.videos, source: demo.source, platformMode: config.mode, status: demo.status, error: 'Preview-only generic media; selected output fulfillment is unavailable.', requestId, elapsedMs: Date.now() - startedAt, assembly: { videoUrl: FALLBACK_VIDEO_URL, source: demo.source, status: demo.status, tts: demo.metadata.tts }, metadata: { ...demo.metadata, requestId, elapsedMs: Date.now() - startedAt } });
  } catch (error) {
    if (isAdapterError(error)) return publicErrorResponse(requestId, startedAt, 'generation_failed', error.publicMessage, error.statusCode, responseMode);
    return publicErrorResponse(requestId, startedAt, responseMode === 'byteplus' ? 'generation_failed' : 'fallback_unavailable', responseMode === 'byteplus' ? 'Configured video generation failed.' : 'Failed to generate video.', responseMode === 'byteplus' ? 503 : 500, responseMode);
  }
}
