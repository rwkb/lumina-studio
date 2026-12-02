'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Download, RefreshCw, Play, Copy, Check } from 'lucide-react';
import { useWizardStore } from '@/lib/wizard/store';
import type { GeneratedVideo, WizardStep } from '@/lib/wizard/types';
import { toAPIStatus, type APIStatus } from '@/components/wizard/api-status-indicator';
import { FALLBACK_VIDEO_URL } from '@/lib/wizard/fallback-data';
import { artifactApplicationUrl } from '@/lib/wizard/artifact-url';
import { preferredVideoPlaybackUrl } from '@/lib/wizard/media-url';
import { buildDemoResult } from '@/lib/selection/demo';
import { resolveSelection } from '@/lib/selection/contract';
import { StepHeading } from '../step-heading';
import { WizardActions } from '../wizard-actions';
import { Button } from '@/components/ui/button';
import { previewApiUrl } from '@/lib/wizard/api/preview-auth';

interface VideoPlayerCardProps {
  video: GeneratedVideo;
  index: number;
  allowFallback: boolean;
}

function VideoPlayerCard({ video, index, allowFallback }: VideoPlayerCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.15, duration: 0.4, ease: 'easeOut' }}
      className="overflow-hidden rounded-2xl border border-border bg-white shadow-sm"
    >
      {/* Video Container with fallback for failed loads */}
      <div className="relative aspect-[9/16] bg-ink-900 sm:aspect-[9/14]">
        <video
          src={preferredVideoPlaybackUrl(video)}
          poster={video.posterUrl}
          controls
          playsInline
          onError={(e) => {
            if (video.source === 'byteplus' && video.proxyUrl && e.currentTarget.src !== video.proxyUrl) {
              e.currentTarget.dataset.proxyApplied = 'true';
              e.currentTarget.src = video.proxyUrl;
              return;
            }
            if (!allowFallback) return;
            // Apply the local fallback at most once to prevent fallback loops.
            if (e.currentTarget.dataset.fallbackApplied === 'true') return;
            e.currentTarget.dataset.fallbackApplied = 'true';
            e.currentTarget.src = FALLBACK_VIDEO_URL;
          }}
          onLoadedMetadata={(e) => {
            // Handle poster image fallback if video loads but poster fails
            const videoEl = e.currentTarget;
            if (!allowFallback) return;
            if (!videoEl.poster && videoEl.videoWidth === 0) {
              // Video might be broken, apply fallback
              if (videoEl.dataset.fallbackApplied === 'true') return;
              videoEl.dataset.fallbackApplied = 'true';
              videoEl.src = FALLBACK_VIDEO_URL;
            }
          }}
          className="h-full w-full object-cover"
        />
        {/* Fallback play button overlay for browsers without native controls */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white/90 shadow-lg backdrop-blur-sm">
            <Play className="h-7 w-7 text-ink-800" fill="currentColor" />
          </div>
        </div>
      </div>

      {/* Video Info */}
      <div className="p-4">
        <h3 className="text-sm font-semibold text-ink-800">{video.title}</h3>
        <p className="mt-1 text-xs text-ink-500">{video.platform}</p>
        <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-medium uppercase tracking-wide">
          <span className="rounded-full bg-amber-100 px-2 py-1 text-amber-800">
            {video.platformMode === 'demo' ? 'Demo preview' : video.platformMode === 'local' ? 'Local preview' : video.source === 'byteplus' ? 'BytePlus' : 'Fallback preview'}
          </span>
          <span className="rounded-full bg-ink-100 px-2 py-1 text-ink-500">
            {video.status || 'fallback'}
          </span>
        </div>
        {video.error && <p className="mt-2 text-xs text-amber-700">{video.error}</p>}
      </div>
    </motion.div>
  );
}

interface CaptionCardProps {
  caption: string;
  hashtags: string;
}

function CaptionCard({ caption, hashtags }: CaptionCardProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const fullText = `${caption}\n\n${hashtags}`;
    try {
      // TODO: BACKEND - Copy to clipboard functionality
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      console.error('Failed to copy to clipboard');
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.3, duration: 0.35 }}
      className="rounded-2xl border border-border bg-white p-6 shadow-sm"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1">
          <h4 className="text-sm font-semibold text-ink-800">Generated Caption</h4>
          <p className="mt-2 text-sm leading-relaxed text-ink-600">{caption}</p>
          <p className="mt-3 text-sm text-blush-600">{hashtags}</p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={handleCopy}
          className="shrink-0 text-ink-500 hover:bg-cream-100 hover:text-ink-700"
        >
          {copied ? (
            <Check className="h-4 w-4 text-emerald-600" />
          ) : (
            <Copy className="h-4 w-4" />
          )}
        </Button>
      </div>
    </motion.div>
  );
}

