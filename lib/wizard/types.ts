import type { PlatformLabel, StyleLabel, DurationLabel, LanguageLabel, KeyframeLabel as CanonicalKeyframeLabel, CustomOutput } from '@/lib/selection/contract';
export { PLATFORM_LABELS as PLATFORMS, STYLE_LABELS as STYLE_PRESETS, DURATION_LABELS as VIDEO_DURATIONS, LANGUAGE_LABELS as LANGUAGES, KEYFRAME_LABELS } from '@/lib/selection/contract';
export type Platform = PlatformLabel;
export type StylePreset = StyleLabel;
export type VideoDuration = DurationLabel;
export type Language = LanguageLabel;
export type KeyframeLabel = CanonicalKeyframeLabel;

export type WizardStep = 1 | 2 | 3 | 4 | 5;
export type ImageSource = 'upload' | 'url';
export type GenerationSource = 'byteplus' | 'fallback';
export type GenerationStatus = 'success' | 'partial' | 'fallback' | 'error';

export interface ArtifactReference { artifactId: string; kind?: 'source-image' | 'keyframe' | 'video' | 'poster' | 'manifest'; url?: string; }
export interface GenerationMetadata {
  source: GenerationSource;
  status: GenerationStatus;
  platformMode?: 'demo' | 'local' | 'byteplus';
  fulfillment?: 'fulfilled' | 'partial' | 'preview-only' | 'unavailable';
  error?: string;
  requestId?: string;
  providerRequestId?: string;
  taskId?: string;
  elapsedMs?: number;
  projectId?: string;
  jobId?: string;
  sourceArtifactId?: string;
  artifactId?: string;
  artifacts?: ArtifactReference[];
  selected?: Record<string, string | number | boolean>;
  resolved?: string;
  resolvedProfile?: string;
  actualDurationSeconds?: number;
  degradationCode?: string;
  degradationReason?: string;
  unsupported?: readonly string[];
  unsupportedDimensions?: readonly string[];
  textFulfillment?: 'fulfilled' | 'partial' | 'unavailable';
  textUnsupported?: readonly string[];
  tts?: { status: 'unavailable' | 'configured'; error?: string };
  liveDemo?: boolean;
  disclosure?: string;
  proxyUrl?: string;
}
export interface StageTelemetry extends GenerationMetadata { startedAt?: string; }
export type WizardTelemetry = Partial<Record<'script' | 'keyframes' | 'video' | 'assembly', StageTelemetry>>;

export interface ProductDraft { imageUrl: string | null; imageSource: ImageSource | null; name: string; description: string; platform: Platform; style: StylePreset; brandNotes: string; duration: VideoDuration; language: Language; custom?: CustomOutput; }
export interface VideoScript extends Partial<GenerationMetadata> { hook: string; body: string; cta: string; voiceover: string; seedancePrompt: string; caption: string; hashtags: string; }
export interface Keyframe extends Partial<GenerationMetadata> { id: string; label: KeyframeLabel; imageUrl: string; }
export interface GeneratedVideo extends Partial<GenerationMetadata> { artifactId?: string; posterArtifactId?: string; proxyUrl?: string; proxyPosterUrl?: string; kind?: 'scene' | 'assembly'; id: string; title: string; platform: Platform; posterUrl: string; videoUrl: string; caption: string; hashtags: string; createdAt: string; }
export type LibraryStatus = 'Ready' | 'Processing' | 'Draft';
export interface LibraryItem { id: string; title: string; platform: Platform; createdAt: string; status: LibraryStatus; thumbnailUrl: string; }
