import { NextResponse } from 'next/server';
import type { ZodSchema } from 'zod';
import type { PlatformMode, PlatformSource } from './contracts';

export const MAX_PLATFORM_BODY_BYTES = 512 * 1024;
export class BoundedBodyError extends Error {
  readonly code = 'invalid_body' as const;
  constructor(message: string) { super(message); this.name = 'BoundedBodyError'; }
}

export function isBoundedBodyError(error: unknown): error is BoundedBodyError { return error instanceof BoundedBodyError; }

export async function readBoundedJson(request: Request): Promise<Record<string, unknown>> {
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_PLATFORM_BODY_BYTES) throw new BoundedBodyError('Request body is too large');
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
