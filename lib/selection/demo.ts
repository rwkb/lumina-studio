import type { GeneratedVideo, Keyframe, ProductDraft, VideoScript } from '@/lib/wizard/types';
import type { Selection } from './contract';
import { FALLBACK_KEYFRAMES, FALLBACK_VIDEO_URL } from '@/lib/wizard/fallback-data';
import { getDemoCopy } from './demo-copy';
import { resolveCueWindows } from './prompts';
import { validateSelectionLanguage, voiceoverCountingMethod, voiceoverMaxTokens, cleanLanguageText } from './language';

export const GENERIC_PREVIEW_PROFILE = 'generic-preview-v1' as const;
export const DEMO_DEGRADATION_CODE = 'demo_asset_not_selection_aligned' as const;
export const PREVIEW_DURATION_SECONDS = 5.568;
export const MEDIA_DEGRADATION_CODES = ['duration-media', 'platform-media', 'style-media', 'language-audio'] as const;
export const PREVIEW_MEDIA = Object.freeze({
  profile: GENERIC_PREVIEW_PROFILE,
  path: FALLBACK_VIDEO_URL,
  actualDurationSeconds: PREVIEW_DURATION_SECONDS,
  fulfillment: 'preview-only' as const,
  unsupportedDimensions: MEDIA_DEGRADATION_CODES,
  reason: DEMO_DEGRADATION_CODE,
});

export interface DemoMetadata {
  source: 'fallback';
  platformMode: 'demo' | 'local';
  fulfillment: 'preview-only';
  resolved: typeof GENERIC_PREVIEW_PROFILE;
  selected: { platform: Selection['platform']; style: Selection['style']; language: Selection['language']; duration: Selection['duration']; locale: Selection['locale'] };
  actualDurationSeconds: number;
  resolvedProfile: typeof GENERIC_PREVIEW_PROFILE;
  unsupported: readonly (typeof MEDIA_DEGRADATION_CODES[number])[];
  unsupportedDimensions: readonly (typeof MEDIA_DEGRADATION_CODES[number])[];
  degradationCode: typeof DEMO_DEGRADATION_CODE;
  degradationReason: typeof DEMO_DEGRADATION_CODE;
  reason: typeof DEMO_DEGRADATION_CODE;
  textFulfillment: 'fulfilled' | 'partial' | 'unavailable';
  textUnsupported: readonly string[];
  tts: { status: 'unavailable'; error: string };
  voiceover: { maxTokens: 35 | 75 | 150; countingMethod: ReturnType<typeof voiceoverCountingMethod>; cueWindows: ReturnType<typeof resolveCueWindows> };
  demoInputId: string;
}

export interface DemoResult {
  script: VideoScript;
  keyframes: Keyframe[];
  videos: GeneratedVideo[];
  metadata: DemoMetadata;
  source: 'fallback';
  platformMode: 'demo' | 'local';
  status: 'fallback';
  fulfillment: 'preview-only';
}

// A stable, non-sensitive digest for browser-safe deterministic demo identity.
function stableDigest(value: string): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (const char of value) {
    const code = char.codePointAt(0) || 0;
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ ((code << 5) | (code >>> 11)), 0x85ebca6b) >>> 0;
  }
  return `${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`;
}

function normalizedInput(selection: Selection, product: Pick<ProductDraft, 'name' | 'description' | 'brandNotes'>): string {
  return JSON.stringify({ selection, product: { name: cleanLanguageText(product.name), description: cleanLanguageText(product.description), brandNotes: cleanLanguageText(product.brandNotes || '') } });
}

function fitEnglishVoiceover(text: string, max: number): string {
  const words = text.split(/\s+/u).filter(Boolean);
  return words.length <= max ? text : `${words.slice(0, max).join(' ').replace(/[.!?]$/u, '')}.`;
}

