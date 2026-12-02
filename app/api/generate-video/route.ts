/** Capability-gated dispatch for configured jobs and explicit preview output for demo/local modes. */
import { NextRequest, NextResponse } from 'next/server';
import { FALLBACK_VIDEO_URL } from '@/lib/wizard/fallback-data';
import { createLiveSeedanceTask } from '@/lib/api/byteplus-client';
import { resolveLiveProviderMediaUrl, LiveMediaError, liveMediaErrorResponse, copyLivePreviewAuthQuery, liveMediaProxyUrl } from '@/lib/live-demo/media';
import { getPlatformAdapter } from '@/lib/platform';
import { isAdapterError } from '@/lib/platform/adapters';
import { getPlatformConfig, isConfiguredBytePlus } from '@/lib/platform/config';
import { publicErrorResponse, readBoundedJson, isBoundedBodyError } from '@/lib/platform/http';
import { stageUrl } from '@/lib/platform/adapters';
import { loadExecutionCapabilities } from '@/lib/platform/execution-capabilities';
import { loadSeedanceCapabilities, capabilityEvidenceApproved } from '@/lib/provider/seedance-capabilities';
import { resolveSelection } from '@/lib/selection/contract';
import { isDecisionApproved } from '@/lib/selection/decision-gates';
import { selectionGate } from '@/lib/selection/gates';
import { buildDemoResult } from '@/lib/selection/demo';
import { getPlatformProfileByLabel } from '@/lib/selection/platform-profiles';
import { hasConflictingVideoOverride, selectionFields, videoRequestSchema } from '@/lib/selection/request-schemas';
import { admitExecution } from '@/lib/video/execution-admission';
import { planScenes } from '@/lib/video/scene-planner';
import type { Keyframe, ProductDraft, VideoScript } from '@/lib/wizard/types';
export const maxDuration = 180;

