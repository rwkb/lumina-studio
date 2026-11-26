export const PLATFORMS = [
  'TikTok',
  'Instagram Reels',
  'YouTube Shorts',
  'Instagram Feed',
  'Xiaohongshu',
  'Custom',
] as const;

export type Platform = (typeof PLATFORMS)[number];

export const STYLE_PRESETS = [
  'Clean Luxury',
  'Soft Girl',
  'UGC Authentic',
  'Cinematic Product Hero',
  'Minimal Editorial',
] as const;

export type StylePreset = (typeof STYLE_PRESETS)[number];

export const VIDEO_DURATIONS = ['15s', '30s', '60s'] as const;
export type VideoDuration = (typeof VIDEO_DURATIONS)[number];

export const LANGUAGES = ['English', '繁體中文', '简体中文'] as const;
export type Language = (typeof LANGUAGES)[number];

export type WizardStep = 1 | 2 | 3 | 4 | 5;

export type ImageSource = 'upload' | 'url';
export type GenerationSource = 'byteplus' | 'fallback';
export type GenerationStatus = 'success' | 'partial' | 'fallback' | 'error';

export interface ArtifactReference {
  artifactId: string;
  kind?: 'source-image' | 'keyframe' | 'video' | 'poster' | 'manifest';
  url?: string;
}

export interface GenerationMetadata {
  source: GenerationSource;
  status: GenerationStatus;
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
  tts?: {
    status: 'unavailable' | 'configured';
    error?: string;
  };
}

export interface StageTelemetry extends GenerationMetadata {
  startedAt?: string;
}

export type WizardTelemetry = Partial<
  Record<'script' | 'keyframes' | 'video' | 'assembly', StageTelemetry>
>;

export interface ProductDraft {
  imageUrl: string | null;
  imageSource: ImageSource | null;
  name: string;
  description: string;
  platform: Platform;
  style: StylePreset;
  brandNotes: string;
  duration: VideoDuration;
  language: Language;
}

export interface VideoScript extends Partial<GenerationMetadata> {
  hook: string;
  body: string;
  cta: string;
  voiceover: string;
  seedancePrompt: string;
  caption: string;
  hashtags: string;
}

export const KEYFRAME_LABELS = [
  'Hero Close-up',
  'Lifestyle',
  'Dynamic Shot',
  'End Frame',
] as const;

export type KeyframeLabel = (typeof KEYFRAME_LABELS)[number];

export interface Keyframe extends Partial<GenerationMetadata> {
  id: string;
  label: KeyframeLabel;
  imageUrl: string;
}

export interface GeneratedVideo extends Partial<GenerationMetadata> {
  artifactId?: string;
  id: string;
  title: string;
  platform: Platform;
  posterUrl: string;
  videoUrl: string;
  caption: string;
  hashtags: string;
  createdAt: string;
}

export type LibraryStatus = 'Ready' | 'Processing' | 'Draft';

export interface LibraryItem {
  id: string;
  title: string;
  platform: Platform;
  createdAt: string;
  status: LibraryStatus;
  thumbnailUrl: string;
}
