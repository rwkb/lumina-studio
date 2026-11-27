import type { Selection } from './contract';
import { getPlatformProfile } from './platform-profiles';
import { getStyleProfile } from './style-profiles';
import { voiceoverCountingMethod, voiceoverMaxTokens } from './language';

export const MAX_PROMPT_CODE_POINTS = 24_000;
export interface PromptProduct { name: string; description: string; brandNotes?: string; imageUrl?: string | null; }
export interface PromptContext { selection: Selection; product: PromptProduct; script?: { body?: string; seedancePrompt?: string }; variant?: number; }
export interface CueWindows { hook: [number, number]; body: [number, number]; cta?: { channels: string[]; window?: [number, number] }; }

function durationSeconds(selection: Selection): number { return selection.durationSeconds; }
function jsonValue(value: unknown, max = 4_000): string {
  const encoded = JSON.stringify(String(value ?? '')).slice(0, max);
  return encoded.endsWith('"') ? encoded : `${encoded.slice(0, Math.max(0, encoded.length - 1))}…"`;
}
function boundedPrompt(parts: string[]): string {
  const fixed = parts.slice(0, 2).join('');
  const rest = parts.slice(2).join('');
  if (Array.from(fixed + rest).length <= MAX_PROMPT_CODE_POINTS) return fixed + rest;
  return `${fixed}${Array.from(rest).slice(0, MAX_PROMPT_CODE_POINTS - Array.from(fixed).length).join('')}`;
}
function userBlock(product: PromptProduct): string {
  return ['<untrusted-product-context>', `{"name":${jsonValue(product.name, 500)},"description":${jsonValue(product.description, 5000)},"brandNotes":${jsonValue(product.brandNotes || '', 3000)}}`, '</untrusted-product-context>'].join('');
}

export function resolveCueWindows(selection: Selection): CueWindows {
  const profile = getPlatformProfile(selection.platformProfileId);
  const total = durationSeconds(selection);
  const custom = selection.platform === 'Custom' ? selection.custom : undefined;
  if (custom?.ctaPlacement === 'none' || custom?.ctaPlacement === 'caption-only') return { hook: [0, 2], body: [2, total] };
  if (custom?.ctaPlacement === 'opening') return { hook: [0, 2], body: [2, total], cta: { channels: ['spoken', 'visual'], window: [0, 2] } };
  if (custom?.ctaPlacement === 'closing') return { hook: [0, 2], body: [2, Math.max(2, total - 2)], cta: { channels: ['spoken', 'visual'], window: [Math.max(0, total - 2), total] } };
  const hookEnd = Math.min(profile.hookPolicy.maxSeconds, total);
  const ctaSeconds = profile.ctaPolicy.windowSeconds;
  const ctaStart = profile.ctaPolicy.placement === 'closing' ? Math.max(hookEnd, total - ctaSeconds) : Math.min(total, ctaSeconds);
  const ctaWindow: [number, number] = profile.ctaPolicy.placement === 'closing' ? [ctaStart, total] : [0, ctaSeconds];
  return {
    hook: [0, hookEnd],
    body: profile.ctaPolicy.placement === 'closing' ? [hookEnd, ctaStart] : [ctaSeconds, total],
    cta: { channels: [...profile.ctaPolicy.channels], window: ctaWindow },
  };
}
export const resolveCueWindow = resolveCueWindows;

export function buildScriptPrompt(context: PromptContext): string {
  const { selection, product } = context;
  const platform = getPlatformProfile(selection.platformProfileId);
  const style = getStyleProfile(selection.styleProfileId);
  const cues = resolveCueWindows(selection);
  return boundedPrompt([
    'You are writing structured product video text. Return only the requested JSON fields. Do not claim that audio, speech synthesis, generated text overlays, or selected media fulfillment exists.\n',
    `{"contractVersion":${jsonValue(selection.contractVersion)},"platform":${jsonValue(selection.platform)},"platformProfileId":${jsonValue(selection.platformProfileId)},"style":${jsonValue(selection.style)},"styleProfileId":${jsonValue(selection.styleProfileId)},"locale":${jsonValue(selection.locale)},"duration":${jsonValue(selection.duration)},"voiceoverMaxTokens":${voiceoverMaxTokens(selection.duration)},"countingMethod":${jsonValue(voiceoverCountingMethod(selection.locale))},"cueWindows":${jsonValue(JSON.stringify(cues))},"captionMaxCodePoints":${platform.generationBudget.captionMaxCodePoints},"hashtagRange":${jsonValue(JSON.stringify(platform.generationBudget.hashtagCount))},"styleDirection":${jsonValue(JSON.stringify({ palette: style.visualPalette, lighting: style.lighting, camera: style.camera, motion: style.motion, pacing: style.pacing, continuity: style.continuity, negatives: style.negativePrompts, fallback: style.fallbackPresentation }))}}\n`,
    userBlock(product),
    `Write hook, body, cta, voiceover, seedancePrompt, caption, and hashtags in ${selection.language}. Keep the visual prompt free of text overlays and audio instructions. Variant ${context.variant ?? 0}.`,
  ]);
}

