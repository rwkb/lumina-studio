import { z } from 'zod';
import { PLATFORM_PROFILE_IDS, type PlatformProfileId, type PlatformLabel, type DurationLabel } from './contract';

const generationBudgetSchema = z.object({ captionMaxCodePoints: z.number().int().positive().max(500), hashtagCount: z.object({ min: z.number().int().min(0), max: z.number().int().max(10) }), thumbnail: z.string() });
const outputSchema = z.object({ aspectRatio: z.string(), width: z.number().int().positive(), height: z.number().int().positive() });
export const platformProfileSchema = z.object({
  id: z.enum(PLATFORM_PROFILE_IDS), label: z.string(), output: outputSchema,
  allowedTotals: z.array(z.enum(['15s', '30s', '60s'])),
  hookPolicy: z.object({ kind: z.string(), maxSeconds: z.number().positive() }),
  ctaPolicy: z.object({ channels: z.array(z.string()), placement: z.string(), windowSeconds: z.number().nonnegative() }),
  safeZoneInsets: z.object({ top: z.number(), right: z.number(), bottom: z.number(), left: z.number() }),
  generationBudget: generationBudgetSchema,
});
export type PlatformProfile = z.infer<typeof platformProfileSchema> & { id: PlatformProfileId; label: PlatformLabel; aspectRatio: string; targetRaster: { width: number; height: number }; thumbnailComposition: string; scriptPacing: string; captionGenerationBudget: number; hashtagCount: { min: number; max: number }; ctaPlacement: string };
const allTotals: DurationLabel[] = ['15s', '30s', '60s'];

const records = [
  { id: 'tiktok-v1', label: 'TikTok', output: { aspectRatio: '9:16', width: 1080, height: 1920 }, allowedTotals: allTotals, hookPolicy: { kind: 'opening', maxSeconds: 1.5 }, ctaPolicy: { channels: ['spoken', 'visual'], placement: 'closing', windowSeconds: 2 }, safeZoneInsets: { top: 8, right: 15, bottom: 20, left: 6 }, generationBudget: { captionMaxCodePoints: 150, hashtagCount: { min: 3, max: 5 }, thumbnail: 'center product thumbnail' } },
  { id: 'instagram-reels-v1', label: 'Instagram Reels', output: { aspectRatio: '9:16', width: 1080, height: 1920 }, allowedTotals: allTotals, hookPolicy: { kind: 'opening', maxSeconds: 2 }, ctaPolicy: { channels: ['spoken', 'visual'], placement: 'closing', windowSeconds: 2 }, safeZoneInsets: { top: 8, right: 6, bottom: 18, left: 6 }, generationBudget: { captionMaxCodePoints: 220, hashtagCount: { min: 3, max: 8 }, thumbnail: 'cover-safe center crop' } },
  { id: 'youtube-shorts-v1', label: 'YouTube Shorts', output: { aspectRatio: '9:16', width: 1080, height: 1920 }, allowedTotals: allTotals, hookPolicy: { kind: 'opening', maxSeconds: 1 }, ctaPolicy: { channels: ['spoken', 'visual'], placement: 'closing', windowSeconds: 3 }, safeZoneInsets: { top: 8, right: 14, bottom: 18, left: 6 }, generationBudget: { captionMaxCodePoints: 100, hashtagCount: { min: 0, max: 3 }, thumbnail: 'central thumbnail subject' } },
  { id: 'instagram-feed-v1', label: 'Instagram Feed', output: { aspectRatio: '4:5', width: 1080, height: 1350 }, allowedTotals: allTotals, hookPolicy: { kind: 'opening visual value statement', maxSeconds: 2 }, ctaPolicy: { channels: ['visual'], placement: 'closing', windowSeconds: 2 }, safeZoneInsets: { top: 5, right: 5, bottom: 5, left: 5 }, generationBudget: { captionMaxCodePoints: 300, hashtagCount: { min: 3, max: 8 }, thumbnail: '1:1-safe central crop' } },
  { id: 'xiaohongshu-v1', label: 'Xiaohongshu', output: { aspectRatio: '3:4', width: 1080, height: 1440 }, allowedTotals: allTotals, hookPolicy: { kind: 'opening benefit', maxSeconds: 2 }, ctaPolicy: { channels: ['spoken', 'visual', 'caption'], placement: 'closing', windowSeconds: 3 }, safeZoneInsets: { top: 6, right: 6, bottom: 10, left: 6 }, generationBudget: { captionMaxCodePoints: 300, hashtagCount: { min: 3, max: 8 }, thumbnail: 'central product cover' } },
  { id: 'custom-v1', label: 'Custom', output: { aspectRatio: '9:16', width: 1080, height: 1920 }, allowedTotals: allTotals, hookPolicy: { kind: 'opening', maxSeconds: 2 }, ctaPolicy: { channels: ['spoken', 'visual'], placement: 'closing', windowSeconds: 2 }, safeZoneInsets: { top: 5, right: 5, bottom: 5, left: 5 }, generationBudget: { captionMaxCodePoints: 220, hashtagCount: { min: 0, max: 10 }, thumbnail: 'center focus' } },
];
const typedRecords: PlatformProfile[] = records.map((record) => ({ ...record, id: record.id as PlatformProfileId, label: record.label as PlatformLabel, aspectRatio: record.output.aspectRatio, targetRaster: { width: record.output.width, height: record.output.height }, thumbnailComposition: record.generationBudget.thumbnail, scriptPacing: record.hookPolicy.kind, captionGenerationBudget: record.generationBudget.captionMaxCodePoints, hashtagCount: record.generationBudget.hashtagCount, ctaPlacement: record.ctaPolicy.placement }));

typedRecords.forEach((record) => platformProfileSchema.parse(record));
export const PLATFORM_PROFILES: readonly PlatformProfile[] = Object.freeze(typedRecords.map((record) => Object.freeze(record)));
export const PLATFORM_PROFILE_REGISTRY: Readonly<Record<PlatformProfileId, PlatformProfile>> = Object.freeze(Object.fromEntries(PLATFORM_PROFILES.map((profile) => [profile.id, profile])) as Record<PlatformProfileId, PlatformProfile>);
export function getPlatformProfile(id: PlatformProfileId): PlatformProfile { return PLATFORM_PROFILE_REGISTRY[id]; }
export function getPlatformProfileByLabel(label: PlatformLabel): PlatformProfile { return PLATFORM_PROFILES.find((profile) => profile.label === label) as PlatformProfile; }