export function buildDemoScript(selection: Selection, product: Pick<ProductDraft, 'name' | 'description' | 'brandNotes'>, variant = 0): VideoScript {
  const copy = getDemoCopy(selection.locale, selection.style, selection.duration);
  const voiceover = selection.locale === 'en' ? fitEnglishVoiceover(copy.voiceover, voiceoverMaxTokens(selection.duration)) : copy.voiceover;
  const productName = cleanLanguageText(product.name) || (selection.locale === 'en' ? 'your product' : '這項產品');
  const script: VideoScript = {
    hook: copy.hook,
    body: copy.body,
    cta: copy.cta,
    voiceover,
    seedancePrompt: `Visual direction only: ${selection.style} product framing with no generated text overlays or audio. Variant ${variant}.`,
    caption: copy.caption,
    hashtags: copy.hashtags,
    source: 'fallback',
    status: 'fallback',
    error: undefined,
    selected: { platform: selection.platform, style: selection.style, duration: selection.duration, language: selection.language },
    fulfillment: 'preview-only',
    tts: { status: 'unavailable', error: 'Demo output is text-only; no speech audio is generated.' },
  } as VideoScript;
  const validation = validateSelectionLanguage(selection, {
    hook: script.hook,
    body: script.body,
    cta: script.cta,
    voiceover: script.voiceover,
    caption: script.caption,
    hashtags: script.hashtags,
    seedancePrompt: script.seedancePrompt,
  });
  if (!validation.valid) {
    const first = validation.issues[0];
    throw new Error(first?.code || 'demo-text-unsupported');
  }
  // Keep the product name in the deterministic input without interpolating it into authored copy.
  void productName;
  return script;
}

export function buildDemoKeyframes(selection: Selection, product: Pick<ProductDraft, 'name' | 'description' | 'brandNotes'>): Keyframe[] {
  const digest = stableDigest(normalizedInput(selection, product));
  return FALLBACK_KEYFRAMES.map((frame, index) => ({
    ...frame,
    id: `demo-kf-${digest}-${index}`,
    source: 'fallback',
    status: 'fallback',
    fulfillment: 'preview-only',
    resolved: GENERIC_PREVIEW_PROFILE,
  } as Keyframe));
}

export function buildDemoResult(selection: Selection, product: ProductDraft, options?: { platformMode?: 'demo' | 'local'; variant?: number }): DemoResult {
  const platformMode = options?.platformMode || 'demo';
  const inputId = stableDigest(normalizedInput(selection, product));
  const script = buildDemoScript(selection, product, options?.variant || 0);
  const keyframes = buildDemoKeyframes(selection, product);
  const videoId = `demo-video-${inputId}`;
  const metadata: DemoMetadata = {
    source: 'fallback',
    platformMode,
    fulfillment: 'preview-only',
    resolved: GENERIC_PREVIEW_PROFILE,
    selected: { platform: selection.platform, style: selection.style, language: selection.language, duration: selection.duration, locale: selection.locale },
    actualDurationSeconds: PREVIEW_DURATION_SECONDS,
    resolvedProfile: GENERIC_PREVIEW_PROFILE,
    unsupported: PREVIEW_MEDIA.unsupportedDimensions,
    unsupportedDimensions: PREVIEW_MEDIA.unsupportedDimensions,
    degradationCode: DEMO_DEGRADATION_CODE,
    degradationReason: DEMO_DEGRADATION_CODE,
    reason: DEMO_DEGRADATION_CODE,
    textFulfillment: 'fulfilled',
    textUnsupported: [],
    tts: { status: 'unavailable', error: 'No speech audio is generated in demo/local preview mode.' },
    voiceover: { maxTokens: voiceoverMaxTokens(selection.duration), countingMethod: voiceoverCountingMethod(selection.locale), cueWindows: resolveCueWindows(selection) },
    demoInputId: inputId,
  };
  const video: GeneratedVideo = {
    id: videoId,
    title: `${product.name || 'Product'} | Generic preview`,
    platform: selection.platform,
    posterUrl: keyframes[0].imageUrl,
    videoUrl: FALLBACK_VIDEO_URL,
    caption: script.caption,
    hashtags: script.hashtags,
    createdAt: '1970-01-01T00:00:00.000Z',
    source: 'fallback',
    status: 'fallback',
    platformMode,
    fulfillment: 'preview-only',
    resolved: GENERIC_PREVIEW_PROFILE,
    resolvedProfile: GENERIC_PREVIEW_PROFILE,
    actualDurationSeconds: PREVIEW_DURATION_SECONDS,
    unsupported: PREVIEW_MEDIA.unsupportedDimensions,
    unsupportedDimensions: PREVIEW_MEDIA.unsupportedDimensions,
    degradationCode: DEMO_DEGRADATION_CODE,
    degradationReason: DEMO_DEGRADATION_CODE,
    textFulfillment: 'fulfilled',
    textUnsupported: [],
    tts: metadata.tts,
  } as GeneratedVideo;
  return { script, keyframes, videos: [video], metadata, source: 'fallback', platformMode, status: 'fallback', fulfillment: 'preview-only' };
}

export function stableDemoId(input: unknown): string { return stableDigest(JSON.stringify(input)); }