function idempotencyKey(keyframes: Keyframe[], product: ProductDraft, script: VideoScript, planHash: string, sourceArtifactId?: string): string {
  return `${product.platform}:${product.style}:${product.duration}:${product.language}:${sourceArtifactId || ''}:${keyframes.map((keyframe) => keyframe.id).join(',')}:${script.voiceover}:${planHash}`;
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now(); const requestId = crypto.randomUUID(); let responseMode: 'demo' | 'local' | 'byteplus' = getPlatformConfig().mode;
  try {
    const raw = await readBoundedJson(request);
    if (hasConflictingVideoOverride(raw)) return publicErrorResponse(requestId, startedAt, 'selection_conflict', 'Duration and resolution are resolved from the selected contract.', 400, responseMode);
    const parsed = videoRequestSchema.safeParse(raw);
    if (!parsed.success) return publicErrorResponse(requestId, startedAt, 'invalid_selection', 'The selected product, script, or keyframes are invalid.', 400, responseMode);
    const { keyframes, product, script, demoMode, liveDemo, projectId, sourceArtifactId } = parsed.data;
    const selection = resolveSelection(selectionFields(product));
    const config = getPlatformConfig({ demoMode, liveDemo }); responseMode = config.mode;
    const gate = config.liveDemo ? undefined : selectionGate(selection, config.mode, 'video');
    if (gate) return publicErrorResponse(requestId, startedAt, gate.code, gate.message, gate.status, config.mode);
    if (liveDemo && !config.liveDemo) return publicErrorResponse(requestId, startedAt, 'live_demo_unavailable', 'Live demo mode is not enabled for this preview.', 503, config.mode);
    if (config.liveDemo) {
      const firstKeyframe = keyframes[0];
      const imageUrl = await resolveLiveProviderMediaUrl(firstKeyframe.imageUrl, request.url, 'image');
      const posterUrl = liveMediaProxyUrl(request.url, imageUrl.toString(), 'image');
      const profile = getPlatformProfileByLabel(selection.platform);
      const selectedDurationSeconds = selection.durationSeconds;
      const providerDurationSeconds = config.liveSeedanceDurationMap?.[String(selectedDurationSeconds) as '15' | '30' | '60'];
      if (!providerDurationSeconds) return publicErrorResponse(requestId, startedAt, 'live_duration_unavailable', 'Live video generation is unavailable for this duration until a verified provider duration mapping is configured.', 503, config.mode);
      const task = await createLiveSeedanceTask({ prompt: script.seedancePrompt, imageUrl: imageUrl.toString(), duration: providerDurationSeconds, resolution: profile.output.aspectRatio === '9:16' ? '720p' : '720p' });
      const statusUrl = new URL(`/api/jobs/${encodeURIComponent(task.taskId)}`, request.url);
      copyLivePreviewAuthQuery(request.url, statusUrl);
      statusUrl.searchParams.set('liveDemo', 'true');
      statusUrl.searchParams.set('posterUrl', posterUrl);
      statusUrl.searchParams.set('selectedDurationSeconds', String(selectedDurationSeconds));
      statusUrl.searchParams.set('providerDurationSeconds', String(providerDurationSeconds));
      return NextResponse.json({ success: false, jobId: task.taskId, taskId: task.taskId, status: 'queued', source: 'byteplus', platformMode: 'byteplus', statusUrl: statusUrl.toString(), posterUrl, proxyPosterUrl: posterUrl, liveDemo: true, selectedDurationSeconds, actualDurationSeconds: providerDurationSeconds, disclosure: 'Live demo output uses provider URLs and is not a durable cross-user archive.', requestId, elapsedMs: Date.now() - startedAt, metadata: { source: 'byteplus', platformMode: 'byteplus', status: 'queued', taskId: task.taskId, liveDemo: true, selected: { durationSeconds: selectedDurationSeconds }, actualDurationSeconds: providerDurationSeconds, posterUrl, proxyPosterUrl: posterUrl, disclosure: 'Live demo output uses provider URLs and is not a durable cross-user archive.' } }, { status: 202 });
    }
    if (config.mode === 'byteplus') {
      if (!isConfiguredBytePlus(config)) return publicErrorResponse(requestId, startedAt, 'provider_capability_unverified', config.configurationError || 'Configured video generation is unavailable.', 503, config.mode);
      const provider = await loadSeedanceCapabilities();
      const execution = await loadExecutionCapabilities();
      if (!provider.manifest || !execution.manifest || !capabilityEvidenceApproved(provider.manifest) || process.env.SEEDREEL_ALLOW_VERIFIED_PROVIDER_DISPATCH !== 'true') return publicErrorResponse(requestId, startedAt, 'provider_capability_unverified', 'Configured video generation is unavailable until reviewed provider and execution evidence is explicitly enabled.', 503, config.mode);
      const profile = getPlatformProfileByLabel(selection.platform);
      const output = provider.manifest.outputs.find((item) => item.aspectRatio === profile.output.aspectRatio && item.width === profile.output.width && item.height === profile.output.height);
      if (!output) return publicErrorResponse(requestId, startedAt, 'selection_unavailable', 'The selected output is unavailable for the verified provider capability.', 422, config.mode);
      const planned = planScenes({ selection, keyframeIds: keyframes.map((keyframe) => keyframe.id), capability: provider.manifest, approvedProductMaxScenes: 12, decision001Approved: isDecisionApproved('DEC-001'), output });
      if (!planned.ok) return publicErrorResponse(requestId, startedAt, planned.code, planned.reason, planned.code === 'provider_capability_unverified' ? 503 : 422, config.mode);
      const admission = admitExecution(planned.plan, provider.manifest, execution.manifest);
      if (!admission.admitted) return publicErrorResponse(requestId, startedAt, admission.code || 'selection_unavailable', admission.reason || 'The selected video is unavailable.', 422, config.mode);
      planned.plan.executionRevision = execution.manifest.revision;
      const adapter = getPlatformAdapter(config);
      if (!adapter.dispatchJob) return publicErrorResponse(requestId, startedAt, 'provider_capability_unverified', 'Configured asynchronous video dispatch is unavailable.', 503, config.mode);
      const boundedSourceArtifactId = sourceArtifactId;
      if (boundedSourceArtifactId && !/^[A-Za-z0-9_-]{1,128}$/.test(boundedSourceArtifactId)) return publicErrorResponse(requestId, startedAt, 'artifact_ownership_required', 'Configured video generation requires an owned source artifact.', 400, config.mode);
      if (!boundedSourceArtifactId && product.imageUrl) return publicErrorResponse(requestId, startedAt, 'artifact_ownership_required', 'Configured video generation requires an owned source artifact.', 400, config.mode);
      if (keyframes.some((keyframe) => !keyframe.artifactId)) return publicErrorResponse(requestId, startedAt, 'artifact_ownership_required', 'Configured video generation requires owned keyframe artifacts.', 400, config.mode);
      if (!projectId) return publicErrorResponse(requestId, startedAt, 'artifact_ownership_required', 'Configured video generation requires a project ownership scope.', 400, config.mode);
      const selectionSnapshot = { contractVersion: selection.contractVersion, platform: selection.platform, style: selection.style, language: selection.language, durationSeconds: selection.durationSeconds, keyframeIds: keyframes.map((keyframe) => keyframe.id), selected: { duration: selection.durationSeconds, platform: selection.platform, style: selection.style, language: selection.language }, resolved: { output: output.providerResolution, aspectRatio: output.aspectRatio } };
      const job = await adapter.createOrResumeJob({ projectId, type: 'video', requestId, idempotencyKey: idempotencyKey(keyframes as Keyframe[], product as ProductDraft, script as VideoScript, planned.plan.planHash, boundedSourceArtifactId), metadata: { keyframeCount: keyframes.length, contractVersion: 'selection-v1', planHash: planned.plan.planHash, capabilityRevision: provider.manifest.revision, executionRevision: execution.manifest.revision }, selection: selectionSnapshot });
      const dispatchKeyframes = keyframes.map((keyframe) => ({ ...keyframe, imageUrl: '' }));
      if (job.status === 'queued' && job.job.result === undefined) await adapter.dispatchJob({ jobId: job.jobId, payload: { keyframes: dispatchKeyframes, product: { ...product, imageUrl: null }, script, projectId, sourceArtifactId: boundedSourceArtifactId, selection: selectionSnapshot, plan: planned.plan, admission } });
      return NextResponse.json({ ...job, success: false, source: 'byteplus', platformMode: config.mode, status: job.status, error: job.error || job.job.error?.message, statusUrl: stageUrl(request.url, job.jobId), videos: job.job.result?.videos || [], requestId, elapsedMs: Date.now() - startedAt, metadata: { source: 'byteplus', platformMode: config.mode, asynchronous: true, contractVersion: 'selection-v1', planHash: planned.plan.planHash } }, { status: 202 });
    }
    const demo = buildDemoResult(selection, product as ProductDraft, { platformMode: config.mode === 'demo' ? 'demo' : 'local' });
    return NextResponse.json({ success: false, videos: demo.videos, source: demo.source, platformMode: config.mode, status: demo.status, error: 'Preview-only generic media; selected output fulfillment is unavailable.', requestId, elapsedMs: Date.now() - startedAt, assembly: { videoUrl: FALLBACK_VIDEO_URL, source: demo.source, status: demo.status, tts: demo.metadata.tts }, metadata: { ...demo.metadata, requestId, elapsedMs: Date.now() - startedAt } });
  } catch (error) {
    if (error instanceof LiveMediaError) {
      const mapped = liveMediaErrorResponse(error);
      return publicErrorResponse(requestId, startedAt, mapped.code, mapped.message, mapped.status, responseMode);
    }
    if (isBoundedBodyError(error)) return publicErrorResponse(requestId, startedAt, 'invalid_body', error.message, 400, responseMode);
    if (isAdapterError(error)) return publicErrorResponse(requestId, startedAt, 'generation_failed', error.publicMessage, error.statusCode, responseMode);
    return publicErrorResponse(requestId, startedAt, responseMode === 'byteplus' ? 'generation_failed' : 'fallback_unavailable', responseMode === 'byteplus' ? 'Configured video generation failed.' : 'Failed to generate video.', responseMode === 'byteplus' ? 503 : 500, responseMode);
  }
}
