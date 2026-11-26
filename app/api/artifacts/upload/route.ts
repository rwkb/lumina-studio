import { NextRequest, NextResponse } from 'next/server';
import { isAdapterError } from '@/lib/platform/adapters';
import { getPlatformConfig } from '@/lib/platform/config';
import { getPlatformAdapter } from '@/lib/platform';
import { boundedNumber, boundedString, errorResponse, readBoundedJson } from '@/lib/platform/http';
import type { ArtifactKind } from '@/lib/platform/contracts';

const ARTIFACT_KINDS: ArtifactKind[] = ['source-image', 'keyframe', 'video', 'poster', 'manifest'];

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();
  try {
    const body = await readBoundedJson(request);
    const kind = boundedString(body.kind, 32) as ArtifactKind | undefined;
    const contentType = boundedString(body.contentType, 96);
    const byteSize = boundedNumber(body.byteSize, 250 * 1024 * 1024);
    if (!kind || !ARTIFACT_KINDS.includes(kind) || !contentType || !/^[\w.+-]+\/[\w.+-]+$/.test(contentType)) {
      return errorResponse(requestId, startedAt, 'Artifact kind and content type are required', 400);
    }

    const config = getPlatformConfig({ demoMode: body.demoMode === true });
    const adapter = getPlatformAdapter(config);
    const result = await adapter.createArtifact({
      artifactId: boundedString(body.artifactId, 128),
      projectId: boundedString(body.projectId, 128),
      jobId: boundedString(body.jobId, 128),
      kind,
      contentType,
      byteSize,
      filename: boundedString(body.filename, 128),
    });
    return NextResponse.json({ ...result, requestId, elapsedMs: Date.now() - startedAt });
  } catch (error) {
    if (isAdapterError(error)) return errorResponse(requestId, startedAt, error.publicMessage, error.statusCode);
    return errorResponse(requestId, startedAt, 'Artifact upload request is invalid', 400);
  }
}
