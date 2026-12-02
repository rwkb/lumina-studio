/** Script generation through BytePlus Seed LLM with an explicit local fallback. */

import { BytePlusClientError, generateTextWithMetadata } from '@/lib/api/byteplus-client';
import type { ProductDraft, VideoScript } from '../types';
import { resolveSelection } from '@/lib/selection/contract';
import { buildDemoScript } from '@/lib/selection/demo';
import { buildScriptPrompt } from '@/lib/selection/prompts';
import { validateSelectionLanguage } from '@/lib/selection/language';
import { getPlatformConfig, isConfiguredBytePlus, isLocalProviderEnabled } from '@/lib/platform/config';
import { isDecisionUnresolved } from '@/lib/selection/decision-gates';
import { selectionGate } from '@/lib/selection/gates';

export const SYSTEM_PROMPT = `You are an expert video script writer for fashion and beauty brands.
Generate engaging, platform-optimized short-form video scripts that drive conversions.
Return only valid JSON. Write only in the requested language. Do not copy the product description verbatim.
Keep the hook short, the body concise, the voiceover within the requested duration, and the CTA actionable.`;

const SCRIPT_FIELDS = [
  'hook',
  'body',
  'cta',
  'voiceover',
  'seedancePrompt',
  'caption',
  'hashtags',
] as const;

type RawScript = Record<(typeof SCRIPT_FIELDS)[number], string>;

function cleanText(
  text: string,
  section: 'hook' | 'body' | 'cta' | 'voiceover',
  duration?: string,
  language?: string,
): string {
  let cleaned = text.trim().replace(/\s+/g, ' ');

  if (section !== 'voiceover') {
    cleaned = cleaned.replace(/[\u{1F300}-\u{1F9FF}]/gu, '').trim();
  }

  if (section === 'hook' || section === 'cta') {
    const sentences = cleaned.split(/[.!?]+/).filter((sentence) => sentence.trim());
    const maxWords = section === 'hook' ? 15 : 12;
    cleaned = sentences[0] || cleaned;
    const words = cleaned.split(' ');
    if (words.length > maxWords) cleaned = words.slice(0, maxWords).join(' ');
    if (section === 'cta' && cleaned && !/[.!?]$/.test(cleaned)) cleaned += '.';
  } else if (section === 'body') {
    const sentences = cleaned.split(/[.!?]+/).filter((sentence) => sentence.trim());
    const maxSentences = duration === '15s' ? 1 : duration === '30s' ? 2 : 3;
    cleaned = sentences.slice(0, maxSentences).join('. ').trim();
    if (cleaned && !cleaned.endsWith('.')) cleaned += '.';
    const maxWords = duration === '15s' ? 20 : duration === '30s' ? 40 : 60;
    if (cleaned.split(' ').length > maxWords) {
      cleaned = `${cleaned.split(' ').slice(0, maxWords).join(' ').replace(/[.!?]$/, '')}.`;
    }
  } else {
    const maxWords = duration === '15s' ? 35 : duration === '30s' ? 75 : 150;
    if (cleaned.split(' ').length > maxWords) {
      cleaned = `${cleaned.split(' ').slice(0, maxWords).join(' ').replace(/[.!?]$/, '')}.`;
    }
  }

  return cleaned;
}

function parseJsonResponse(response: string): unknown {
  const fenced = response.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)?.[1];
  const candidate = fenced || response.slice(response.indexOf('{'), response.lastIndexOf('}') + 1);
  if (!candidate || !candidate.startsWith('{')) throw new Error('Provider returned invalid JSON');
  return JSON.parse(candidate);
}

function isValidScript(value: unknown): value is RawScript {
  if (!value || typeof value !== 'object') return false;
  return SCRIPT_FIELDS.every((field) => {
    const fieldValue = (value as Record<string, unknown>)[field];
    return typeof fieldValue === 'string' && fieldValue.trim().length > 0;
  });
}

