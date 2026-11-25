/** API route for script generation. */

import { NextRequest, NextResponse } from 'next/server';
import { generateScript } from '@/lib/wizard/api/script-generation';
import type { ProductDraft } from '@/lib/wizard/types';

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();

  try {
    const body = await request.json();
    const { product, variant = 0, demoMode = false } = body as {
      product?: ProductDraft;
      variant?: number;
      demoMode?: boolean;
    };

    if (!product?.name || !product.description) {
      return NextResponse.json(
        { source: 'fallback', status: 'error', error: 'Product name and description are required', requestId, elapsedMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const script = await generateScript(product, variant, { demoMode });
    const elapsedMs = Date.now() - startedAt;
    const providerRequestId = script.requestId;
    const responseScript = {
      ...script,
      requestId,
      ...(providerRequestId ? { providerRequestId } : {}),
      elapsedMs,
    };
    return NextResponse.json({
      success: script.source === 'byteplus',
      script: responseScript,
      source: script.source,
      status: script.status,
      error: script.error,
      requestId,
      ...(providerRequestId ? { providerRequestId } : {}),
      elapsedMs,
      metadata: {
        source: script.source,
        status: script.status,
        error: script.error,
        requestId,
        ...(providerRequestId ? { providerRequestId } : {}),
        elapsedMs,
      },
    });
  } catch {
    return NextResponse.json(
      { source: 'fallback', status: 'error', error: 'Failed to generate script', requestId, elapsedMs: Date.now() - startedAt },
      { status: 500 },
    );
  }
}

export async function GET() {
  return NextResponse.json({ status: 'ok', message: 'Script generation endpoint is ready' });
}
