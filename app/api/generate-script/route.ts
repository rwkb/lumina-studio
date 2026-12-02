/** API route for script generation. */
import { NextRequest, NextResponse } from 'next/server';
import { generateScript } from '@/lib/wizard/api/script-generation';
import { getPlatformConfig, isConfiguredBytePlus } from '@/lib/platform/config';
import { publicErrorResponse, readBoundedJson, isBoundedBodyError } from '@/lib/platform/http';
import { resolveSelection } from '@/lib/selection/contract';
import { selectionGate } from '@/lib/selection/gates';
import { scriptRequestSchema, selectionFields } from '@/lib/selection/request-schemas';
import type { ProductDraft } from '@/lib/wizard/types';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const startedAt = Date.now(); const requestId = crypto.randomUUID(); let config = getPlatformConfig(); let configured = config.mode === 'byteplus';
  try {
    const raw = await readBoundedJson(request); const parsed = scriptRequestSchema.safeParse(raw);
    if (!parsed.success) return publicErrorResponse(requestId, startedAt, 'invalid_selection', 'The selected video settings are invalid.', 400, config.mode);
    const { product, variant, demoMode, liveDemo } = parsed.data;
    const selection = resolveSelection(selectionFields(product));
    config = getPlatformConfig({ demoMode, liveDemo }); configured = config.mode === 'byteplus';
    if (liveDemo && !config.liveDemo) return publicErrorResponse(requestId, startedAt, 'live_demo_unavailable', 'Live demo mode is not enabled for this preview.', 503, config.mode);
    const gate = config.liveDemo ? undefined : selectionGate(selection, config.mode, 'script');
    if (gate) return publicErrorResponse(requestId, startedAt, gate.code, gate.message, gate.status, config.mode);
    if (configured && (!isConfiguredBytePlus(config) || !process.env.ARK_API_KEY)) return publicErrorResponse(requestId, startedAt, 'provider_capability_unverified', config.configurationError || 'Configured script generation is unavailable.', 503, config.mode);
    const script = await generateScript(product as ProductDraft, variant, { demoMode: demoMode || config.mode !== 'byteplus', failClosed: configured, liveDemo: config.liveDemo });
    const elapsedMs = Date.now() - startedAt; const providerRequestId = script.requestId;
    return NextResponse.json({ success: script.source === 'byteplus', script: { ...script, requestId, ...(providerRequestId ? { providerRequestId } : {}), elapsedMs }, source: script.source, platformMode: config.mode, status: script.status, error: script.error, liveDemo: config.liveDemo, requestId, ...(providerRequestId ? { providerRequestId } : {}), elapsedMs, metadata: { source: script.source, platformMode: config.mode, status: script.status, fulfillment: script.fulfillment, tts: script.tts, error: script.error, liveDemo: config.liveDemo, requestId, ...(providerRequestId ? { providerRequestId } : {}), elapsedMs } });
  } catch (error) {
    if (isBoundedBodyError(error)) return publicErrorResponse(requestId, startedAt, 'invalid_body', error.message, 400, config.mode);
    return publicErrorResponse(requestId, startedAt, configured ? 'generation_failed' : 'fallback_unavailable', configured ? 'Configured script generation failed.' : 'Failed to generate script.', configured ? 503 : 500, config.mode);
  }
}
export async function GET() { return NextResponse.json({ status: 'ok', message: 'Script generation endpoint is ready' }); }
