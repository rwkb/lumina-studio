import { NextRequest, NextResponse } from 'next/server';
import { isAdapterError } from '@/lib/platform/adapters';
import { getPlatformConfig } from '@/lib/platform/config';
import { getPlatformAdapter } from '@/lib/platform';
import { errorResponse } from '@/lib/platform/http';

export async function GET(
  request: NextRequest,
  { params }: { params: { jobId: string } },
) {
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();
  const config = getPlatformConfig();
  const jobId = params.jobId;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(jobId)) {
    return errorResponse(requestId, startedAt, 'Job ID is invalid', 400, config.mode);
  }

  try {
    const adapter = getPlatformAdapter(config);
    const result = await adapter.getJob(jobId, requestId);
    if (!result) return errorResponse(requestId, startedAt, 'Job not found', 404, config.mode);
    return NextResponse.json({
      ...result,
      ...(result.job.result ? result.job.result : {}),
      requestId,
      elapsedMs: Date.now() - startedAt,
      statusUrl: new URL(`/api/jobs/${encodeURIComponent(jobId)}`, request.url).toString(),
      metadata: { ...(result.metadata || {}), adapter: adapter.config.mode },
    });
  } catch (error) {
    if (isAdapterError(error)) return errorResponse(requestId, startedAt, error.publicMessage, error.statusCode, config.mode);
    return errorResponse(requestId, startedAt, 'Job status is unavailable', 503, config.mode);
  }
}
