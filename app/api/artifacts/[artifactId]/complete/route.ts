import { NextRequest, NextResponse } from 'next/server';
import { isAdapterError } from '@/lib/platform/adapters';
import { getPlatformConfig } from '@/lib/platform/config';
import { getPlatformAdapter } from '@/lib/platform';
import { errorResponse, readBoundedJson } from '@/lib/platform/http';

export async function POST(
  request: NextRequest,
  { params }: { params: { artifactId: string } },
) {
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();
  const config = getPlatformConfig();
  const artifactId = params.artifactId;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(artifactId)) {
    return errorResponse(requestId, startedAt, 'Artifact ID is invalid', 400, config.mode);
  }

  try {
    const body = await readBoundedJson(request);
    if (body.outcome !== 'failed' && body.outcome !== 'ready') return errorResponse(requestId, startedAt, 'Artifact outcome is invalid', 400, config.mode);
    const outcome = body.outcome;
    const adapter = getPlatformAdapter(config);
    if (!adapter.completeArtifact) {
      return errorResponse(requestId, startedAt, 'Artifact completion is unavailable', 404, config.mode);
    }
    const attestation = outcome === 'ready'
      ? adapter.attestArtifact ? await adapter.attestArtifact({ artifactId, requestId }) : undefined
      : undefined;
    if (outcome === 'ready' && !attestation) return errorResponse(requestId, startedAt, 'Artifact attestation is unavailable', 409, config.mode);
    const artifact = await adapter.completeArtifact({ artifactId, requestId, outcome, ...(attestation ? { attestation } : {}) });
    return NextResponse.json({
      source: config.mode,
      status: 'success',
      requestId,
      elapsedMs: Date.now() - startedAt,
      artifact,
    });
  } catch (error) {
    if (isAdapterError(error)) return errorResponse(requestId, startedAt, error.publicMessage, error.statusCode, config.mode);
    return errorResponse(requestId, startedAt, 'Artifact completion request is invalid', 400, config.mode);
  }
}
