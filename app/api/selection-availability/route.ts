import { NextRequest, NextResponse } from 'next/server';
import { buildSelectionAvailability } from '@/lib/selection/availability';
import { getPlatformConfig } from '@/lib/platform/config';
import { loadExecutionCapabilities } from '@/lib/platform/execution-capabilities';
import { loadSeedanceCapabilities, capabilityEvidenceApproved } from '@/lib/provider/seedance-capabilities';
import { publicErrorResponse } from '@/lib/platform/http';
export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest) {
  const startedAt = Date.now(); const requestId = crypto.randomUUID(); const params = request.nextUrl.searchParams;
  const keys = Array.from(params.keys());
  const requestedDemoMode = params.get('demoMode') === 'true';
  const config = getPlatformConfig({ demoMode: requestedDemoMode });
  const invalidQuery = keys.some((key) => key !== 'demoMode') || keys.filter((key) => key === 'demoMode').length > 1 || (params.has('demoMode') && params.get('demoMode') !== 'true');
  if (invalidQuery) return publicErrorResponse(requestId, startedAt, 'invalid_body', 'The availability query is invalid.', 400, config.mode);
  const demoMode = requestedDemoMode;
  const provider = config.mode === 'byteplus' ? await loadSeedanceCapabilities() : undefined;
  const execution = config.mode === 'byteplus' ? await loadExecutionCapabilities() : undefined;
  const dispatchApproved = process.env.SEEDREEL_ALLOW_VERIFIED_PROVIDER_DISPATCH === 'true' && Boolean(provider?.manifest && capabilityEvidenceApproved(provider.manifest));
  const response = NextResponse.json(buildSelectionAvailability(config.mode, provider?.manifest, execution?.manifest, dispatchApproved), { status: 200, headers: { 'Cache-Control': 'private, no-store' } });
  response.headers.set('X-Request-Id', requestId);
  return response;
}
