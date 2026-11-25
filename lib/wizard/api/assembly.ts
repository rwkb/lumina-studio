/** Optional server-side video assembly boundary. TTS remains explicit until a provider is configured. */

import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { promisify } from 'node:util';
import type { GeneratedVideo, GenerationSource, GenerationStatus } from '../types';

const execFileAsync = promisify(execFile);

export interface AssemblyResult {
  videoUrl: string | null;
  source: GenerationSource;
  status: GenerationStatus;
  error?: string;
  requestId?: string;
  elapsedMs: number;
  tts: {
    status: 'unavailable';
    error: string;
  };
}

function playableClip(videos: GeneratedVideo[]): string | null {
  return videos.find((video) => typeof video.videoUrl === 'string' && video.videoUrl.length > 0)?.videoUrl || null;
}

function isSupportedInput(url: string): boolean {
  return /^(https?:\/\/|file:\/\/|\/)/i.test(url);
}

function outputUrl(filename: string): string {
  // The generated route reads from FFMPEG_OUTPUT_DIR, so this URL always maps to
  // the artifact written by the same server runtime.
  return `/generated/${filename}`;
}

/**
 * Preserve the first playable clip when optional tooling is unavailable. FFmpeg assembly
 * is attempted only when both FFMPEG_PATH and FFMPEG_OUTPUT_DIR are explicitly configured.
 */
export async function assembleVideos(
  videos: GeneratedVideo[],
  options?: { requestId?: string; deadlineMs?: number },
): Promise<AssemblyResult> {
  const startedAt = Date.now();
  const fallbackUrl = playableClip(videos);
  const tts = {
    status: 'unavailable' as const,
    error: 'TTS is not configured; the returned video remains playable without voiceover audio.',
  };
  const ffmpegPath = process.env.FFMPEG_PATH;
  const outputDir = process.env.FFMPEG_OUTPUT_DIR;

  const fallback = (error: string): AssemblyResult => ({
    videoUrl: fallbackUrl,
    source: 'fallback',
    status: 'fallback',
    error,
    requestId: options?.requestId,
    elapsedMs: Date.now() - startedAt,
    tts,
  });

  if (!fallbackUrl) return fallback('No playable video clip was returned for assembly.');
  if (!ffmpegPath || !outputDir || videos.length < 2) {
    return fallback(
      videos.length < 2
        ? 'Assembly skipped because one playable clip is already available.'
        : 'FFmpeg assembly is not configured; using the first playable clip.',
    );
  }

  const inputs = videos.map((video) => video.videoUrl).filter(isSupportedInput);
  if (inputs.length !== videos.length) {
    return fallback('Assembly skipped because one or more video inputs are not accessible to FFmpeg.');
  }

  const filename = `seedreel-${Date.now()}.mp4`;
  const outputPath = `${outputDir.replace(/[\\/]$/, '')}/${filename}`;
  const filter = `${inputs.map((_, index) => `[${index}:v:0]`).join('')}concat=n=${inputs.length}:v=1:a=0[v]`;

  try {
    await mkdir(outputDir, { recursive: true });
    await execFileAsync(
      ffmpegPath,
      [
        '-y',
        ...inputs.flatMap((input) => ['-i', input]),
        '-filter_complex',
        filter,
        '-map',
        '[v]',
        '-movflags',
        '+faststart',
        outputPath,
      ],
      { timeout: Math.max(1_000, options?.deadlineMs || 30_000), windowsHide: true },
    );

    const allProvider = videos.every((video) => video.source === 'byteplus');
    return {
      videoUrl: outputUrl(filename),
      source: allProvider ? 'byteplus' : 'fallback',
      status: allProvider ? 'success' : 'partial',
      requestId: options?.requestId,
      elapsedMs: Date.now() - startedAt,
      tts,
    };
  } catch {
    return fallback('FFmpeg assembly failed; using the first playable clip.');
  }
}
