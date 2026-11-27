import { z } from 'zod';

export const SELECTION_CONTRACT_VERSION = 'selection-v1' as const;

export const PLATFORM_LABELS = [
  'TikTok',
  'Instagram Reels',
  'YouTube Shorts',
  'Instagram Feed',
  'Xiaohongshu',
  'Custom',
] as const;
export type PlatformLabel = (typeof PLATFORM_LABELS)[number];

export const STYLE_LABELS = [
  'Clean Luxury',
  'Soft Girl',
  'UGC Authentic',
  'Cinematic Product Hero',
  'Minimal Editorial',
] as const;
export type StyleLabel = (typeof STYLE_LABELS)[number];

export const DURATION_LABELS = ['15s', '30s', '60s'] as const;
export type DurationLabel = (typeof DURATION_LABELS)[number];
export const DURATION_SECONDS = { '15s': 15, '30s': 30, '60s': 60 } as const;

export const LANGUAGE_LABELS = ['English', '繁體中文', '简体中文'] as const;
export type LanguageLabel = (typeof LANGUAGE_LABELS)[number];
export const LOCALES = ['en', 'zh-Hant', 'zh-Hans'] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_BY_LANGUAGE: Record<LanguageLabel, Locale> = {
  English: 'en',
  '繁體中文': 'zh-Hant',
  '简体中文': 'zh-Hans',
};

export const KEYFRAME_LABELS = ['Hero Close-up', 'Lifestyle', 'Dynamic Shot', 'End Frame'] as const;
export type KeyframeLabel = (typeof KEYFRAME_LABELS)[number];

export const PLATFORM_PROFILE_IDS = [
  'tiktok-v1',
  'instagram-reels-v1',
  'youtube-shorts-v1',
  'instagram-feed-v1',
  'xiaohongshu-v1',
  'custom-v1',
] as const;
export type PlatformProfileId = (typeof PLATFORM_PROFILE_IDS)[number];

export const STYLE_PROFILE_IDS = [
  'clean-luxury-v1',
  'soft-girl-v1',
  'ugc-authentic-v1',
  'cinematic-product-hero-v1',
  'minimal-editorial-v1',
] as const;
export type StyleProfileId = (typeof STYLE_PROFILE_IDS)[number];

export const OUTPUT_RATIOS = ['9:16', '4:5', '3:4', '1:1', '16:9'] as const;
export const CTA_PLACEMENTS = ['none', 'opening', 'closing', 'caption-only'] as const;
export const THUMBNAIL_FOCUSES = ['center', 'top-third', 'bottom-third'] as const;

const APPROVED_RASTERS: Record<(typeof OUTPUT_RATIOS)[number], { width: number; height: number }> = {
  '9:16': { width: 1080, height: 1920 },
  '4:5': { width: 1080, height: 1350 },
  '3:4': { width: 1080, height: 1440 },
  '1:1': { width: 1080, height: 1080 },
  '16:9': { width: 1920, height: 1080 },
};

const customOutputSchema = z.object({
  aspectRatio: z.enum(OUTPUT_RATIOS),
  width: z.number().int().positive().max(4096),
  height: z.number().int().positive().max(4096),
  safeZone: z.object({ top: z.number().int().min(0).max(30), right: z.number().int().min(0).max(30), bottom: z.number().int().min(0).max(30), left: z.number().int().min(0).max(30) }),
  captionLimit: z.number().int().min(50).max(500),
  hashtagCount: z.number().int().min(0).max(10),
  ctaPlacement: z.enum(CTA_PLACEMENTS),
  thumbnailFocus: z.enum(THUMBNAIL_FOCUSES),
}).superRefine((value, ctx) => {
  if (value.safeZone.left + value.safeZone.right >= 60) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['safeZone'], message: 'Horizontal safe zones leave no meaningful center' });
  if (value.safeZone.top + value.safeZone.bottom >= 60) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['safeZone'], message: 'Vertical safe zones leave no meaningful center' });
  const raster = APPROVED_RASTERS[value.aspectRatio];
  if (value.width !== raster.width || value.height !== raster.height) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['width'], message: 'Custom output must use an approved raster for its aspect ratio' });
});
export type CustomOutput = z.infer<typeof customOutputSchema>;
export const CUSTOM_OUTPUT_DEFAULTS: CustomOutput = {
  aspectRatio: '9:16', width: 1080, height: 1920,
  safeZone: { top: 5, right: 5, bottom: 5, left: 5 },
  captionLimit: 220, hashtagCount: 5, ctaPlacement: 'closing', thumbnailFocus: 'center',
};

