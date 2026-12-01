import { FALLBACK_VIDEO_URL } from '@/lib/wizard/fallback-data';
import { isStaleGeneratedUrl } from '@/lib/wizard/media-url';
import { KEYFRAME_LABELS, DURATION_LABELS, LANGUAGE_LABELS, PLATFORM_LABELS, STYLE_LABELS, CUSTOM_OUTPUT_DEFAULTS, customOutputSchema } from './contract';
import type { Platform, StylePreset, VideoDuration, Language } from '@/lib/wizard/types';
import type { ArtifactReference, GeneratedVideo, Keyframe, ProductDraft, StageTelemetry, VideoScript, WizardStep, WizardTelemetry } from '@/lib/wizard/types';

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const KNOWN_ARTIFACTS = new Set(['source-image', 'keyframe', 'video', 'poster', 'manifest']);
const STAGES = ['script', 'keyframes', 'video', 'assembly'] as const;
export interface PersistedWizardState { version?: unknown; currentStep?: unknown; product?: unknown; script?: unknown; keyframes?: unknown; selectedKeyframeIds?: unknown; generatedVideos?: unknown; demoMode?: unknown; projectId?: unknown; jobId?: unknown; sourceArtifactId?: unknown; artifacts?: unknown; telemetry?: unknown; }
export interface NormalizationResult<T> { state: T; issues: string[]; }

