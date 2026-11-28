/** Optional FFmpeg assembly. Remote and local inputs are resolved before execFile. */

import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import dns from 'node:dns/promises';
import { copyFile, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, unlink, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { FALLBACK_VIDEO_URL } from '../fallback-data';
import { isCurrentArtifactUrl } from '../media-url';
import type { GeneratedVideo, GenerationSource, GenerationStatus } from '../types';
import type { AssemblyPlan } from '@/lib/video/assembly-plan';
import { buildXfadeFilter, isWithinDurationTolerance, durationTolerance } from '@/lib/video/assembly-plan';
import { readBoundedBytes } from '@/lib/platform/http';


const execFileAsync = promisify(execFile);
const MAX_BYTES = 262_144_000;

export interface AssemblyResult {
  videoUrl: string | null;
  source: GenerationSource;
  status: GenerationStatus;
  error?: string;
  requestId?: string;
  elapsedMs: number;
  tts: { status: 'unavailable'; error: string };
  outputBytes?: Uint8Array;
  actualDurationSeconds?: number;
  toleranceSeconds?: number;
  sceneDurations?: Record<string, number>;
}

export function matchesAssemblyMediaContract(
  probe: MediaProbe,
  contract: { codec: string; pixelFormat: string; frameRate: number; width?: number; height?: number },
): boolean {
  return probe.codec === contract.codec
    && probe.pixelFormat === contract.pixelFormat
    && probe.frameRate !== undefined
    && Math.abs(probe.frameRate - contract.frameRate) <= 0.01
    && (contract.width === undefined || probe.width === contract.width)
    && (contract.height === undefined || probe.height === contract.height);
}

function ttsNotice() {
  return {
    status: 'unavailable' as const,
    error: 'TTS is not configured; the returned video remains playable without voiceover audio.',
  };
}

function inside(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function unsafeIp(address: string): boolean {
  const ip = address.toLowerCase().replace(/^::ffff:/, '');
  if (net.isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  return ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80') || ip.startsWith('ff');
}

function localStoreAllowed(): boolean {
  return process.env.NODE_ENV === 'development' && process.env.NETLIFY !== 'true' && Boolean(process.env.FFMPEG_OUTPUT_DIR) && process.env.SEEDREEL_ARTIFACT_STORE !== 'netlify-blobs';
}

async function containedFile(rootDir: string, filename: string): Promise<string | null> {
  const root = await realpath(rootDir);
  const candidate = path.resolve(root, filename);
  if (!inside(root, candidate)) return null;
  const resolved = await realpath(candidate);
  const info = await stat(resolved);
  return inside(root, resolved) && info.isFile() && info.size > 0 ? resolved : null;
}

async function fallbackFile(): Promise<string | null> {
  return containedFile(path.join(process.cwd(), 'public', 'fallbacks'), 'sample-video.mp4');
}

export interface MediaProbe { format: string; codec?: string; pixelFormat?: string; width?: number; height?: number; frameRate?: number; duration?: number; }

async function probeMp4(file: string, deadlineAt: number): Promise<MediaProbe | null> {
  const ffprobe = process.env.FFPROBE_PATH;
  if (!ffprobe || deadlineAt - Date.now() < 500) return null;
  try {
    const { stdout } = await execFileAsync(ffprobe, ['-v', 'error', '-show_entries', 'format=format_name,duration:stream=codec_type,codec_name,pix_fmt,width,height,r_frame_rate', '-of', 'json', file], { timeout: Math.min(deadlineAt - Date.now(), 10_000), windowsHide: true });
    const parsed = JSON.parse(String(stdout)) as { format?: { format_name?: string; duration?: string }; streams?: Array<{ codec_type?: string; codec_name?: string; pix_fmt?: string; width?: number; height?: number; r_frame_rate?: string }> };
    const formats = (parsed.format?.format_name || '').split(',');
    const video = parsed.streams?.find((stream) => stream.codec_type === 'video');
    if (!formats.includes('mp4') || !video?.codec_name || !video.width || !video.height) return null;
    const [numerator, denominator] = String(video.r_frame_rate || '').split('/').map(Number);
    const frameRate = denominator ? numerator / denominator : numerator;
    const duration = Number(parsed.format?.duration);
    return { format: 'mp4', codec: video.codec_name, pixelFormat: video.pix_fmt, width: video.width, height: video.height, ...(Number.isFinite(frameRate) && frameRate > 0 ? { frameRate } : {}), ...(Number.isFinite(duration) ? { duration } : {}) };
  } catch {
    return null;
  }
}

export async function validateProviderSceneMedia(
  bytes: Uint8Array,
  contract: { durationSeconds: number; frameRate: number; width?: number; height?: number; codec: string; pixelFormat: string },
): Promise<boolean> {
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_BYTES || !process.env.FFPROBE_PATH) return false;
  const directory = await mkdtemp(path.join(os.tmpdir(), 'seedreel-probe-'));
  const file = path.join(directory, 'scene.mp4');
  try {
    await writeFile(file, bytes);
    const probe = await probeMp4(file, Date.now() + 10_000);
    return Boolean(probe
      && probe.codec === contract.codec
      && probe.pixelFormat === contract.pixelFormat
      && probe.frameRate !== undefined
      && Math.abs(probe.frameRate - contract.frameRate) <= 0.01
      && (contract.width === undefined || probe.width === contract.width)
      && (contract.height === undefined || probe.height === contract.height)
      && probe.duration !== undefined
      && probe.duration + 0.001 >= contract.durationSeconds);
  } catch {
    return false;
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function probeDuration(file: string, deadlineAt: number): Promise<number | undefined> {
  const ffprobe = process.env.FFPROBE_PATH;
  if (!ffprobe || deadlineAt - Date.now() < 500) return undefined;
  try { const { stdout } = await execFileAsync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file], { timeout: Math.min(deadlineAt - Date.now(), 10_000), windowsHide: true }); const value = Number(String(stdout).trim()); return Number.isFinite(value) ? value : undefined; } catch { return undefined; }
}

async function probeFrameRate(file: string, deadlineAt: number): Promise<number | undefined> {
  const ffprobe = process.env.FFPROBE_PATH;
  if (!ffprobe || deadlineAt - Date.now() < 500) return undefined;
  try {
    const { stdout } = await execFileAsync(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate', '-of', 'default=noprint_wrappers=1:nokey=1', file], { timeout: Math.min(deadlineAt - Date.now(), 10_000), windowsHide: true });
    const [numerator, denominator] = String(stdout).trim().split('/').map(Number);
    const value = denominator ? numerator / denominator : numerator;
    return Number.isFinite(value) && value > 0 ? value : undefined;
  } catch { return undefined; }
}

async function resolveInput(url: string, deadlineAt: number, temps: string[], mediaHostAllowlist: string[] = []): Promise<{ clientUrl: string; input: string } | null> {
  if (url === FALLBACK_VIDEO_URL) {
    const file = await fallbackFile();
    return file ? { clientUrl: url, input: file } : null;
  }
  if (isCurrentArtifactUrl(url) && process.env.FFMPEG_OUTPUT_DIR) {
    const file = await containedFile(process.env.FFMPEG_OUTPUT_DIR, path.basename(url)).catch(() => null);
    return file ? { clientUrl: url, input: file } : null;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
  const allow = new Set([
    ...(process.env.SEEDREEL_MEDIA_HOST_ALLOWLIST || '').split(','),
    ...mediaHostAllowlist,
  ].map((item) => item.trim().toLowerCase()).filter(Boolean));
  const port = parsed.port || '443';
  const host = parsed.hostname.toLowerCase();
  if (!allow.has(`${host}:${port}`) && !(port === '443' && !parsed.port && allow.has(host))) return null;
  if (net.isIP(host) && unsafeIp(host)) return null;
  const records = await dns.lookup(host, { all: true });
  if (records.length === 0 || records.some((record) => unsafeIp(record.address))) return null;
  const remaining = deadlineAt - Date.now();
  if (remaining < 500) return null;
  const response = await fetch(parsed.toString(), { redirect: 'error', signal: AbortSignal.timeout(Math.min(10_000, remaining)) });
  if (!response.ok) return null;
  const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const declared = Number(response.headers.get('content-length') || 0);
  if (contentType !== 'video/mp4' || (response.headers.has('content-length') && (declared < 1 || declared > MAX_BYTES))) return null;
  const bytes = Buffer.from(await readBoundedBytes(response.body, MAX_BYTES).catch((error: unknown) => {
    if (error instanceof Error && error.message === 'bounded_read_exceeded') return Promise.reject(new Error('Media exceeded the artifact limit'));
    return Promise.reject(error);
  }));
  if (bytes.byteLength < 1) return null;
  const directory = await mkdtemp(path.join(os.tmpdir(), 'seedreel-in-'));
  const file = path.join(directory, `${randomBytes(8).toString('hex')}.mp4`);
  await writeFile(file, bytes);
  temps.push(directory);
  return (await probeMp4(file, deadlineAt)) ? { clientUrl: url, input: file } : null;
}

async function cleanupLocal(directory: string): Promise<void> {
  const deadlineAt = Date.now() + 2_000;
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const names = await readdir(directory);
  let examined = 0;
  for (const name of names) {
    if (Date.now() > deadlineAt || examined >= 100) return;
    if (!/^[a-f0-9]{64}\.mp4$/.test(name) && !/^seedreel-\d+\.mp4$/.test(name)) continue;
    examined += 1;
    const file = path.join(directory, name);
    const info = await stat(file).catch(() => null);
    if (info && info.mtimeMs < cutoff) await unlink(file).catch(() => undefined);
  }
}

export async function assembleVideos(
  videos: GeneratedVideo[],
  options?: { requestId?: string; deadlineMs?: number; publishable?: boolean; mediaHostAllowlist?: string[]; assemblyPlan?: AssemblyPlan; frameRate?: number },
): Promise<AssemblyResult> {
  const startedAt = Date.now();
  const deadlineAt = startedAt + Math.max(1_000, options?.deadlineMs || 30_000);
  const temps: string[] = [];
  let trusted: string | null = null;
  const tts = ttsNotice();
  const finish = (videoUrl: string | null, error: string, status: GenerationStatus = 'fallback', source: GenerationSource = 'fallback', measurement?: { actualDurationSeconds?: number; toleranceSeconds?: number }): AssemblyResult => ({
    videoUrl,
    source,
    status,
    error,
    requestId: options?.requestId,
    elapsedMs: Date.now() - startedAt,
    tts,
    ...(measurement?.actualDurationSeconds !== undefined ? { actualDurationSeconds: measurement.actualDurationSeconds } : {}),
    ...(measurement?.toleranceSeconds !== undefined ? { toleranceSeconds: measurement.toleranceSeconds } : {}),
  });

  try {
    const resolved = [];
    for (const video of videos) {
      const item = await resolveInput(video.videoUrl, deadlineAt, temps, options?.mediaHostAllowlist).catch(() => null);
      if (item) resolved.push(item);
    }
    const trustedClip = resolved[0]?.clientUrl || null;
    trusted = trustedClip;
    if (!trustedClip) return finish(null, 'No trusted playable clip was available for assembly.');
    const sceneDurations: Record<string, number> = {};
    if (options?.assemblyPlan) {
      if (resolved.length !== options.assemblyPlan.scenes.length || videos.length !== options.assemblyPlan.scenes.length) return finish(options?.publishable ? null : trustedClip, 'Assembly requires every stored-plan scene.');
      for (let index = 0; index < resolved.length; index += 1) {
        const probe = await probeMp4(resolved[index].input, deadlineAt);
        const duration = probe?.duration ?? await probeDuration(resolved[index].input, deadlineAt);
        const scene = options.assemblyPlan.scenes[index];
        const requiredDuration = scene.endSeconds - scene.startSeconds;
        if (!probe || !matchesAssemblyMediaContract(probe, options.assemblyPlan) || duration === undefined || duration + 0.001 < requiredDuration) return finish(options?.publishable ? null : trustedClip, 'A stored-plan scene failed media measurement.');
        sceneDurations[scene.sceneId] = duration;
      }
    }
    const ffmpeg = process.env.FFMPEG_PATH;
    if (!ffmpeg || resolved.length < 2) {
      return options?.publishable
        ? finish(null, resolved.length < 2 ? 'Assembly requires every stored-plan scene.' : 'FFmpeg assembly is unavailable.')
        : finish(trustedClip, resolved.length < 2 ? 'Assembly skipped because one trusted clip is already available.' : 'FFmpeg assembly is not configured; using the first trusted clip.');
    }
    if (resolved.length !== videos.length) return finish(options?.publishable ? null : trustedClip, 'Assembly skipped because one or more clips failed the media trust checks.');

    const work = await mkdtemp(path.join(os.tmpdir(), 'seedreel-asm-'));
    temps.push(work);
    const output = path.join(work, 'out.mp4');
    const filter = options?.assemblyPlan
      ? buildXfadeFilter(options.assemblyPlan)
      : `${resolved.map((_, index) => `[${index}:v:0]`).join('')}concat=n=${resolved.length}:v=1:a=0[v]`;
    await execFileAsync(ffmpeg, ['-y', ...resolved.flatMap((item) => ['-i', item.input]), '-filter_complex', filter, '-map', options?.assemblyPlan ? '[vout]' : '[v]', ...(options?.assemblyPlan ? ['-c:v', 'libx264', '-pix_fmt', options.assemblyPlan.pixelFormat, '-r', options.assemblyPlan.frameRate.toString()] : []), '-movflags', '+faststart', output], {
      timeout: Math.max(1_000, deadlineAt - Date.now()),
      windowsHide: true,
    });
    if (!(await probeMp4(output, deadlineAt))) return finish(options?.publishable ? null : trustedClip, 'Assembled media failed MP4 validation.');
    if (options?.assemblyPlan) {
      const outputProbe = await probeMp4(output, deadlineAt);
      const actualDurationSeconds = outputProbe?.duration ?? await probeDuration(output, deadlineAt);
      const toleranceSeconds = durationTolerance(options.assemblyPlan.frameRate);
      if (!outputProbe || !matchesAssemblyMediaContract(outputProbe, options.assemblyPlan) || (actualDurationSeconds === undefined || !isWithinDurationTolerance(actualDurationSeconds, options.assemblyPlan.targetDurationSeconds, options.assemblyPlan.frameRate))) return finish(options?.publishable ? null : trustedClip, 'Assembled media does not satisfy the stored media contract.', 'fallback', 'fallback', { actualDurationSeconds, toleranceSeconds });
      const outputBytes = await readFile(output);
      if (options?.publishable) {
        return {
          videoUrl: null,
          source: 'byteplus',
          status: 'success',
          requestId: options?.requestId,
          elapsedMs: Date.now() - startedAt,
          tts,
          outputBytes,
          actualDurationSeconds,
          toleranceSeconds,
          ...(options?.assemblyPlan ? { sceneDurations } : {}),
        };
      }
      if (!localStoreAllowed() || !process.env.FFMPEG_OUTPUT_DIR) {
        return finish(trustedClip, 'Durable artifact storage is not available; using the first trusted clip.', 'partial', 'fallback', { actualDurationSeconds, toleranceSeconds });
      }

      const filename = `${randomBytes(32).toString('hex')}.mp4`;
      await mkdir(process.env.FFMPEG_OUTPUT_DIR, { recursive: true });
      const root = await realpath(process.env.FFMPEG_OUTPUT_DIR);
      const destination = path.join(root, filename);
      if (!inside(root, destination)) return finish(trustedClip, 'Artifact output path was rejected.', 'fallback', 'fallback', { actualDurationSeconds, toleranceSeconds });
      await copyFile(output, destination);
      void cleanupLocal(root).catch(() => undefined);
      const bytes = await readFile(destination);
      if (bytes.byteLength < 1) return finish(trustedClip, 'Published artifact was empty.', 'fallback', 'fallback', { actualDurationSeconds, toleranceSeconds });
      const allProvider = videos.every((video) => video.source === 'byteplus');
      return {
        videoUrl: `/generated/${filename}`,
        source: allProvider ? 'byteplus' : 'fallback',
        status: allProvider ? 'success' : 'partial',
        requestId: options?.requestId,
        elapsedMs: Date.now() - startedAt,
        tts,
        actualDurationSeconds,
        toleranceSeconds,
      };
    }
    const outputBytes = await readFile(output);
    if (options?.publishable) {
      return {
        videoUrl: null,
        source: 'byteplus',
        status: 'success',
        requestId: options?.requestId,
        elapsedMs: Date.now() - startedAt,
        tts,
        outputBytes,
      };
    }
    if (!localStoreAllowed() || !process.env.FFMPEG_OUTPUT_DIR) {
      return finish(trustedClip, 'Durable artifact storage is not available; using the first trusted clip.');
    }
    const filename = `${randomBytes(32).toString('hex')}.mp4`;
    await mkdir(process.env.FFMPEG_OUTPUT_DIR, { recursive: true });
    const root = await realpath(process.env.FFMPEG_OUTPUT_DIR);
    const destination = path.join(root, filename);
    if (!inside(root, destination)) return finish(trustedClip, 'Artifact output path was rejected.');
    await copyFile(output, destination);
    void cleanupLocal(root).catch(() => undefined);
    const bytes = await readFile(destination);
    if (bytes.byteLength < 1) return finish(trustedClip, 'Published artifact was empty.');
    const allProvider = videos.every((video) => video.source === 'byteplus');
    return {
      videoUrl: `/generated/${filename}`,
      source: allProvider ? 'byteplus' : 'fallback',
      status: allProvider ? 'success' : 'partial',
      requestId: options?.requestId,
      elapsedMs: Date.now() - startedAt,
      tts,
    };
  } catch {
    return finish(options?.publishable ? null : trusted, 'FFmpeg assembly failed; no final artifact was published.');
  } finally {
    await Promise.all(temps.map((file) => rm(file, { recursive: true, force: true }).catch(() => undefined)));
  }
}
