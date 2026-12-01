import { NextRequest, NextResponse } from 'next/server';
import { isAdapterError } from '@/lib/platform/adapters';
import { isArtifactUrlAllowed } from '@/lib/platform/artifact-url-policy';
import { getPlatformConfig } from '@/lib/platform/config';
import { getPlatformAdapter } from '@/lib/platform';
import { errorResponse } from '@/lib/platform/http';

export async function GET(
  request: NextRequest,
  { params }: { params: { artifactId: string } },
) {
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();
  const config = getPlatformConfig();
  const artifactId = params.artifactId;
  const projectId = request.nextUrl.searchParams.get('projectId') || undefined;
  const jobId = request.nextUrl.searchParams.get('jobId') || undefined;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(artifactId)) {
    return errorResponse(requestId, startedAt, 'Artifact ID is invalid', 400, config.mode);
  }
  if (!projectId || !/^[A-Za-z0-9_-]{1,128}$/.test(projectId) || (jobId && !/^[A-Za-z0-9_-]{1,128}$/.test(jobId))) {
    return errorResponse(requestId, startedAt, 'Artifact ownership scope is required', 400, config.mode, 'artifact_ownership_required');
  }

  try {
    const adapter = getPlatformAdapter(config);
    const delivery = await adapter.getArtifact(artifactId, requestId, { projectId, ...(jobId ? { jobId } : {}) });
    if (!delivery || !delivery.downloadUrl || !isArtifactUrlAllowed(delivery.downloadUrl, config)) {
      return errorResponse(requestId, startedAt, 'Artifact is not ready', 404, config.mode);
    }
    return NextResponse.redirect(new URL(delivery.downloadUrl, request.url), 307);
  } catch (error) {
    if (isAdapterError(error)) return errorResponse(requestId, startedAt, error.publicMessage, error.statusCode, config.mode);
    return errorResponse(requestId, startedAt, 'Artifact delivery is unavailable', 503, config.mode);
  }
}