function text(value: unknown, max: number): string { return typeof value === 'string' ? value.normalize('NFC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, max) : ''; }
function id(value: unknown): string | undefined { return typeof value === 'string' && ID_PATTERN.test(value) ? value : undefined; }
function hasSignedQuery(value: string): boolean { return /[?&](?:X-Amz-[^=]+|sig|signature|token)=/i.test(value); }
function persistedUrl(value: unknown): string | null { return typeof value === 'string' && value.length > 0 && value.length <= 8192 && !hasSignedQuery(value) ? value : null; }
function persistedProxyUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 8192) return null;
  try { const parsed = new URL(value, 'https://seedreel.invalid'); return parsed.pathname === '/api/live-media' && parsed.searchParams.has('url') ? value : null; } catch { return null; }
}
function validUrl(value: unknown): value is string { return persistedUrl(value) !== null; }
function normalizeProduct(value: unknown, defaults: ProductDraft): ProductDraft {
  const saved = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const platform = PLATFORM_LABELS.includes(saved.platform as Platform) ? saved.platform as Platform : defaults.platform;
  const style = STYLE_LABELS.includes(saved.style as StylePreset) ? saved.style as StylePreset : defaults.style;
  const duration = DURATION_LABELS.includes(saved.duration as VideoDuration) ? saved.duration as VideoDuration : defaults.duration;
  const language = LANGUAGE_LABELS.includes(saved.language as Language) ? saved.language as Language : defaults.language;
  const customParsed = customOutputSchema.safeParse(saved.custom);
  const custom = platform === 'Custom' ? (customParsed.success ? customParsed.data : CUSTOM_OUTPUT_DEFAULTS) : undefined;
  return { imageUrl: persistedUrl(saved.imageUrl), imageSource: saved.imageSource === 'upload' || saved.imageSource === 'url' ? saved.imageSource : null, name: text(saved.name, 80), description: text(saved.description, 600), platform, style, brandNotes: text(saved.brandNotes, 400), duration, language, ...(custom ? { custom } : {}) };
}
function normalizeScript(value: unknown): VideoScript | null {
  if (!value || typeof value !== 'object') return null; const source = value as Record<string, unknown>;
  const fields = ['hook', 'body', 'cta', 'voiceover', 'seedancePrompt', 'caption', 'hashtags'] as const;
  if (!fields.every((field) => typeof source[field] === 'string' && text(source[field], 8000).length > 0)) return null;
  if (fields.reduce((sum, field) => sum + Array.from(text(source[field], 8000)).length, 0) > 32000) return null;
  return { ...Object.fromEntries(fields.map((field) => [field, text(source[field], 8000)])), ...(source.source === 'byteplus' || source.source === 'fallback' ? { source: source.source } : {}), ...(typeof source.status === 'string' ? { status: source.status as VideoScript['status'] } : {}) } as VideoScript;
}
function normalizeKeyframes(value: unknown): Keyframe[] {
  if (!Array.isArray(value)) return []; const frames: Keyframe[] = []; const seen = new Set<string>();
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue; const frame = entry as Record<string, unknown>; const frameId = id(frame.id); const label = frame.label as string; const imageUrl = validUrl(frame.imageUrl) ? frame.imageUrl as string : persistedProxyUrl(frame.proxyUrl);
    if (!frameId || !KEYFRAME_LABELS.includes(label as Keyframe['label']) || !imageUrl || seen.has(frameId)) continue;
    seen.add(frameId); frames.push({ id: frameId, label: label as Keyframe['label'], imageUrl, ...(persistedProxyUrl(frame.proxyUrl) ? { proxyUrl: persistedProxyUrl(frame.proxyUrl) as string } : {}), ...(frame.source === 'byteplus' || frame.source === 'fallback' ? { source: frame.source } : {}), ...(typeof frame.status === 'string' ? { status: frame.status as Keyframe['status'] } : {}) });
  }
  return frames.sort((a, b) => KEYFRAME_LABELS.indexOf(a.label) - KEYFRAME_LABELS.indexOf(b.label));
}
function normalizeArtifacts(value: unknown): ArtifactReference[] { if (!Array.isArray(value)) return []; return value.slice(0, 64).flatMap((entry) => { if (!entry || typeof entry !== 'object') return []; const item = entry as Record<string, unknown>; const artifactId = id(item.artifactId); const kind = item.kind; return artifactId && typeof kind === 'string' && KNOWN_ARTIFACTS.has(kind) && typeof item.url !== 'string' ? [{ artifactId, kind: kind as ArtifactReference['kind'] }] : []; }); }
function normalizeTelemetry(value: unknown): WizardTelemetry { if (!value || typeof value !== 'object') return {}; const result: WizardTelemetry = {}; for (const stage of STAGES) { const entry = (value as Record<string, unknown>)[stage]; if (!entry || typeof entry !== 'object') continue; const item = entry as Record<string, unknown>; if ((item.source !== 'byteplus' && item.source !== 'fallback') || typeof item.status !== 'string') continue; const telemetry: StageTelemetry = { source: item.source, status: item.status as StageTelemetry['status'], ...(typeof item.error === 'string' ? { error: text(item.error, 400) } : {}), ...(id(item.requestId) ? { requestId: item.requestId as string } : {}), ...(typeof item.elapsedMs === 'number' && Number.isFinite(item.elapsedMs) && item.elapsedMs >= 0 && item.elapsedMs <= 600000 ? { elapsedMs: item.elapsedMs } : {}) }; result[stage] = telemetry; } return result; }
function normalizeVideo(value: unknown): GeneratedVideo | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  if (!id(item.id) || typeof item.title !== 'string' || !PLATFORM_LABELS.includes(item.platform as Platform) || typeof item.posterUrl !== 'string' || typeof item.videoUrl !== 'string' || !validUrl(item.createdAt)) return null;
  const source = item.source === 'byteplus' || item.source === 'fallback' ? item.source : 'fallback';
  const posterUrl = persistedUrl(item.posterUrl) || '';
  const videoUrl = item.videoUrl.length <= 8192 && !hasSignedQuery(item.videoUrl) ? item.videoUrl : '';
  const proxyUrl = typeof item.proxyUrl === 'string' && item.proxyUrl.length <= 8192 ? item.proxyUrl : '';
  const proxyPosterUrl = typeof item.proxyPosterUrl === 'string' && item.proxyPosterUrl.length <= 8192 ? item.proxyPosterUrl : '';
  // A configured record without its owned media is not a usable partial result.
  // Live-demo records may retain an application proxy after their provider URL expires.
  if (source === 'byteplus' && ((!videoUrl && !proxyUrl) || (!posterUrl && !proxyPosterUrl))) return null;
  const video: GeneratedVideo = { id: item.id as string, title: text(item.title, 200), platform: item.platform as Platform, posterUrl, videoUrl, caption: text(item.caption, 8000), hashtags: text(item.hashtags, 8000), createdAt: item.createdAt as string, source, ...(proxyUrl ? { proxyUrl } : {}), ...(proxyPosterUrl ? { proxyPosterUrl } : {}), ...(typeof item.status === 'string' ? { status: item.status as GeneratedVideo['status'] } : {}) };
  if (isStaleGeneratedUrl(video.videoUrl || video.proxyUrl || '')) {
    if (source === 'byteplus') return null;
    video.videoUrl = FALLBACK_VIDEO_URL;
    video.status = 'fallback';
    video.error = 'Stored assembly URL is no longer served';
  }
  return video;
}

