/**
 * BytePlus ModelArk API Client
 *
 * Direct API client for BytePlus AI services:
 * - Seed LLM: Text generation for scripts
 * - Seedream: Image generation for keyframes
 * - Seedance: Video generation from images
 */

import { capabilityEvidenceApproved, type SeedanceCapabilityManifest } from '@/lib/provider/seedance-capabilities';
import { assertSeedanceDecoder, encodeSeedanceScene, type PlannedSceneInput } from '@/lib/provider/seedance-encoders';
import type { ExecutionCapabilityManifest } from '@/lib/platform/execution-capabilities';
import type { ExecutionAdmission } from '@/lib/video/execution-admission';
import type { ScenePlan } from '@/lib/video/scene-planner';

export interface SeedanceDispatchContract {
  plan: ScenePlan;
  capability: SeedanceCapabilityManifest;
  execution: ExecutionCapabilityManifest;
  admission: ExecutionAdmission;
}

const TRANSIENT_STATUS_CODES = new Set([408, 425, 429, 500, 502, 503, 504]);
const MAX_RETRY_ATTEMPTS = 3;
const RETRY_BACKOFF_MS = 300;
const DEFAULT_VIDEO_DEADLINE_MS = 90_000;

interface RequestOptions {
  deadlineMs?: number;
  startedAt?: number;
}

export interface BytePlusRequestMetadata {
  requestId?: string;
  taskId?: string;
  elapsedMs: number;
}

export interface TextGenerationResult extends BytePlusRequestMetadata {
  text: string;
}

export interface ImageGenerationResult extends BytePlusRequestMetadata {
  imageUrl: string;
}

export interface VideoGenerationResult extends BytePlusRequestMetadata {
  videoUrl: string;
}

export class BytePlusClientError extends Error {
  readonly code: 'provider' | 'timeout' | 'configuration' | 'terminal';
  readonly status?: number;
  readonly requestId?: string;
  readonly taskId?: string;
  readonly elapsedMs: number;

  constructor(
    message: string,
    options: {
      code?: 'provider' | 'timeout' | 'configuration' | 'terminal';
      status?: number;
      requestId?: string;
      taskId?: string;
      elapsedMs?: number;
    } = {},
  ) {
    super(message);
    this.name = 'BytePlusClientError';
    this.code = options.code || 'provider';
    this.status = options.status;
    this.requestId = options.requestId;
    this.taskId = options.taskId;
    this.elapsedMs = options.elapsedMs || 0;
  }
}

function getConfig() {
  const API_BASE = process.env.BYTEPLUS_API_BASE?.trim();
  const API_KEY = process.env.ARK_API_KEY;
  const SEED_LLM_MODEL = process.env.BYTEPLUS_SEED_LLM_MODEL?.trim();
  const SEEDREAM_MODEL = process.env.BYTEPLUS_SEEDREAM_MODEL?.trim();
  const SEEDANCE_MODEL = process.env.BYTEPLUS_SEEDANCE_MODEL?.trim();

  return { API_BASE, API_KEY, SEED_LLM_MODEL, SEEDREAM_MODEL, SEEDANCE_MODEL };
}

