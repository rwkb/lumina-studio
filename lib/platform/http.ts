import { NextResponse } from 'next/server';
import type { ZodSchema } from 'zod';
import type { PlatformMode, PlatformSource } from './contracts';

export const MAX_PLATFORM_BODY_BYTES = 512 * 1024;
export class BoundedBodyError extends Error {
  readonly code = 'invalid_body' as const;
  constructor(message: string) { super(message); this.name = 'BoundedBodyError'; }
}

export function isBoundedBodyError(error: unknown): error is BoundedBodyError { return error instanceof BoundedBodyError; }

export async function readBoundedBytes(stream: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<Uint8Array> {
  if (!stream) return new Uint8Array();
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      const chunk = result.value;
      total += chunk.byteLength;
      if (total > maxBytes) throw new Error('bounded_read_exceeded');
      chunks.push(chunk);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

export async function readBoundedJson(request: Request): Promise<Record<string, unknown>> {
  let bytes: Uint8Array;
  try {
    bytes = await readBoundedBytes(request.body, MAX_PLATFORM_BODY_BYTES);
  } catch (error) {
    if (error instanceof Error && error.message === 'bounded_read_exceeded') throw new BoundedBodyError('Request body is too large');
    throw error;
  }
  let value: unknown;
  try { value = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new BoundedBodyError('Request body must be valid JSON'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BoundedBodyError('Request body must be an object');
  return value as Record<string, unknown>;
}

export async function parseRouteBody<T>(request: Request, schema: ZodSchema<T>): Promise<{ body?: T; error?: string }> {
  try {
    const raw = await readBoundedJson(request);
    const parsed = schema.safeParse(raw);
    return parsed.success ? { body: parsed.data } : { error: 'Request body contains invalid fields' };
  } catch (error) { return { error: error instanceof Error ? error.message : 'Request body is invalid' }; }
}

function publicSource(mode: PlatformMode | PlatformSource): 'byteplus' | 'fallback' { return mode === 'byteplus' ? 'byteplus' : 'fallback'; }
export function publicErrorResponse(requestId: string, startedAt: number, code: string, message: string, status: number, platformMode: PlatformMode, metadata?: Record<string, unknown>): NextResponse {
  const source = publicSource(platformMode);
  return NextResponse.json({ source, platformMode, status: 'error', error: { code, message }, errorMessage: message, requestId, elapsedMs: Date.now() - startedAt, metadata: { recoverable: status < 500 || status === 503, ...metadata } }, { status });
}
export function errorResponse(requestId: string, startedAt: number, error: string, status: number, source: PlatformSource, code = status === 400 ? 'invalid_body' : 'generation_failed'): NextResponse {
  return publicErrorResponse(requestId, startedAt, code, error, status, source);
}
export function boundedString(value: unknown, maxLength: number): string | undefined { return typeof value === 'string' && value.trim().length > 0 && Array.from(value.trim()).length <= maxLength ? value.trim() : undefined; }
export function boundedNumber(value: unknown, max: number): number | undefined { return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : undefined; }
