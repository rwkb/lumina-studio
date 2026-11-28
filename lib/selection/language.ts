import type { LanguageLabel, Locale, DurationLabel, Selection } from './contract';
import { getPlatformProfile } from './platform-profiles';

export const VOICEOVER_MAX_TOKENS: Record<DurationLabel, 35 | 75 | 150> = Object.freeze({ '15s': 35, '30s': 75, '60s': 150 });
export const VOICEOVER_BUDGETS = VOICEOVER_MAX_TOKENS;
export type CountingMethod = 'whitespace-word' | 'intl-segmenter-word-like';

export function localeForLanguage(language: LanguageLabel): Locale {
  return language === 'English' ? 'en' : language === '繁體中文' ? 'zh-Hant' : 'zh-Hans';
}

/** Normalize user-authored text without allowing invisible control characters. */
export function cleanLanguageText(value: string, allowLineBreaks = false): string {
  const controls = allowLineBreaks
    ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu
    : /[\u0000-\u001F\u007F]/gu;
  return value.normalize('NFC').replace(controls, '').trim();
}
export const normalizeLanguageText = cleanLanguageText;
export const normalizeText = cleanLanguageText;

export function countCodePoints(value: string): number { return Array.from(cleanLanguageText(value)).length; }
export function countEnglishWords(value: string): number {
  const text = cleanLanguageText(value);
  return text ? text.split(/\s+/u).filter(Boolean).length : 0;
}

export function countChineseWordLike(value: string, locale: 'zh-Hant' | 'zh-Hans' = 'zh-Hans'): number {
  const text = cleanLanguageText(value);
  if (!text) return 0;
  if (typeof Intl.Segmenter !== 'function') return Array.from(text).filter((char) => /\p{Script=Han}/u.test(char)).length;
  const segmenter = new Intl.Segmenter(locale, { granularity: 'word' });
  return Array.from(segmenter.segment(text)).filter((part) => part.isWordLike).length;
}
export const countChineseTokens = countChineseWordLike;

export function voiceoverMaxTokens(duration: DurationLabel): 35 | 75 | 150 { return VOICEOVER_MAX_TOKENS[duration]; }
export const getVoiceoverBudget = voiceoverMaxTokens;
export function voiceoverCountingMethod(locale: Locale): CountingMethod {
  return locale === 'en' ? 'whitespace-word' : 'intl-segmenter-word-like';
}
export const getVoiceoverCountingMethod = voiceoverCountingMethod;
export function countVoiceoverTokens(value: string, locale: Locale): number {
  return locale === 'en' ? countEnglishWords(value) : countChineseWordLike(value, locale);
}

function hanCount(value: string): number { return Array.from(value).filter((char) => /\p{Script=Han}/u.test(char)).length; }
export function countHashtagTokens(value: string): string[] {
  const seen = new Set<string>();
  for (const token of cleanLanguageText(value).split(/\s+/u)) {
    if (token.startsWith('#') && token.length > 1) seen.add(token);
  }
  return Array.from(seen);
}
export const countHashtags = countHashtagTokens;

export interface LanguageIssue { field: string; code: string; message: string; }
export interface LanguageValidationResult { valid: boolean; issues: LanguageIssue[]; normalized: Record<string, string>; }

/** Validate generated text using product-owned language rules. Chinese conversion is intentionally absent. */
function visualDirectionUnsafe(value: string): boolean {
  if (!/(?:text\s+overlays?|captions?|subtitles?|audio|sound|speech|voiceover)/iu.test(value)) return false;
  return !/\b(?:no|not|without|avoid|exclude|excluding|never|none)\b/iu.test(value);
}

export function validateLanguageFields(locale: Locale, fields: Record<string, string>, options?: { substantiveFields?: string[]; voiceover?: string; duration?: DurationLabel; captionLimit?: number; hashtagRange?: { min: number; max: number } }): LanguageValidationResult {
  const issues: LanguageIssue[] = [];
  const normalized: Record<string, string> = {};
  const substantive = new Set(options?.substantiveFields || ['hook', 'body', 'cta', 'voiceover', 'caption', 'hashtags']);
  for (const [field, value] of Object.entries(fields)) {
    const cleaned = cleanLanguageText(value, field === 'body' || field === 'voiceover');
    normalized[field] = cleaned;
    if (!cleaned) issues.push({ field, code: `${field}-text`, message: `${field} must contain text in the selected language.` });
    if (field === 'seedancePrompt' && visualDirectionUnsafe(cleaned)) issues.push({ field, code: 'seedancePrompt-text', message: 'Visual direction must not claim generated overlays or audio.' });
    if (substantive.has(field) && locale === 'en' && hanCount(cleaned) > Math.max(1, Math.floor(Array.from(cleaned).length * 0.05))) {
      issues.push({ field, code: `${field}-text`, message: 'English text contains material Han script.' });
    }
    if (substantive.has(field) && (locale === 'zh-Hant' || locale === 'zh-Hans') && cleaned && hanCount(cleaned) < Math.ceil(Array.from(cleaned).length * 0.2)) {
      issues.push({ field, code: `${field}-text`, message: 'Chinese text must contain substantive Han script.' });
    }
  }
  if (options?.voiceover !== undefined && options.duration) {
    const count = countVoiceoverTokens(options.voiceover, locale);
    if (count > voiceoverMaxTokens(options.duration)) issues.push({ field: 'voiceover', code: 'voiceover-text', message: 'Voiceover exceeds the selected duration budget.' });
  }
  if (options?.captionLimit !== undefined && countCodePoints(normalized.caption || '') > options.captionLimit) issues.push({ field: 'caption', code: 'caption-text', message: 'Caption exceeds the selected profile budget.' });
  if (options?.hashtagRange) {
    const count = countHashtagTokens(normalized.hashtags || '').length;
    if (count < options.hashtagRange.min || count > options.hashtagRange.max) issues.push({ field: 'hashtags', code: 'hashtags-text', message: 'Hashtag count is outside the selected profile budget.' });
  }
  return { valid: issues.length === 0, issues, normalized };
}

export function validateSelectionLanguage(selection: Selection, fields: Record<string, string>): LanguageValidationResult {
  const profile = getPlatformProfile(selection.platformProfileId);
  return validateLanguageFields(selection.locale, fields, { captionLimit: profile.generationBudget.captionMaxCodePoints, hashtagRange: profile.generationBudget.hashtagCount, duration: selection.duration, voiceover: fields.voiceover });
}
export const validateScriptLanguage = validateSelectionLanguage;
export const validateLocaleText = validateLanguageFields;

export function chineseNormalizationEnabled(): boolean {
  return process.env.SEEDREEL_CHINESE_NORMALIZATION_V1 === 'true';
}
export function isChineseLocale(locale: Locale): boolean { return locale === 'zh-Hant' || locale === 'zh-Hans'; }