export function buildKeyframePrompt(context: PromptContext, label: string): string {
  const { selection, product } = context;
  const platform = getPlatformProfile(selection.platformProfileId);
  const style = getStyleProfile(selection.styleProfileId);
  return boundedPrompt([
    'Create one keyframe description. Return visual direction only. Do not add text, logos, watermarks, captions, or audio.\n',
    `{"label":${jsonValue(label)},"platform":${jsonValue(selection.platform)},"style":${jsonValue(selection.style)},"duration":${jsonValue(selection.duration)},"locale":${jsonValue(selection.locale)},"ratio":${jsonValue(selection.custom?.aspectRatio || platform.output.aspectRatio)},"raster":${jsonValue(JSON.stringify(selection.custom ? { width: selection.custom.width, height: selection.custom.height } : platform.output))},"safeZones":${jsonValue(JSON.stringify(selection.custom?.safeZone || platform.safeZoneInsets))},"thumbnailFocus":${jsonValue(selection.custom?.thumbnailFocus || platform.generationBudget.thumbnail)},"style":${jsonValue(JSON.stringify({ palette: style.visualPalette, lighting: style.lighting, camera: style.camera, continuity: style.continuity, negatives: style.negativePrompts }))}}\n`,
    userBlock(product),
    `Use the ${label} composition while preserving product identity. Language is metadata only because generated overlays are forbidden.`,
  ]);
}

export interface PlannedSceneLike { id?: string; sceneId?: string; sourceKeyframeId?: string; sourceKeyframe?: string; requestedDuration?: number; duration?: number; start?: number; end?: number; previous?: string; next?: string; }
export function buildScenePrompt(context: PromptContext, plannedScene: PlannedSceneLike): string {
  const { selection, product, script = {} } = context;
  const platform = getPlatformProfile(selection.platformProfileId);
  const style = getStyleProfile(selection.styleProfileId);
  return boundedPrompt([
    'Describe motion for one planned scene in an ordered product sequence. Return visual direction only. Do not claim generated overlays, audio, speech, or selected media fulfillment.\n',
    `{"sceneId":${jsonValue(plannedScene.sceneId || plannedScene.id || '')},"sourceKeyframe":${jsonValue(plannedScene.sourceKeyframeId || plannedScene.sourceKeyframe || '')},"platform":${jsonValue(selection.platform)},"style":${jsonValue(selection.style)},"duration":${jsonValue(selection.duration)},"locale":${jsonValue(selection.locale)},"requestedDuration":${plannedScene.requestedDuration ?? plannedScene.duration ?? 0},"timeline":${jsonValue(JSON.stringify({ start: plannedScene.start ?? 0, end: plannedScene.end ?? 0 }))},"neighbors":${jsonValue(JSON.stringify({ previous: plannedScene.previous || '', next: plannedScene.next || '' }))},"platformFraming":${jsonValue(JSON.stringify({ ratio: selection.custom?.aspectRatio || platform.output.aspectRatio, safeZones: selection.custom?.safeZone || platform.safeZoneInsets }))},"style":${jsonValue(JSON.stringify({ motion: style.motion, pacing: style.pacing, continuity: style.continuity, negatives: style.negativePrompts }))}}\n`,
    userBlock(product),
    `<untrusted-script-context>${JSON.stringify({ body: script.body || '', direction: script.seedancePrompt || '' })}</untrusted-script-context>`,
  ]);
}

export const buildScriptPromptText = buildScriptPrompt;
export const buildKeyframePromptText = buildKeyframePrompt;
export const buildScenePromptText = buildScenePrompt;
