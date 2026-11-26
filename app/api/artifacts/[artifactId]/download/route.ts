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
  const artifactId = params.artifactId;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(artifactId)) {
    return errorResponse(requestId, startedAt, 'Artifact ID is invalid', 400);
  }

  try {
    const config = getPlatformConfig();
    const adapter = getPlatformAdapter(config);
    const delivery = await adapter.getArtifact(artifactId, requestId);
    if (!delivery || !delivery.downloadUrl || !isArtifactUrlAllowed(delivery.downloadUrl, config)) {
      return errorResponse(requestId, startedAt, 'Artifact is not ready', 404);
    }
    return NextResponse.json({
      source: config.mode,
      status: 'success',
      requestId,
      elapsedMs: Date.now() - startedAt,
      artifactId,
      downloadUrl: delivery.downloadUrl,
      expiresAt: delivery.expiresAt,
      metadata: { adapter: config.mode, signed: config.mode === 'byteplus' },
    });
  } catch (error) {
    if (isAdapterError(error)) return errorResponse(requestId, startedAt, error.publicMessage, error.statusCode);
    return errorResponse(requestId, startedAt, 'Artifact delivery is unavailable', 503);
  }
}
