import { NextRequest, NextResponse } from 'next/server';
import { isAdapterError } from '@/lib/platform/adapters';
import { getPlatformConfig } from '@/lib/platform/config';
import { getPlatformAdapter } from '@/lib/platform';
import { boundedNumber, boundedString, errorResponse, readBoundedJson } from '@/lib/platform/http';
import { fetchTrustedImage, mediaArtifactPublicError, MediaArtifactError, MAX_SOURCE_IMAGE_BYTES, uploadArtifactBytes } from '@/lib/platform/media-artifacts';
import type { ArtifactKind } from '@/lib/platform/contracts';

const ARTIFACT_KINDS: ArtifactKind[] = ['source-image', 'keyframe', 'video', 'poster', 'manifest'];

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();
  let config = getPlatformConfig();
  try {
    const body = await readBoundedJson(request);
    config = getPlatformConfig({ demoMode: body.demoMode === true });
    const kind = boundedString(body.kind, 32) as ArtifactKind | undefined;
    const sourceUrl = boundedString(body.sourceUrl, 8_192);
    const contentType = boundedString(body.contentType, 96);
    const byteSize = boundedNumber(body.byteSize, 250 * 1024 * 1024);
    if (!kind || !ARTIFACT_KINDS.includes(kind)) {
      return errorResponse(requestId, startedAt, 'Artifact kind is required', 400, config.mode);
    }
    if (sourceUrl && kind !== 'source-image') {
      return errorResponse(requestId, startedAt, 'Only source images may be fetched by URL', 400, config.mode);
    }
    if (kind === 'source-image' && byteSize !== undefined && byteSize > MAX_SOURCE_IMAGE_BYTES) {
      return errorResponse(requestId, startedAt, 'Source image exceeds the 10 MB limit', 400, config.mode);
    }
    const adapter = getPlatformAdapter(config);
    if (sourceUrl && config.mode !== 'byteplus') {
      return NextResponse.json({
        source: config.mode,
        status: 'success',
        requestId,
        elapsedMs: Date.now() - startedAt,
        metadata: { localOnly: true, sourceUrlAccepted: true },
      });
    }
    if (sourceUrl) {
      const media = await fetchTrustedImage(sourceUrl);
      const published = await uploadArtifactBytes(adapter, {
        projectId: boundedString(body.projectId, 128),
        jobId: boundedString(body.jobId, 128),
        kind: 'source-image',
        contentType: media.contentType,
        byteSize: media.bytes.byteLength,
        filename: 'source-image',
      }, media, requestId);
      return NextResponse.json({
        source: config.mode,
        status: 'success',
        requestId,
        elapsedMs: Date.now() - startedAt,
        artifact: published.artifact,
        metadata: { fetchedServerSide: true, signedDeliveryValidated: true },
      });
    }
    if (!contentType || !/^[\w.+-]+\/[\w.+-]+$/.test(contentType)) {
      return errorResponse(requestId, startedAt, 'Artifact content type is required', 400, config.mode);
    }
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
    if (error instanceof MediaArtifactError) {
      const mapped = mediaArtifactPublicError(error);
      return errorResponse(requestId, startedAt, mapped.message, mapped.status, config.mode, mapped.code);
    }
    if (isAdapterError(error)) return errorResponse(requestId, startedAt, error.publicMessage, error.statusCode, config.mode);
    return errorResponse(requestId, startedAt, 'Artifact upload request is invalid', 400, config.mode);
  }
}