interface GeneratingStateProps {
  productName: string;
}

function GeneratingState({ productName }: GeneratingStateProps) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="flex flex-col items-center justify-center py-20"
    >
      {/* Animated Progress Ring */}
      <div className="relative">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ duration: 2, repeat: Infinity, ease: 'linear' }}
          className="h-20 w-20 rounded-full border-4 border-cream-200 border-t-blush-400"
        />
        <div className="absolute inset-0 flex items-center justify-center">
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.3, duration: 0.4 }}
            className="h-12 w-12 rounded-full bg-gradient-to-br from-blush-300 to-blush-400"
          />
        </div>
      </div>

      {/* Loading Text */}
      <motion.h3
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
        className="mt-8 text-xl font-semibold text-ink-800"
      >
        Generating your video
      </motion.h3>
      <motion.p
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.3 }}
        className="mt-2 text-center text-sm text-ink-500"
      >
        Creating beautiful frames for {productName || 'your product'}...
      </motion.p>

      {/* Progress Steps */}
      <div className="mt-8 flex flex-col gap-3">
        {['Analyzing keyframes', 'Building scene transitions', 'Rendering final cut'].map(
          (step, i) => (
            <motion.div
              key={step}
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.5 + i * 0.3, duration: 0.35 }}
              className="flex items-center gap-3"
            >
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ delay: 0.6 + i * 0.3, type: 'spring', stiffness: 300 }}
                className="h-2 w-2 rounded-full bg-blush-400"
              />
              <span className="text-sm text-ink-600">{step}</span>
            </motion.div>
          )
        )}
      </div>
    </motion.div>
  );
}

interface StepGenerateProps {
  onNavigate: (step: WizardStep) => void;
  onStatusChange?: (status: APIStatus) => void;
}