function responseRequestId(response: Response, data?: Record<string, any>): string | undefined {
  const headerId = response.headers.get('x-request-id') || response.headers.get('request-id');
  const bodyId = data?.request_id || data?.requestId || data?.idempotency_key;
  return typeof headerId === 'string' ? headerId : typeof bodyId === 'string' ? bodyId : undefined;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function boundedDeadline(deadlineMs: number | undefined, fallback: number): number {
  const value = Number.isFinite(deadlineMs) ? Number(deadlineMs) : fallback;
  return Math.min(Math.max(value, 1_000), 300_000);
}

async function requestWithRetry(
  url: string,
  init: RequestInit,
  options: RequestOptions = {},
): Promise<{ response: Response; data: Record<string, any>; requestId?: string }> {
  const startedAt = options.startedAt || Date.now();
  const deadlineMs = boundedDeadline(options.deadlineMs, 30_000);
  let lastError: unknown;

  for (let attempt = 0; attempt < MAX_RETRY_ATTEMPTS; attempt++) {
    const remainingMs = deadlineMs - (Date.now() - startedAt);
    if (remainingMs <= 0) {
      throw new BytePlusClientError('BytePlus request timed out', {
        code: 'timeout',
        elapsedMs: Date.now() - startedAt,
      });
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), remainingMs);

    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timeoutId);
      const requestId = responseRequestId(response);

      if (response.ok) {
        const data = (await response.json()) as Record<string, any>;
        return { response, data, requestId: responseRequestId(response, data) || requestId };
      }

      const error = new BytePlusClientError(`BytePlus API request failed with status ${response.status}`, {
        status: response.status,
        requestId,
        elapsedMs: Date.now() - startedAt,
      });
      lastError = error;
      if (!TRANSIENT_STATUS_CODES.has(response.status) || attempt === MAX_RETRY_ATTEMPTS - 1) {
        throw error;
      }
    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof BytePlusClientError) {
        if (error.code === 'timeout') throw error;
        if (error.status && !TRANSIENT_STATUS_CODES.has(error.status)) throw error;
      }
      if (Date.now() - startedAt >= deadlineMs) {
        throw new BytePlusClientError('BytePlus request timed out', {
          code: 'timeout',
          elapsedMs: Date.now() - startedAt,
        });
      }
      lastError = error;
      if (attempt === MAX_RETRY_ATTEMPTS - 1) break;
    }

    const remainingAfterAttempt = deadlineMs - (Date.now() - startedAt);
    if (remainingAfterAttempt <= 0) break;
    await wait(Math.min(RETRY_BACKOFF_MS * 2 ** attempt, remainingAfterAttempt));
  }

  if (lastError instanceof BytePlusClientError) throw lastError;
  throw new BytePlusClientError('BytePlus request failed', { elapsedMs: Date.now() - startedAt });
}

/** Generate text using Seed LLM or DeepSeek. */
export async function generateTextWithMetadata(
  prompt: string,
  systemPrompt?: string,
): Promise<TextGenerationResult> {
  const startedAt = Date.now();
  const { API_BASE, API_KEY, SEED_LLM_MODEL } = getConfig();

  if (!API_KEY || !API_BASE || !SEED_LLM_MODEL) {
    throw new BytePlusClientError('BytePlus live configuration is incomplete', {
      code: 'configuration',
      elapsedMs: 0,
    });
  }

  const { data, requestId } = await requestWithRetry(
    `${API_BASE}/responses`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: SEED_LLM_MODEL,
        stream: false,
        input: [
          ...(systemPrompt
            ? [
                {
                  role: 'system',
                  content: [{ type: 'input_text', text: systemPrompt }],
                },
              ]
            : []),
          {
            role: 'user',
            content: [{ type: 'input_text', text: prompt }],
          },
        ],
      }),
    },
    { startedAt },
  );

  const messageOutput = data.output?.find((item: { type?: string }) => item.type === 'message');
  const text = messageOutput?.content?.[0]?.text;
  if (typeof text !== 'string' || !text.trim()) {
    throw new BytePlusClientError('BytePlus returned an unexpected text response', {
      requestId,
      elapsedMs: Date.now() - startedAt,
    });
  }

  return { text, requestId, elapsedMs: Date.now() - startedAt };
}

export async function generateText(prompt: string, systemPrompt?: string): Promise<string> {
  return (await generateTextWithMetadata(prompt, systemPrompt)).text;
}

/** Generate an image using Seedream. */
export async function generateImageFromPromptWithMetadata(
  prompt: string,
  options?: {
    size?: '2k' | '3k' | '4k';
    watermark?: boolean;
    referenceImageUrl?: string;
  },
): Promise<ImageGenerationResult> {
  const startedAt = Date.now();
  const { API_BASE, API_KEY, SEEDREAM_MODEL } = getConfig();

  if (!API_KEY || !API_BASE || !SEEDREAM_MODEL) {
    throw new BytePlusClientError('BytePlus live configuration is incomplete', {
      code: 'configuration',
      elapsedMs: 0,
    });
  }

  const { data, requestId } = await requestWithRetry(
    `${API_BASE}/images/generations`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: SEEDREAM_MODEL,
        prompt,
        ...(options?.referenceImageUrl ? { image: options.referenceImageUrl } : {}),
        response_format: 'url',
        size: options?.size || '2k',
        stream: false,
        watermark: options?.watermark ?? false,
      }),
    },
    { startedAt },
  );

  const imageUrl = data.data?.[0]?.url;
  if (typeof imageUrl !== 'string' || imageUrl.length < 10) {
    throw new BytePlusClientError('BytePlus returned no image URL', {
      requestId,
      elapsedMs: Date.now() - startedAt,
    });
  }

  return { imageUrl, requestId, elapsedMs: Date.now() - startedAt };
}