function fallbackScript(
  product: ProductDraft,
  variant: number,
  error?: string,
  metadata?: { requestId?: string; elapsedMs?: number },
): VideoScript {
  const fallback = buildDemoScript(resolveSelection({ platform: product.platform, style: product.style, duration: product.duration, language: product.language, ...(product.custom ? { custom: product.custom } : {}) }), product, variant);
  return {
    ...fallback,
    ...(error ? { error } : {}),
    ...(metadata?.requestId ? { requestId: metadata.requestId } : {}),
    ...(metadata?.elapsedMs !== undefined ? { elapsedMs: metadata.elapsedMs } : {}),
  };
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

function publicError(error: unknown): string {
  if (error instanceof BytePlusClientError && error.code === 'timeout') {
    return 'Script provider timed out';
  }
  if (error instanceof BytePlusClientError && error.code === 'configuration') {
    return 'Script provider credentials are not configured';
  }
  if (error instanceof Error && error.message.includes('invalid JSON')) {
    return 'Provider returned invalid script JSON';
  }
  return 'Script provider unavailable';
}

function buildPrompt(product: ProductDraft, variant: number): string {
  const selection = resolveSelection({ platform: product.platform, style: product.style, duration: product.duration, language: product.language, ...(product.custom ? { custom: product.custom } : {}) });
  return buildScriptPrompt({ selection, product, variant });
}

/** Generate a video script, bypassing the provider when demo mode is active. */
export async function generateScript(
  product: ProductDraft,
  variant = 0,
  options?: { demoMode?: boolean; failClosed?: boolean; liveDemo?: boolean },
): Promise<VideoScript> {
  const failClosed = options?.failClosed === true;
  const platform = getPlatformConfig({ liveDemo: options?.liveDemo });
  const selection = resolveSelection({ platform: product.platform, style: product.style, duration: product.duration, language: product.language, ...(product.custom ? { custom: product.custom } : {}) });
  const gate = options?.liveDemo ? undefined : selectionGate(selection, platform.mode, 'script');
  const configuredProviderAllowed = isConfiguredBytePlus(platform) && Boolean(process.env.ARK_API_KEY) && !gate;
  const directProviderAllowed = configuredProviderAllowed || (isLocalProviderEnabled(platform) && !isDecisionUnresolved('DEC-006'));
  const demoMode = options?.demoMode || process.env.DEMO_MODE === 'true' || !directProviderAllowed;
  if (demoMode) return fallbackScript(product, variant, 'Demo/fallback mode enabled', { elapsedMs: 0 });

  try {
    const generated = await generateTextWithMetadata(buildPrompt(product, variant), SYSTEM_PROMPT);
    const parsed = parseJsonResponse(generated.text);
    if (!isValidScript(parsed)) {
      if (failClosed) throw new Error('Provider returned an incomplete script');
      return fallbackScript(product, variant, 'Provider returned an incomplete script', generated);
    }

    const cleaned: RawScript = {
      hook: cleanText(parsed.hook, 'hook', product.duration, product.language),
      body: cleanText(parsed.body, 'body', product.duration, product.language),
      cta: cleanText(parsed.cta, 'cta', product.duration, product.language),
      voiceover: cleanText(parsed.voiceover, 'voiceover', product.duration, product.language),
      seedancePrompt: parsed.seedancePrompt.trim(),
      caption: parsed.caption.trim(),
      hashtags: parsed.hashtags.trim(),
    };
    const selection = resolveSelection({ platform: product.platform, style: product.style, duration: product.duration, language: product.language, ...(product.custom ? { custom: product.custom } : {}) });
    const languageCheck = validateSelectionLanguage(selection, cleaned);
    if (!languageCheck.valid) {
      const message = languageCheck.issues[0]?.code || 'script-text-unsupported';
      if (failClosed) throw new Error(message);
      return fallbackScript(product, variant, message, generated);
    }

    return {
      ...cleaned,
      source: 'byteplus',
      status: 'success',
      ...(generated.requestId ? { requestId: generated.requestId } : {}),
      elapsedMs: generated.elapsedMs,
    };
  } catch (error) {
    if (failClosed) throw error;
    return fallbackScript(product, variant, publicError(error), errorMetadata(error));
  }
}

export async function regenerateScript(
  product: ProductDraft,
  previousVariant: number,
): Promise<VideoScript> {
  return generateScript(product, previousVariant + 1);
}
