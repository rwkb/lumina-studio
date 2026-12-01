'use client';

import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { normalizePersistedState } from '@/lib/selection/normalize';
import type {
  GeneratedVideo,
  Keyframe,
  ProductDraft,
  VideoScript,
  WizardStep,
  StageTelemetry,
  WizardTelemetry,
  ArtifactReference,
} from './types';

// State version for migration handling
const STATE_VERSION = 1;
const APPLICATION_ARTIFACT_URL = /^\/api\/artifacts\/[A-Za-z0-9_-]{1,128}\/download\?/;

function isPersistableArtifactUrl(value: string): boolean {
  return APPLICATION_ARTIFACT_URL.test(value) && !/[?&](?:X-Amz-[^=]+|sig|signature|token)=/i.test(value);
}

function isPersistableUrl(value: string): boolean {
  return value.length > 0 && value.length <= 8192 && !/[?&](?:X-Amz-[^=]+|sig|signature|token)=/i.test(value);
}

function isPersistableLiveMediaUrl(value: string): boolean {
  try {
    const parsed = new URL(value, 'https://seedreel.invalid');
    return parsed.pathname === '/api/live-media' && parsed.searchParams.has('url') && value.length <= 8192;
  } catch {
    return false;
  }
}

export const EMPTY_PRODUCT: ProductDraft = {
  imageUrl: null,
  imageSource: null,
  name: '',
  description: '',
  platform: 'TikTok',
  style: 'Clean Luxury',
  brandNotes: '',
  duration: '30s',
  language: 'English',
};

export const MIN_SELECTED_KEYFRAMES = 2;

export function isProductComplete(product: ProductDraft): boolean {
  return Boolean(product.imageUrl && product.name.trim() && product.description.trim());
}

interface WizardState {
  version: number;
  currentStep: WizardStep;
  product: ProductDraft;
  script: VideoScript | null;
  keyframes: Keyframe[];
  selectedKeyframeIds: string[];
  generatedVideos: GeneratedVideo[];
  demoMode: boolean;
  liveDemo: boolean;
  projectId?: string;
  jobId?: string;
  sourceArtifactId?: string;
  artifacts: ArtifactReference[];
  telemetry: WizardTelemetry;
  goToStep: (step: WizardStep) => void;
  updateProduct: (patch: Partial<ProductDraft>) => void;
  setScript: (script: VideoScript | null) => void;
  updateScript: (patch: Partial<VideoScript>) => void;
  setKeyframes: (keyframes: Keyframe[]) => void;
  replaceKeyframe: (id: string, replacement: Partial<Keyframe>) => void;
  replaceKeyframeImage: (id: string, imageUrl: string) => void;
  toggleKeyframe: (id: string) => void;
  setGeneratedVideos: (videos: GeneratedVideo[]) => void;
  setDemoMode: (enabled: boolean) => void;
  setLiveDemo: (enabled: boolean) => void;
  ensureProjectId: () => string;
  setPlatformReferences: (references: {
    projectId?: string;
    jobId?: string;
    sourceArtifactId?: string;
    artifacts?: ArtifactReference[];
  }) => void;
  setStageTelemetry: (stage: keyof WizardTelemetry, telemetry: StageTelemetry) => void;
  resetWizard: () => void;
}

/**
 * Check if running in browser environment
 */
const isBrowser = typeof window !== 'undefined';

/**
 * Safe storage wrapper with error handling for hydration failures
 * Falls back to in-memory storage if localStorage is unavailable
 */
const safeStorage: StateStorage = {
  getItem: (name: string): string | null => {
    if (!isBrowser) return null;
    try {
      const stored = localStorage.getItem(name);
      if (!stored) return null;
      // Validate JSON structure
      const parsed = JSON.parse(stored);
      // Check version compatibility
      if (parsed?.state?.version !== STATE_VERSION) {
        console.warn('State version mismatch, resetting to defaults');
        return null;
      }
      return stored;
    } catch (error) {
      console.error('Failed to retrieve state from localStorage:', error);
      return null;
    }
  },
  setItem: (name: string, value: string): void => {
    if (!isBrowser) return;
    try {
      localStorage.setItem(name, value);
    } catch (error) {
      console.error('Failed to persist state to localStorage:', error);
      // Storage quota exceeded or localStorage unavailable
      // State will remain in memory only
    }
  },
  removeItem: (name: string): void => {
    if (!isBrowser) return;
    try {
      localStorage.removeItem(name);
    } catch (error) {
      console.error('Failed to remove state from localStorage:', error);
    }
  },
};

