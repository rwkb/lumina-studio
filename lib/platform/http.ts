import { NextResponse } from 'next/server';
import type { PlatformSource } from './contracts';

export const MAX_PLATFORM_BODY_BYTES = 512 * 1024;

export async function readBoundedJson(request: Request): Promise<Record<string, unknown>> {
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_PLATFORM_BODY_BYTES) throw new Error('Request body is too large');
  const value = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Request body must be an object');
  return value as Record<string, unknown>;
}

export function errorResponse(
  requestId: string,
  startedAt: number,
  error: string,
  status: number,
  source: PlatformSource,
): NextResponse {
  return NextResponse.json(
    {
      source,
      status: 'error',
      error,
      requestId,
      elapsedMs: Date.now() - startedAt,
      metadata: { public: true },
    },
    { status },
  );
}

export function boundedString(value: unknown, maxLength: number): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength ? value.trim() : undefined;
}

export function boundedNumber(value: unknown, max: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : undefined;
}