export async function generateImageFromPrompt(
  prompt: string,
  options?: {
    size?: '2k' | '3k' | '4k';
    watermark?: boolean;
    referenceImageUrl?: string;
  },
): Promise<string> {
  return (await generateImageFromPromptWithMetadata(prompt, options)).imageUrl;
}

/** Capability-approved Seedance create boundary. Callers can only submit a stored planned scene. */
export async function createSeedanceTask(scene: PlannedSceneInput, dispatch: SeedanceDispatchContract): Promise<{ taskId: string; requestId?: string }> {
  const startedAt = Date.now();
  const { API_BASE, API_KEY } = getConfig();
  const { capability, execution, admission, plan } = dispatch;
  if (!API_KEY || !API_BASE) throw new BytePlusClientError('BytePlus live configuration is incomplete', { code: 'configuration' });
  if (!admission.admitted || execution.verificationStatus !== 'verified' || execution.revision !== plan.executionRevision || capability.revision !== plan.capabilityRevision || !plan.scenes.some((candidate) => candidate.sceneId === scene.sceneId) || !capabilityEvidenceApproved(capability) || process.env.SEEDREEL_ALLOW_VERIFIED_PROVIDER_DISPATCH !== 'true') throw new BytePlusClientError('Seedance dispatch admission is not approved', { code: 'configuration' });
  const encoded = encodeSeedanceScene(scene, capability);
  const { data, requestId } = await requestWithRetry(`${API_BASE}/contents/generations/tasks`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}`, ...(scene.idempotencyKey ? { 'X-Idempotency-Key': scene.idempotencyKey } : {}) }, body: JSON.stringify(encoded) }, { deadlineMs: capability.execution.perTaskDeadlineSeconds * 1000, startedAt });
  const taskId = data.id || data.task_id;
  if (typeof taskId !== 'string' || !taskId || taskId.length > 256) throw new BytePlusClientError('BytePlus returned no video task ID', { requestId, elapsedMs: Date.now() - startedAt });
  return { taskId, requestId };
}

/** Capability-approved status boundary; decoder identity is checked before any provider call. */
export async function pollSeedanceTask(taskId: string, dispatch: SeedanceDispatchContract): Promise<VideoGenerationResult> {
  const { capability, execution, admission, plan } = dispatch;
  assertSeedanceDecoder(capability);
  if (!admission.admitted || execution.verificationStatus !== 'verified' || execution.revision !== plan.executionRevision || capability.revision !== plan.capabilityRevision || !capabilityEvidenceApproved(capability) || process.env.SEEDREEL_ALLOW_VERIFIED_PROVIDER_DISPATCH !== 'true') throw new BytePlusClientError('Seedance dispatch admission is not approved', { code: 'configuration' });
  if (!/^[A-Za-z0-9._:-]{1,256}$/.test(taskId)) throw new BytePlusClientError('BytePlus task ID is invalid', { code: 'provider' });
  const startedAt = Date.now();
  const { API_BASE, API_KEY } = getConfig();
  if (!API_KEY || !API_BASE) throw new BytePlusClientError('BytePlus live configuration is incomplete', { code: 'configuration' });
  const deadlineMs = capability.execution.perTaskDeadlineSeconds * 1000;
  let pollDelayMs = 1_000;
  let lastRequestId: string | undefined;
  while (Date.now() - startedAt < deadlineMs) {
    const result = await requestWithRetry(`${API_BASE}/contents/generations/tasks/${encodeURIComponent(taskId)}`, { headers: { Authorization: `Bearer ${API_KEY}` } }, { deadlineMs, startedAt });
    lastRequestId = result.requestId || lastRequestId;
    const data = result.data;
    const videoUrl = data.output?.url || data.output?.video_url || data.content?.video_url;
    if ((data.status === 'completed' || data.status === 'succeeded') && typeof videoUrl === 'string' && videoUrl.startsWith('https://')) return { videoUrl, taskId, requestId: lastRequestId, elapsedMs: Date.now() - startedAt };
    if (data.status === 'failed' || data.status === 'cancelled' || data.status === 'canceled') throw new BytePlusClientError('BytePlus video task failed', { code: 'terminal', requestId: lastRequestId, taskId, elapsedMs: Date.now() - startedAt });
    await wait(Math.min(pollDelayMs, Math.max(0, deadlineMs - (Date.now() - startedAt))));
    pollDelayMs = Math.min(Math.round(pollDelayMs * 1.5), 5_000);
  }
  throw new BytePlusClientError('BytePlus video task timed out', { code: 'timeout', taskId, requestId: lastRequestId, elapsedMs: Date.now() - startedAt });
}

export interface LiveSeedanceTaskResult {
  taskId: string;
  requestId?: string;
  elapsedMs: number;
}

export interface LiveSeedanceStatusResult {
  taskId: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  videoUrl?: string;
  requestId?: string;
  error?: 'provider_task_failed';
  elapsedMs: number;
}

/** Direct, explicitly gated live-demo create boundary. */
export async function createLiveSeedanceTask(input: {
  prompt: string;
  imageUrl: string;
  duration: 5 | 10 | 15 | 20 | 30 | 60;
  resolution: string;
}): Promise<LiveSeedanceTaskResult> {
  const startedAt = Date.now();
  const { API_BASE, API_KEY, SEEDANCE_MODEL } = getConfig();
  if (!API_KEY || !API_BASE || !SEEDANCE_MODEL) throw new BytePlusClientError('BytePlus live configuration is incomplete', { code: 'configuration' });
  const { data, requestId } = await requestWithRetry(`${API_BASE}/contents/generations/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify({ model: SEEDANCE_MODEL, content: [{ type: 'text', text: input.prompt }, { type: 'image', image: { url: input.imageUrl } }], duration: input.duration, resolution: input.resolution }),
  }, { deadlineMs: 30_000, startedAt });
  const taskId = data.id || data.task_id;
  if (typeof taskId !== 'string' || !/^[A-Za-z0-9._:-]{1,256}$/.test(taskId)) throw new BytePlusClientError('BytePlus returned no video task ID', { requestId, elapsedMs: Date.now() - startedAt });
  return { taskId, requestId, elapsedMs: Date.now() - startedAt };
}