export const useWizardStore = create<WizardState>()(
  persist(
    (set) => ({
      version: STATE_VERSION,
      currentStep: 1,
      product: EMPTY_PRODUCT,
      script: null,
      keyframes: [],
      selectedKeyframeIds: [],
      generatedVideos: [],
      demoMode: false,
      liveDemo: false,
      projectId: undefined,
      jobId: undefined,
      sourceArtifactId: undefined,
      artifacts: [],
      telemetry: {},
      goToStep: (step) => set({ currentStep: step }),
      updateProduct: (patch) =>
        set((state) => ({ product: { ...state.product, ...patch } })),
      setScript: (script) => set({ script }),
      updateScript: (patch) =>
        set((state) =>
          state.script ? { script: { ...state.script, ...patch } } : state,
        ),
      setKeyframes: (keyframes) =>
        set({ keyframes, selectedKeyframeIds: keyframes.map((frame) => frame.id) }),
      replaceKeyframe: (id, replacement) =>
        set((state) => ({
          keyframes: state.keyframes.map((frame) =>
            frame.id === id ? { ...frame, ...replacement, id: frame.id } : frame,
          ),
        })),
      replaceKeyframeImage: (id, imageUrl) =>
        set((state) => ({
          keyframes: state.keyframes.map((frame) =>
            frame.id === id ? { ...frame, imageUrl } : frame,
          ),
        })),
      toggleKeyframe: (id) =>
        set((state) => ({
          selectedKeyframeIds: state.selectedKeyframeIds.includes(id)
            ? state.selectedKeyframeIds.filter((selectedId) => selectedId !== id)
            : [...state.selectedKeyframeIds, id],
        })),
      setGeneratedVideos: (generatedVideos) => set({ generatedVideos }),
      setDemoMode: (demoMode) => set({ demoMode }),
      setLiveDemo: (liveDemo) => set({ liveDemo }),
      ensureProjectId: () => {
        let projectId: string | undefined;
        set((state) => {
          projectId = state.projectId || crypto.randomUUID();
          return state.projectId ? state : { projectId };
        });
        return projectId as string;
      },
      setPlatformReferences: (references) => set(references),
      setStageTelemetry: (stage, telemetry) =>
        set((state) => ({ telemetry: { ...state.telemetry, [stage]: telemetry } })),
      resetWizard: () =>
        set({
          version: STATE_VERSION,
          currentStep: 1,
          product: EMPTY_PRODUCT,
          script: null,
          keyframes: [],
          selectedKeyframeIds: [],
          generatedVideos: [],
          demoMode: false,
          liveDemo: false,
          projectId: undefined,
          jobId: undefined,
          sourceArtifactId: undefined,
          artifacts: [],
          telemetry: {},
        }),
    }),
    {
      name: 'lumina-studio-wizard',
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({
        version: state.version,
        currentStep: state.currentStep,
        product: state.product,
        script: state.script,
        keyframes: state.keyframes.map((keyframe) =>
          keyframe.source === 'byteplus'
            ? {
                ...keyframe,
                imageUrl: isPersistableUrl(keyframe.imageUrl) ? keyframe.imageUrl : keyframe.proxyUrl || '',
                proxyUrl: keyframe.proxyUrl && isPersistableLiveMediaUrl(keyframe.proxyUrl) ? keyframe.proxyUrl : undefined,
              }
            : keyframe,
        ),
        selectedKeyframeIds: state.selectedKeyframeIds,
        generatedVideos: state.generatedVideos.map((video) =>
          video.source === 'byteplus'
            ? {
                ...video,
                videoUrl: isPersistableArtifactUrl(video.videoUrl) || isPersistableLiveMediaUrl(video.videoUrl) ? video.videoUrl : '',
                posterUrl: isPersistableArtifactUrl(video.posterUrl) || isPersistableLiveMediaUrl(video.posterUrl) ? video.posterUrl : '',
                proxyUrl: video.proxyUrl && isPersistableLiveMediaUrl(video.proxyUrl) ? video.proxyUrl : undefined,
                proxyPosterUrl: video.proxyPosterUrl && isPersistableLiveMediaUrl(video.proxyPosterUrl) ? video.proxyPosterUrl : undefined,
              }
            : video,
        ),
        demoMode: state.demoMode,
        projectId: state.projectId,
        jobId: state.jobId,
        sourceArtifactId: state.sourceArtifactId,
        artifacts: state.artifacts.map(({ url: _url, ...artifact }) => artifact),
        telemetry: state.telemetry,
      }),
      merge: (persisted, current) => {
        const normalized = normalizePersistedState(persisted, current);
        if (normalized.issues.length > 0 && process.env.NODE_ENV !== 'production') {
          console.warn('Wizard state normalized at the persistence boundary', normalized.issues.join(', '));
        }
        return normalized.state;
      },
      onRehydrateStorage: () => (state, error) => {
        // Handle hydration errors gracefully
        if (error) {
          console.error('Failed to rehydrate state from storage:', error);
          // The persist middleware will use the default initial state
        }
        // Validate state version for migration handling
        if (state && state.version !== STATE_VERSION) {
          console.warn('State version mismatch detected, state will be reset');
          // Force reset through the store - this will be handled by the storage wrapper
        }

      },
    },
  ),
);
