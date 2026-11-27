import { NextRequest, NextResponse } from 'next/server';
import { buildSelectionAvailability } from '@/lib/selection/availability';
import { getPlatformConfig } from '@/lib/platform/config';
import { publicErrorResponse } from '@/lib/platform/http';

export async function GET(request: NextRequest) {
  const startedAt = Date.now(); const requestId = crypto.randomUUID(); const params = request.nextUrl.searchParams;
  const keys = Array.from(params.keys());
  if (keys.some((key) => key !== 'demoMode') || keys.filter((key) => key === 'demoMode').length > 1 || (params.has('demoMode') && params.get('demoMode') !== 'true')) return publicErrorResponse(requestId, startedAt, 'invalid_body', 'The availability query is invalid.', 400, 'local');
  const demoMode = params.get('demoMode') === 'true'; const config = getPlatformConfig({ demoMode });
  const response = NextResponse.json(buildSelectionAvailability(config.mode), { status: 200, headers: { 'Cache-Control': 'private, no-store' } });
  response.headers.set('X-Request-Id', requestId);
  return response;
}