export const selectionSchema = z.object({
  platform: z.enum(PLATFORM_LABELS),
  style: z.enum(STYLE_LABELS),
  duration: z.enum(DURATION_LABELS),
  language: z.enum(LANGUAGE_LABELS),
  custom: customOutputSchema.optional(),
  platformProfileId: z.enum(PLATFORM_PROFILE_IDS).optional(),
  styleProfileId: z.enum(STYLE_PROFILE_IDS).optional(),
  durationSeconds: z.union([z.literal(15), z.literal(30), z.literal(60)]).optional(),
  locale: z.enum(LOCALES).optional(),
  contractVersion: z.literal(SELECTION_CONTRACT_VERSION).optional(),
}).superRefine((value, ctx) => {
  const expectedPlatform = PLATFORM_PROFILE_IDS[PLATFORM_LABELS.indexOf(value.platform)];
  const expectedStyle = STYLE_PROFILE_IDS[STYLE_LABELS.indexOf(value.style)];
  if (value.platformProfileId !== undefined && value.platformProfileId !== expectedPlatform) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['platformProfileId'], message: 'selection_conflict' });
  if (value.styleProfileId !== undefined && value.styleProfileId !== expectedStyle) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['styleProfileId'], message: 'selection_conflict' });
  if (value.durationSeconds !== undefined && value.durationSeconds !== DURATION_SECONDS[value.duration]) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['durationSeconds'], message: 'selection_conflict' });
  if (value.locale !== undefined && value.locale !== LOCALE_BY_LANGUAGE[value.language]) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['locale'], message: 'selection_conflict' });
  if (value.contractVersion !== undefined && value.contractVersion !== SELECTION_CONTRACT_VERSION) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['contractVersion'], message: 'selection_conflict' });
  if (value.platform === 'Custom' && value.custom === undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['custom'], message: 'Custom platform requires Custom output fields' });
  if (value.platform !== 'Custom' && value.custom !== undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['custom'], message: 'Custom output fields require the Custom platform' });
});

export const selectionV1Schema = selectionSchema;
export type SelectionV1Input = z.input<typeof selectionSchema>;
export interface SelectionV1 {
  platform: PlatformLabel;
  platformProfileId: PlatformProfileId;
  style: StyleLabel;
  styleProfileId: StyleProfileId;
  duration: DurationLabel;
  durationSeconds: 15 | 30 | 60;
  language: LanguageLabel;
  locale: Locale;
  custom?: CustomOutput;
  contractVersion: typeof SELECTION_CONTRACT_VERSION;
}
export type Selection = SelectionV1;

export function resolvePlatformProfileId(platform: PlatformLabel): PlatformProfileId {
  return PLATFORM_PROFILE_IDS[PLATFORM_LABELS.indexOf(platform)];
}
export function resolveStyleProfileId(style: StyleLabel): StyleProfileId {
  return STYLE_PROFILE_IDS[STYLE_LABELS.indexOf(style)];
}
export function resolveSelection(value: unknown): SelectionV1 {
  const parsed = selectionSchema.parse(value);
  return {
    platform: parsed.platform,
    platformProfileId: resolvePlatformProfileId(parsed.platform),
    style: parsed.style,
    styleProfileId: resolveStyleProfileId(parsed.style),
    duration: parsed.duration,
    durationSeconds: DURATION_SECONDS[parsed.duration],
    language: parsed.language,
    locale: LOCALE_BY_LANGUAGE[parsed.language],
    ...(parsed.custom ? { custom: parsed.custom } : {}),
    contractVersion: SELECTION_CONTRACT_VERSION,
  };
}

export const DEFAULT_SELECTION: SelectionV1 = resolveSelection({ platform: 'TikTok', style: 'Clean Luxury', duration: '30s', language: 'English' });
export { customOutputSchema };