export function StepGenerate({ onNavigate, onStatusChange }: StepGenerateProps) {
  const product = useWizardStore((state) => state.product);
  const script = useWizardStore((state) => state.script);
  const keyframes = useWizardStore((state) => state.keyframes);
  const selectedKeyframeIds = useWizardStore((state) => state.selectedKeyframeIds);
  const generatedVideos = useWizardStore((state) => state.generatedVideos);
  const setGeneratedVideos = useWizardStore((state) => state.setGeneratedVideos);
  const demoMode = useWizardStore((state) => state.demoMode);
  const liveDemo = useWizardStore((state) => state.liveDemo);
  const projectId = useWizardStore((state) => state.projectId);
  const jobId = useWizardStore((state) => state.jobId);
  const sourceArtifactId = useWizardStore((state) => state.sourceArtifactId);
  const telemetry = useWizardStore((state) => state.telemetry);
  const setStageTelemetry = useWizardStore((state) => state.setStageTelemetry);
  const setPlatformReferences = useWizardStore((state) => state.setPlatformReferences);

  const needsConfiguredRefresh = Boolean(
    jobId && generatedVideos.some((video) => video.source === 'byteplus' && !video.videoUrl),
  );
  const [isGenerating, setIsGenerating] = useState(generatedVideos.length === 0 || needsConfiguredRefresh);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);

  const requestSequence = useRef(0);
  const activeController = useRef<AbortController | null>(null);
  const configuredMode = useRef(false);

  const generateVideos = useCallback(async (isRegeneration = false, statusUrlOverride?: string) => {
    const sequence = requestSequence.current + 1;
    requestSequence.current = sequence;
    activeController.current?.abort();
    const controller = new AbortController();
    activeController.current = controller;
    const startedAt = new Date().toISOString();
    configuredMode.current = configuredMode.current || telemetry.script?.source === 'byteplus' || telemetry.keyframes?.source === 'byteplus';

    setIsGenerating(true);
    setGenerationError(null);
    if (isRegeneration) setIsRegenerating(true);
    onStatusChange?.('checking');

    const selectedKeyframes = keyframes.filter((keyframe) =>
      selectedKeyframeIds.includes(keyframe.id),
    );

    const wait = (ms: number) => new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(resolve, ms);
      const abort = () => {
        window.clearTimeout(timeout);
        reject(new DOMException('The video request was cancelled', 'AbortError'));
      };
      if (controller.signal.aborted) abort();
      else controller.signal.addEventListener('abort', abort, { once: true });
    });

    const readJob = async (statusUrl: string): Promise<Record<string, any>> => {
      let delayMs = 1_000;
      const deadline = Date.now() + 180_000;
      for (let attempt = 0; attempt < 60 && Date.now() < deadline; attempt += 1) {
        const response = await fetch(statusUrl, { signal: controller.signal });
        if (!response.ok) {
          const failure = await response.json().catch(() => ({})) as Record<string, any>;
          configuredMode.current = configuredMode.current || failure.source === 'byteplus';
          throw new Error(failure.error || 'Video job status is unavailable');
        }
        const data = await response.json() as Record<string, any>;
        configuredMode.current = configuredMode.current || data.source === 'byteplus';
        if (sequence !== requestSequence.current) return data;
        const status = data.status || data.job?.status;
        if (status === 'succeeded' || status === 'partial' || status === 'failed' || status === 'cancelled') return data;
        await wait(delayMs);
        delayMs = Math.min(Math.round(delayMs * 1.5), 5_000);
      }
      throw new Error('Video job polling timed out');
    };

    const mapVideos = (data: Record<string, any>): { videos: GeneratedVideo[]; hasAssembly: boolean } => {
      const artifacts = Array.isArray(data.artifacts) ? data.artifacts : [];
      const artifactUrls = new Map<string, string>();
      artifacts.forEach((artifact: { artifactId?: string; downloadUrl?: string | null }) => {
        if (artifact.artifactId && artifact.downloadUrl) artifactUrls.set(artifact.artifactId, artifact.downloadUrl);
      });
      const values = data.videos || data.result?.videos || data.job?.result?.videos || [];
      const scopedProjectId = data.projectId || data.job?.projectId || projectId;
      const scopedJobId = data.jobId || data.job?.jobId || jobId;
      const scenes = (Array.isArray(values) ? values : []).map((video: GeneratedVideo) => ({
        ...video,
        kind: 'scene' as const,
        videoUrl: artifactApplicationUrl(video.artifactId, scopedProjectId, scopedJobId) || (video.source === 'byteplus' ? video.videoUrl || '' : video.videoUrl || (video.artifactId ? artifactUrls.get(video.artifactId) : '') || ''),
        posterUrl: artifactApplicationUrl(video.posterArtifactId, scopedProjectId, scopedJobId) || (video.source === 'byteplus' ? video.posterUrl || '' : video.posterUrl || (video.posterArtifactId ? artifactUrls.get(video.posterArtifactId) : '') || ''),
        ...(video.proxyUrl ? { proxyUrl: video.proxyUrl } : {}),
        ...(video.proxyPosterUrl ? { proxyPosterUrl: video.proxyPosterUrl } : {}),
      }));
      const assembly = data.assembly || data.result?.assembly || data.job?.result?.assembly;
      const assemblyUrl = assembly?.artifactId
        ? artifactApplicationUrl(assembly.artifactId, scopedProjectId, scopedJobId) || assembly.videoUrl || artifactUrls.get(assembly.artifactId) || ''
        : assembly?.videoUrl || '';
      const assemblyProxyUrl = assembly?.proxyUrl || '';
      if ((!assemblyUrl && !assemblyProxyUrl) || (!assembly?.artifactId && !data.liveDemo)) return { videos: scenes, hasAssembly: false };
      const scene = scenes[0];
      const finalVideo: GeneratedVideo = {
        ...(scene || {
          id: `assembly-${assembly?.artifactId || data.taskId || 'live'}`,
          title: `${product.name || 'Generated'} - Final video`,
          platform: product.platform,
          posterUrl: assembly?.posterUrl || assemblyProxyUrl,
          caption: script?.caption || '',
          hashtags: script?.hashtags || '',
          createdAt: new Date().toISOString(),
        }),
        id: `assembly-${assembly?.artifactId || data.taskId || 'live'}`,
        kind: 'assembly',
        title: `${product.name || scene?.title || 'Generated'} - Final video`,
        ...(assembly?.artifactId ? { artifactId: assembly.artifactId } : {}),
        videoUrl: assemblyUrl,
        ...(assemblyProxyUrl ? { proxyUrl: assemblyProxyUrl } : {}),
        status: assembly.status === 'succeeded' ? 'success' : 'partial',
        source: assembly.source || 'byteplus',
      };
      return { videos: data.liveDemo ? [finalVideo] : [finalVideo, ...scenes], hasAssembly: true };
    };

    try {
      const response = statusUrlOverride
        ? await fetch(statusUrlOverride, { signal: controller.signal })
        : await fetch(previewApiUrl('/api/generate-video'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              keyframes: selectedKeyframes,
              product,
              script,
              demoMode,
              liveDemo,
              projectId,
              sourceArtifactId,
            }),
            signal: controller.signal,
          });

      if (!response.ok && response.status !== 202) {
        const failure = await response.json().catch(() => ({})) as Record<string, any>;
        configuredMode.current = configuredMode.current || failure.source === 'byteplus';
        throw new Error(failure.error || 'Failed to generate video');
      }
      let data = await response.json() as Record<string, any>;
      configuredMode.current = configuredMode.current || data.source === 'byteplus';
      if (sequence !== requestSequence.current) return;
      const isConfiguredJob = data.source === 'byteplus' || data.job?.source === 'byteplus';
      if (data.jobId && data.statusUrl && isConfiguredJob) {
        setPlatformReferences({ projectId: data.projectId, jobId: data.jobId });
        data = await readJob(data.statusUrl);
      }
      if (sequence !== requestSequence.current) return;

      const mapped = mapVideos(data);
      const videos = mapped.videos;
      const terminalStatus = data.status || data.job?.status;
      if (
        configuredMode.current &&
        (terminalStatus === 'succeeded' || terminalStatus === 'partial') &&
        (!mapped.hasAssembly || videos.length === 0 || videos.some((video) => !video.videoUrl && !video.proxyUrl))
      ) {
        throw new Error('Configured video delivery is not ready with a valid signed URL for the assembled video');
      }
      if (data.jobId) {
        setPlatformReferences({
          projectId: data.projectId || data.job?.projectId,
          jobId: data.jobId,
          artifacts: (data.artifacts || data.job?.artifacts || []).map((artifact: { artifactId: string; kind?: string; downloadUrl?: string | null }) => ({
            artifactId: artifact.artifactId,
            kind: artifact.kind,
            ...(configuredMode.current ? {} : { url: artifact.downloadUrl || undefined }),
          })),
        });
      }
      if (videos.length === 0 && (data.status === 'failed' || data.job?.status === 'failed')) {
        throw new Error(data.error || 'Video generation failed');
      }
      setGeneratedVideos(videos);
      setGenerationError(null);
      const videoStage = {
        ...(data.metadata || {}),
        source: data.source || data.job?.source || data.metadata?.source || 'fallback',
        status: data.status || data.job?.status || data.metadata?.status || 'fallback',
        error: data.error || data.job?.error?.message || data.metadata?.error,
        requestId: data.requestId || data.metadata?.requestId,
        taskId: data.metadata?.taskIds?.[0] || data.job?.stages?.find((stage: { stage: string }) => stage.stage === 'video')?.taskId,
        elapsedMs: data.elapsedMs ?? data.metadata?.elapsedMs,
        startedAt,
      };
      setStageTelemetry('video', videoStage);
      const assembly = data.assembly || data.result?.assembly || data.job?.result?.assembly;
      if (assembly) setStageTelemetry('assembly', { ...assembly, startedAt });
      onStatusChange?.(toAPIStatus(videoStage.source, videoStage.status));
    } catch (error) {
      if (controller.signal.aborted || sequence !== requestSequence.current) return;

      const message = error instanceof Error ? error.message : 'Video generation failed';
      if (liveDemo || configuredMode.current) {
        setGeneratedVideos([]);
        setGenerationError(message);
        setStageTelemetry('video', {
          source: 'byteplus',
          status: 'error',
          error: message,
          startedAt,
        });
        setStageTelemetry('assembly', {
          source: 'byteplus',
          status: 'error',
          error: 'Configured assembly did not produce a durable artifact.',
          startedAt,
        });
        onStatusChange?.('fallback');
      } else {
        const selection = resolveSelection({ platform: product.platform, style: product.style, duration: product.duration, language: product.language, ...(product.custom ? { custom: product.custom } : {}) });
        const preview = buildDemoResult(selection, product, { platformMode: demoMode ? 'demo' : 'local' });
        setGeneratedVideos(preview.videos);
        setGenerationError(null);
        setStageTelemetry('video', {
          ...preview.metadata,
          status: 'fallback',
          error: message,
          startedAt,
        });
        setStageTelemetry('assembly', {
          ...preview.metadata,
          status: 'fallback',
          error: 'Only the fixed generic preview is available; selected media fulfillment is unavailable.',
          startedAt,
        });
        onStatusChange?.('fallback');
      }
    } finally {
      if (sequence === requestSequence.current) {
        setIsGenerating(false);
        setIsRegenerating(false);
      }
    }
  }, [
    demoMode,
    liveDemo,
    keyframes,
    jobId,
    onStatusChange,
    product,
    projectId,
    script,
    selectedKeyframeIds,
    setGeneratedVideos,
    setPlatformReferences,
    setStageTelemetry,
    sourceArtifactId,
    telemetry,
  ]);

  useEffect(() => {
    if (generatedVideos.length === 0 && keyframes.length > 0 && !generationError) {
      void generateVideos();
    } else if (needsConfiguredRefresh && jobId) {
      void generateVideos(false, `/api/jobs/${encodeURIComponent(jobId)}`);
    } else if (generatedVideos.length > 0) {
      setIsGenerating(false);
    }

    return () => {
      activeController.current?.abort();
    };
  }, [generatedVideos.length, generateVideos, generationError, jobId, keyframes.length, needsConfiguredRefresh]);


  const handleDownload = async (video: GeneratedVideo) => {
    const candidates = [video.videoUrl, video.proxyUrl].filter((value): value is string => Boolean(value));
    for (const url of candidates) {
      try {
        const response = await fetch(url);
        if (!response.ok) continue;
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = `${video.title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'generated-video'}.mp4`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        return;
      } catch {
        // Try the application proxy when a provider URL rejects browser fetches.
      }
    }
  };

  const handleRegenerate = async () => {
    await generateVideos(true);
  };

  const handleBack = () => {
    onNavigate(3);
  };

  const handleContinue = () => {
    onNavigate(5);
  };

  const firstVideo = generatedVideos[0];
  const caption = script?.caption ?? '';
  const hashtags = script?.hashtags ?? '';

  return (
    <div>
      <StepHeading
        step={4}
        title="Generate your video"
        description="We're bringing your keyframes to life with smooth motion and cinematic transitions."
      />

      <AnimatePresence mode="wait">
        {isGenerating ? (
          <GeneratingState key="generating" productName={product.name} />
        ) : (
          <motion.div
            key="results"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          >
            {generationError && (
              <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700" role="alert">
                {generationError}
              </div>
            )}

            {generatedVideos.some((video) => video.fulfillment === 'preview-only') && (
              <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800" role="status">
                Generic preview only: this {product.duration} preview does not claim the selected platform, style, language, ratio, resolution, duration, or audio fulfillment.
              </div>
            )}
            {/* Video Grid */}
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              {generatedVideos.map((video, index) => (
                <VideoPlayerCard key={video.id} video={video} index={index} allowFallback={video.source !== 'byteplus'} />
              ))}
            </div>

            {/* Caption Section */}
            {(caption || hashtags) && (
              <div className="mt-6">
                <CaptionCard caption={caption} hashtags={hashtags} />
              </div>
            )}

            {/* Action Buttons */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4, duration: 0.3 }}
              className="mt-6 flex flex-wrap gap-3"
            >
              {firstVideo && (
                <Button
                  variant="outline"
                  size="lg"
                  onClick={() => handleDownload(firstVideo)}
                  className="gap-2 rounded-xl border-border text-ink-700 hover:bg-cream-100"
                >
                  <Download className="h-4 w-4" />
                  Download Video
                </Button>
              )}
              <Button
                variant="outline"
                size="lg"
                onClick={handleRegenerate}
                disabled={isRegenerating}
                className="gap-2 rounded-xl border-border text-ink-700 hover:bg-cream-100"
              >
                <RefreshCw className={`h-4 w-4 ${isRegenerating ? 'animate-spin' : ''}`} />
                Regenerate
              </Button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <WizardActions
        onBack={handleBack}
        backLabel="Back to keyframes"
        primaryLabel="Approve & Continue"
        onPrimary={handleContinue}
        primaryDisabled={isGenerating || generatedVideos.length === 0}
        hint={isGenerating ? 'Generating video...' : undefined}
      />
    </div>
  );
}
