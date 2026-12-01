import { z } from 'zod';
import { KEYFRAME_LABELS, LANGUAGE_LABELS, PLATFORM_LABELS, STYLE_LABELS, DURATION_LABELS, customOutputSchema } from './contract';

const codePointString = (max: number, min = 0) => z.string().transform((value) => value.normalize('NFC').trim()).refine((value) => Array.from(value).length >= min && Array.from(value).length <= max, `must contain ${min}-${max} Unicode code points`);
const requiredText = (max: number) => codePointString(max, 1);
export const safeIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/, 'must be a URL-safe identifier');
export const boundedUrlSchema = z.string().max(8192).url();

export const productDraftSchema = z.object({
  imageUrl: z.union([z.string().max(8192), z.null()]),
  imageSource: z.enum(['upload', 'url']).nullable(),
  name: requiredText(80), description: requiredText(600), brandNotes: codePointString(400),
  platform: z.enum(PLATFORM_LABELS), style: z.enum(STYLE_LABELS), duration: z.enum(DURATION_LABELS), language: z.enum(LANGUAGE_LABELS),
  custom: customOutputSchema.optional(),
}).superRefine((product, ctx) => {
  if (product.platform === 'Custom' && !product.custom) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['custom'], message: 'Custom platform requires Custom output fields' });
  if (product.platform !== 'Custom' && product.custom) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['custom'], message: 'Custom output fields require the Custom platform' });
});
export const scriptSchema = z.object({
  hook: requiredText(8000), body: requiredText(8000), cta: requiredText(8000), voiceover: requiredText(8000), seedancePrompt: requiredText(8000), caption: requiredText(8000), hashtags: requiredText(8000),
}).superRefine((script, ctx) => {
  const total = Object.values(script).reduce((sum, value) => sum + Array.from(value).length, 0);
  if (total > 32000) ctx.addIssue({ code: z.ZodIssueCode.too_big, maximum: 32000, type: 'string', inclusive: true, path: [], message: 'script fields exceed aggregate limit' });
});
export const keyframeSchema = z.object({ id: safeIdSchema, label: z.enum(KEYFRAME_LABELS), imageUrl: z.string().max(8192).min(1), artifactId: safeIdSchema.optional() });
export const orderedKeyframesSchema = z.array(keyframeSchema).min(2).max(4).superRefine((frames, ctx) => {
  const ids = new Set(frames.map((frame) => frame.id));
  if (ids.size !== frames.length) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [], message: 'duplicate keyframe id' });
  const indexes = frames.map((frame) => KEYFRAME_LABELS.indexOf(frame.label));
  if (indexes.some((index) => index < 0) || indexes.some((index, i) => i > 0 && index <= indexes[i - 1])) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [], message: 'keyframes must use canonical order' });
});
export const demoModeSchema = z.boolean().optional().default(false);
export const liveDemoSchema = z.boolean().optional().default(false);
export const scriptRequestSchema = z.object({ product: productDraftSchema, variant: z.number().int().min(0).max(20).optional().default(0), demoMode: demoModeSchema, liveDemo: liveDemoSchema });
export const keyframeRequestSchema = z.object({ product: productDraftSchema, script: scriptSchema, regenerateIndex: z.number().int().min(0).max(3).optional(), demoMode: demoModeSchema, liveDemo: liveDemoSchema, projectId: safeIdSchema.optional(), sourceArtifactId: safeIdSchema.optional() });
export const videoRequestSchema = z.object({ keyframes: orderedKeyframesSchema, product: productDraftSchema, script: scriptSchema, demoMode: demoModeSchema, liveDemo: liveDemoSchema, projectId: safeIdSchema.optional(), sourceArtifactId: safeIdSchema.optional(), duration: z.unknown().optional(), resolution: z.unknown().optional() });
export type ProductDraftInput = z.infer<typeof productDraftSchema>;
export type ScriptInput = z.infer<typeof scriptSchema>;
export type KeyframeInput = z.infer<typeof keyframeSchema>;

export function hasConflictingVideoOverride(body: Record<string, unknown>): boolean { return Object.prototype.hasOwnProperty.call(body, 'duration') || Object.prototype.hasOwnProperty.call(body, 'resolution'); }
export function selectionFields(product: ProductDraftInput) { return { platform: product.platform, style: product.style, duration: product.duration, language: product.language, ...(product.custom ? { custom: product.custom } : {}) }; }
