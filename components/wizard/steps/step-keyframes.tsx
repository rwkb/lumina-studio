'use client';

import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Check, RefreshCw } from 'lucide-react';
import { useWizardStore, MIN_SELECTED_KEYFRAMES } from '@/lib/wizard/store';
import type { Keyframe, WizardStep } from '@/lib/wizard/types';
import { toAPIStatus, type APIStatus } from '@/components/wizard/api-status-indicator';
import { pickAlternateKeyframeImage } from '@/lib/wizard/mock-data';
import { buildDemoKeyframes } from '@/lib/selection/demo';
import { resolveSelection } from '@/lib/selection/contract';
import { FALLBACK_KEYFRAMES } from '@/lib/wizard/fallback-data';
import { artifactApplicationUrl } from '@/lib/wizard/artifact-url';
import { StepHeading } from '../step-heading';
import { WizardActions } from '../wizard-actions';
import { Button } from '@/components/ui/button';
import { previewApiUrl } from '@/lib/wizard/api/preview-auth';

interface KeyframeCardProps {
  keyframe: Keyframe;
  isSelected: boolean;
  onToggle: () => void;
  onRegenerate: () => void;
  isRegenerating: boolean;
  liveDemo: boolean;
}

function KeyframeCard({
  keyframe,
  isSelected,
  onToggle,
  onRegenerate,
  isRegenerating,
  liveDemo,
}: KeyframeCardProps) {
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -16 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="group relative overflow-hidden rounded-2xl border border-border bg-white shadow-sm transition-shadow hover:shadow-md"
    >
      {/* Image Container */}
      <div className="relative aspect-[4/5] overflow-hidden">
        {/* Image with fallback for failed loads */}
        <img
          src={keyframe.imageUrl}
          alt={keyframe.label}
          onError={(e) => {
            if (liveDemo && keyframe.proxyUrl && e.currentTarget.src !== keyframe.proxyUrl) {
              e.currentTarget.dataset.proxyApplied = 'true';
              e.currentTarget.src = keyframe.proxyUrl;
              return;
            }
            if (keyframe.source === 'byteplus') return;
            // Apply a local fallback at most once so a broken fallback cannot loop.
            if (e.currentTarget.dataset.fallbackApplied === 'true') return;
            const fallback = FALLBACK_KEYFRAMES.find((f) => f.label === keyframe.label);
            if (fallback) {
              e.currentTarget.dataset.fallbackApplied = 'true';
              e.currentTarget.src = fallback.imageUrl;
            }
          }}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
        />

        {/* Selection Overlay */}
        <button
          type="button"
          onClick={onToggle}
          className={`absolute inset-0 flex items-center justify-center transition-all duration-200 ${
            isSelected
              ? 'bg-blush-500/20'
              : 'bg-black/0 hover:bg-black/5'
          }`}
        >
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-full transition-all duration-200 ${
              isSelected
                ? 'bg-blush-500 text-white shadow-lg'
                : 'border-2 border-white/80 bg-white/90 text-transparent shadow-md'
            }`}
          >
            <Check className={`h-5 w-5 ${isSelected ? 'opacity-100' : 'opacity-0'}`} />
          </div>
        </button>
      </div>

      {/* Label & Actions */}
      <div className="flex items-center justify-between gap-3 p-4">
        <div>
          <h3 className="text-sm font-semibold text-ink-800">{keyframe.label}</h3>
          <p className="mt-1 text-[11px] font-medium uppercase tracking-wide text-ink-400">
            {keyframe.source === 'byteplus' ? 'BytePlus' : 'Local fallback'} · {keyframe.status || 'fallback'}
          </p>
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            onRegenerate();
          }}
          disabled={isRegenerating}
          className="h-8 px-3 text-xs text-ink-500 hover:bg-cream-100 hover:text-ink-700"
        >
          <RefreshCw
            className={`mr-1.5 h-3.5 w-3.5 ${isRegenerating ? 'animate-spin' : ''}`}
          />
          {isRegenerating ? 'Regen...' : 'Regenerate'}
        </Button>
      </div>
    </motion.div>
  );
}

interface LoadingSkeletonProps {
  count?: number;
}

function LoadingSkeleton({ count = 4 }: LoadingSkeletonProps) {
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <motion.div
          key={i}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: i * 0.1, duration: 0.35 }}
          className="overflow-hidden rounded-2xl border border-border bg-white shadow-sm"
        >
          <div className="aspect-[4/5] animate-pulse bg-cream-200" />
          <div className="flex items-center justify-between p-4">
            <div className="h-4 w-24 animate-pulse rounded bg-cream-200" />
            <div className="h-8 w-20 animate-pulse rounded bg-cream-200" />
          </div>
        </motion.div>
      ))}
    </div>
  );
}

interface StepKeyframesProps {
  onNavigate: (step: WizardStep) => void;
  onStatusChange?: (status: APIStatus) => void;
}

function mapApplicationKeyframes(keyframes: Keyframe[], source: string | undefined, projectId?: string): Keyframe[] {
  if (source !== 'byteplus' || !projectId) return keyframes;
  return keyframes.map((keyframe) => ({
    ...keyframe,
    imageUrl: artifactApplicationUrl(keyframe.artifactId, projectId) || keyframe.imageUrl,
  }));
}

export function StepKeyframes({ onNavigate, onStatusChange }: StepKeyframesProps) {
  const product = useWizardStore((state) => state.product);
  const script = useWizardStore((state) => state.script);
  const keyframes = useWizardStore((state) => state.keyframes);
  const selectedKeyframeIds = useWizardStore((state) => state.selectedKeyframeIds);
  const setKeyframes = useWizardStore((state) => state.setKeyframes);
  const replaceKeyframe = useWizardStore((state) => state.replaceKeyframe);
  const toggleKeyframe = useWizardStore((state) => state.toggleKeyframe);
  const demoMode = useWizardStore((state) => state.demoMode);
  const liveDemo = useWizardStore((state) => state.liveDemo);
  const projectId = useWizardStore((state) => state.projectId);
  const sourceArtifactId = useWizardStore((state) => state.sourceArtifactId);
  const setStageTelemetry = useWizardStore((state) => state.setStageTelemetry);

  const [isLoading, setIsLoading] = useState(keyframes.length === 0);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const configuredMode = useRef(false);

  useEffect(() => {
    if (keyframes.length === 0 && product.name && product.description && !generationError) {
      const controller = new AbortController();
      let cancelled = false;
      let timeoutId: ReturnType<typeof setTimeout> | undefined;

      const generate = async () => {
        try {
          setIsLoading(true);
          timeoutId = setTimeout(() => controller.abort(), 60000);

          const response = await fetch(previewApiUrl('/api/generate-keyframes'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ product, script, demoMode, liveDemo, projectId, sourceArtifactId }),
            signal: controller.signal,
          });

          if (timeoutId) clearTimeout(timeoutId);
          if (cancelled) return;

          if (!response.ok) {
            const failure = await response.json().catch(() => ({})) as { source?: string; error?: string };
            configuredMode.current = configuredMode.current || failure.source === 'byteplus';
            throw new Error(failure.error || 'Failed to generate keyframes');
          }

          const data = await response.json();
          configuredMode.current = configuredMode.current || data.source === 'byteplus';
          setGenerationError(null);
          if (cancelled) return;

          setKeyframes(mapApplicationKeyframes(data.keyframes, data.source, projectId));
          const stage = {
            ...(data.metadata || {}),
            source: data.source || data.metadata?.source || 'fallback',
            status: data.status || data.metadata?.status || 'fallback',
            error: data.error || data.metadata?.error,
            requestId: data.requestId || data.metadata?.requestId,
            elapsedMs: data.elapsedMs ?? data.metadata?.elapsedMs,
            startedAt: new Date().toISOString(),
          };
          setStageTelemetry('keyframes', stage);
          onStatusChange?.(toAPIStatus(stage.source, stage.status));
        } catch (error) {
          if (cancelled) return;

          const message = error instanceof Error ? error.message : 'Keyframe generation failed';
          setGenerationError(message);
          if (liveDemo || configuredMode.current) {
            onStatusChange?.('fallback');
            setStageTelemetry('keyframes', {
              source: 'byteplus',
              status: 'error',
              error: message,
              startedAt: new Date().toISOString(),
            });
            setKeyframes([]);
          } else {
            onStatusChange?.('fallback');
            setStageTelemetry('keyframes', {
              source: 'fallback',
              status: 'fallback',
              error: message,
              startedAt: new Date().toISOString(),
            });
            setKeyframes(buildDemoKeyframes(resolveSelection({ platform: product.platform, style: product.style, duration: product.duration, language: product.language, ...(product.custom ? { custom: product.custom } : {}) }), product));
          }
        } finally {
          if (!cancelled) setIsLoading(false);
        }
      };

      void generate();
      return () => {
        cancelled = true;
        controller.abort();
        if (timeoutId) clearTimeout(timeoutId);
      };
    }
  }, [demoMode, liveDemo, generationError, keyframes.length, onStatusChange, product, projectId, script, setKeyframes, setStageTelemetry, sourceArtifactId]);

  const handleRegenerate = async (id: string) => {
    setRegeneratingId(id);

    try {
      const keyframe = keyframes.find(k => k.id === id);
      const index = keyframes.findIndex(k => k.id === id);
      
      if (!keyframe) return;

      const script = useWizardStore.getState().script;
      
      const response = await fetch(previewApiUrl('/api/generate-keyframes'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          product, 
          script,
          regenerateIndex: index,
          demoMode,
          liveDemo,
          projectId,
          sourceArtifactId,
        }),
      });

      if (!response.ok) {
        const failure = await response.json().catch(() => ({})) as { source?: string; error?: string };
        configuredMode.current = configuredMode.current || failure.source === 'byteplus';
        throw new Error(failure.error || 'Failed to regenerate keyframe');
      }

      const data = await response.json();
      configuredMode.current = configuredMode.current || data.source === 'byteplus';
      setGenerationError(null);
      const stage = {
        ...(data.metadata || {}),
        source: data.source || data.metadata?.source || 'fallback',
        status: data.status || data.metadata?.status || 'fallback',
        error: data.error || data.metadata?.error,
        requestId: data.requestId || data.metadata?.requestId,
        elapsedMs: data.elapsedMs ?? data.metadata?.elapsedMs,
        startedAt: new Date().toISOString(),
      };
      setStageTelemetry('keyframes', stage);
      onStatusChange?.(toAPIStatus(stage.source, stage.status));
      if (data.keyframe) {
        replaceKeyframe(id, mapApplicationKeyframes([data.keyframe], data.source, projectId)[0]);
      } else if (data.keyframes?.[0]) {
        replaceKeyframe(id, mapApplicationKeyframes([data.keyframes[0]], data.source, projectId)[0]);
      }
    } catch (error) {
      console.error('Keyframe regeneration error:', error);
      const message = error instanceof Error ? error.message : 'Keyframe regeneration failed';
      setGenerationError(message);
      if (liveDemo || configuredMode.current) {
        setStageTelemetry('keyframes', {
          source: 'byteplus',
          status: 'error',
          error: message,
          startedAt: new Date().toISOString(),
        });
        onStatusChange?.('fallback');
      } else {
        // Fallback to alternate mock image only in local/demo mode.
        const currentUrls = keyframes.map((k) => k.imageUrl);
        const newImageUrl = pickAlternateKeyframeImage(currentUrls);
        replaceKeyframe(id, {
          imageUrl: newImageUrl,
          source: 'fallback',
          status: 'fallback',
          error: message,
        });
        setStageTelemetry('keyframes', {
          source: 'fallback',
          status: 'fallback',
          error: message,
          startedAt: new Date().toISOString(),
        });
        onStatusChange?.('fallback');
      }
    } finally {
      setRegeneratingId(null);
    }
  };

  const handleApprove = () => {
    // Selected keyframe IDs are already persisted in Zustand store
    onNavigate(4);
  };

  const handleBack = () => {
    onNavigate(2);
  };

  const selectedCount = selectedKeyframeIds.length;
  const isValid = selectedCount >= MIN_SELECTED_KEYFRAMES;

  return (
    <div>
      <StepHeading
        step={3}
        title="Select your keyframes"
        description="Choose at least 2 frames that will define your video's visual story. We'll generate smooth transitions between them."
      />

      {generationError && (
        <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700" role="alert">
          {generationError}
        </div>
      )}

      {isLoading ? (
        <LoadingSkeleton count={4} />
      ) : (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.3 }}
          className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4"
        >
          {keyframes.map((keyframe) => (
            <KeyframeCard
              key={keyframe.id}
              keyframe={keyframe}
              isSelected={selectedKeyframeIds.includes(keyframe.id)}
              onToggle={() => toggleKeyframe(keyframe.id)}
              onRegenerate={() => handleRegenerate(keyframe.id)}
              isRegenerating={regeneratingId === keyframe.id}
              liveDemo={liveDemo}
            />
          ))}
        </motion.div>
      )}

      <WizardActions
        onBack={handleBack}
        backLabel="Back to script"
        primaryLabel="Approve Selected & Continue"
        onPrimary={handleApprove}
        primaryDisabled={isLoading || !isValid}
        hint={`Select at least ${MIN_SELECTED_KEYFRAMES} keyframes to continue (${selectedCount}/${MIN_SELECTED_KEYFRAMES} selected)`}
      />
    </div>
  );
}
