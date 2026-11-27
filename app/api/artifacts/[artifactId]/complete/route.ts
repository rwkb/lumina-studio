import { NextRequest, NextResponse } from 'next/server';
import { isAdapterError } from '@/lib/platform/adapters';
import { getPlatformConfig } from '@/lib/platform/config';
import { getPlatformAdapter } from '@/lib/platform';
import { errorResponse, readBoundedJson } from '@/lib/platform/http';

function parseAttestation(value: unknown): { observedContentType: string; observedByteSize: number; observedMagicBytes: string; sha256: string } | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const item = value as Record<string, unknown>;
  if (typeof item.observedContentType !== 'string' || !/^[\w.+-]+\/[\w.+-]+$/.test(item.observedContentType) || typeof item.observedByteSize !== 'number' || !Number.isInteger(item.observedByteSize) || item.observedByteSize < 1 || item.observedByteSize > 250 * 1024 * 1024 || typeof item.observedMagicBytes !== 'string' || !/^[a-f0-9]{2,32}$/i.test(item.observedMagicBytes) || typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(item.sha256)) return undefined;
  return { observedContentType: item.observedContentType, observedByteSize: item.observedByteSize, observedMagicBytes: item.observedMagicBytes.toLowerCase(), sha256: item.sha256.toLowerCase() };
}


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
    const attestation = outcome === 'ready' ? parseAttestation(body.attestation) : undefined;
    if (outcome === 'ready' && !attestation) return errorResponse(requestId, startedAt, 'Artifact readiness requires authoritative size, type, magic-byte, and SHA-256 attestation', 400, config.mode);
    const adapter = getPlatformAdapter(config);
    if (!adapter.completeArtifact) {
      return errorResponse(requestId, startedAt, 'Artifact completion is unavailable', 404, config.mode);
    }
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