export function normalizePersistedState<T extends PersistedWizardState>(saved: unknown, current: T): NormalizationResult<T> {
  const issues: string[] = []; const persisted = saved && typeof saved === 'object' ? saved as PersistedWizardState : {};
  const product = normalizeProduct(persisted.product, (current.product || {}) as ProductDraft);
  const keyframes = normalizeKeyframes(persisted.keyframes); const availableIds = new Set(keyframes.map((frame) => frame.id));
  const selectedKeyframeIds = Array.isArray(persisted.selectedKeyframeIds) ? Array.from(new Set(persisted.selectedKeyframeIds.filter((value): value is string => typeof value === 'string' && availableIds.has(value)))).sort((a, b) => keyframes.findIndex((frame) => frame.id === a) - keyframes.findIndex((frame) => frame.id === b)) : [];
  const script = normalizeScript(persisted.script); const generatedVideos = Array.isArray(persisted.generatedVideos) ? persisted.generatedVideos.slice(0, 16).flatMap((item) => { const video = normalizeVideo(item); return video ? [video] : []; }) : [];
  const projectId = id(persisted.projectId); const rawJobId = id(persisted.jobId); const rawSourceArtifactId = id(persisted.sourceArtifactId); const rawArtifacts = normalizeArtifacts(persisted.artifacts); const rawTelemetry = normalizeTelemetry(persisted.telemetry);
  const hasValidProduct = Boolean(product.imageUrl && product.name && product.description); const earliest: WizardStep = !hasValidProduct ? 1 : !script ? 2 : selectedKeyframeIds.length < 2 ? 3 : generatedVideos.length === 0 ? 4 : 5;
  const hasInvalidPersistedVideo = Array.isArray(persisted.generatedVideos) && persisted.generatedVideos.some((item) => {
    if (!item || typeof item !== 'object') return false;
    const video = item as Record<string, unknown>;
    return video.source === 'byteplus' && (((typeof video.videoUrl !== 'string' || !video.videoUrl) && (typeof video.proxyUrl !== 'string' || !video.proxyUrl)) || (typeof video.videoUrl === 'string' && hasSignedQuery(video.videoUrl)) || ((typeof video.posterUrl !== 'string' || !video.posterUrl) && (typeof video.proxyPosterUrl !== 'string' || !video.proxyPosterUrl)) || (typeof video.posterUrl === 'string' && hasSignedQuery(video.posterUrl)));
  });
  const hasInvalidPersistedKeyframe = Array.isArray(persisted.keyframes) && persisted.keyframes.some(item => item && typeof item === 'object' && typeof (item as Record<string, unknown>).imageUrl === 'string' && hasSignedQuery((item as Record<string, unknown>).imageUrl as string) && typeof (item as Record<string, unknown>).proxyUrl !== 'string');
  const invalidScriptChain = !script;
  const invalidKeyframeChain = !invalidScriptChain && (hasInvalidPersistedKeyframe || (keyframes.length > 0 && selectedKeyframeIds.length < 2));
  const unreferencedJob = Boolean(rawJobId && !rawTelemetry.video && generatedVideos.length === 0);
  const invalidVideoChain = hasInvalidPersistedVideo || (Array.isArray(persisted.generatedVideos) && persisted.generatedVideos.length > 0 && generatedVideos.length === 0);
  const invalidSourceChain = Boolean(rawSourceArtifactId && !rawArtifacts.some((artifact) => artifact.artifactId === rawSourceArtifactId && artifact.kind === 'source-image'));
  const clearGeneratedState = invalidScriptChain || invalidKeyframeChain || invalidVideoChain || invalidSourceChain || unreferencedJob;
  if (invalidScriptChain) issues.push('cleared downstream state after invalid script');
  if (unreferencedJob) issues.push('cleared unreferenced job');
  if (invalidVideoChain) issues.push('cleared invalid generated-video dependency graph');
  if (invalidSourceChain) issues.push('cleared unowned source-artifact dependency graph');
  const effectiveKeyframes = (invalidKeyframeChain || invalidVideoChain || invalidSourceChain) ? [] : keyframes;
  const effectiveSelectedKeyframeIds = (invalidKeyframeChain || invalidVideoChain || invalidSourceChain) ? [] : selectedKeyframeIds;
  const effectiveVideos = clearGeneratedState ? [] : generatedVideos;
  const effectiveJobId = clearGeneratedState ? undefined : rawJobId;
  const effectiveSourceArtifactId = invalidSourceChain || !product.imageUrl ? undefined : rawSourceArtifactId;
  const effectiveArtifacts = clearGeneratedState
    ? rawArtifacts.filter((artifact) => artifact.kind === 'source-image' && artifact.artifactId === effectiveSourceArtifactId)
    : rawArtifacts;
  const effectiveTelemetry = clearGeneratedState ? {} : rawTelemetry;
  const state = { ...current, ...persisted, version: 1, currentStep: Math.min(5, Math.max(1, Number(persisted.currentStep) || earliest)) as WizardStep, product, script: invalidScriptChain ? null : script, keyframes: effectiveKeyframes, selectedKeyframeIds: effectiveSelectedKeyframeIds, generatedVideos: effectiveVideos, demoMode: persisted.demoMode === true, liveDemo: false, projectId, jobId: effectiveJobId, sourceArtifactId: effectiveSourceArtifactId, artifacts: effectiveArtifacts, telemetry: effectiveTelemetry } as T;
  const normalizedState = state as T & { currentStep: WizardStep };
  if (normalizedState.currentStep > earliest) normalizedState.currentStep = earliest;
  return { state: normalizedState as T, issues };
}