/** Read one live-demo task status. Polling remains server-side at the provider boundary. */
export async function readLiveSeedanceTask(taskId: string): Promise<LiveSeedanceStatusResult> {
  if (!/^[A-Za-z0-9._:-]{1,256}$/.test(taskId)) throw new BytePlusClientError('BytePlus task ID is invalid', { code: 'provider' });
  const startedAt = Date.now();
  const { API_BASE, API_KEY } = getConfig();
  if (!API_KEY || !API_BASE) throw new BytePlusClientError('BytePlus live configuration is incomplete', { code: 'configuration' });
  const { data, requestId } = await requestWithRetry(`${API_BASE}/contents/generations/tasks/${encodeURIComponent(taskId)}`, { headers: { Authorization: `Bearer ${API_KEY}` } }, { deadlineMs: 30_000, startedAt });
  const rawStatus = String(data.status || data.task_status || '').toLowerCase();
  const status: LiveSeedanceStatusResult['status'] = rawStatus === 'completed' || rawStatus === 'succeeded' || rawStatus === 'success' ? 'succeeded' : rawStatus === 'failed' ? 'failed' : rawStatus === 'cancelled' || rawStatus === 'canceled' ? 'cancelled' : rawStatus === 'running' || rawStatus === 'processing' ? 'running' : 'queued';
  const videoUrl = data.output?.url || data.output?.video_url || data.content?.video_url;
  return { taskId, status, ...(typeof videoUrl === 'string' ? { videoUrl } : {}), ...(status === 'failed' || status === 'cancelled' ? { error: 'provider_task_failed' as const } : {}), requestId, elapsedMs: Date.now() - startedAt };
}

export async function generateVideoFromImage(): Promise<never> {
  throw new BytePlusClientError('Unplanned video generation is disabled; use a capability-approved scene plan.', { code: 'configuration' });
}

/** Test API connectivity for server-side diagnostics only. */
export async function testConnection(): Promise<{ text: boolean; image: boolean; video: boolean }> {
  const results = { text: false, image: false, video: false };

  try {
    await generateText('Say "hello" in one word.');
    results.text = true;
  } catch {
    // Keep diagnostics server-side and do not expose provider details.
  }

  try {
    await generateImageFromPrompt('A simple red circle on white background', { size: '2k' });
    results.image = true;
  } catch {
    // Keep diagnostics server-side and do not expose provider details.
  }

  return results;
}
