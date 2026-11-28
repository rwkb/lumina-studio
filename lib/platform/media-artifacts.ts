import { createHash } from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import type { PlatformAdapter, CreateArtifactInput } from './adapters';
import type { ArtifactDelivery, ArtifactRecord } from './contracts';
import { isArtifactUrlAllowed } from './artifact-url-policy';
import { readBoundedBytes } from './http';

export const MAX_SOURCE_IMAGE_BYTES = 10 * 1024 * 1024;

export interface TrustedMedia {
  bytes: Uint8Array;
  contentType: string;
  attestation?: ImageAttestation;
}
export interface ImageAttestation { observedContentType: 'image/jpeg' | 'image/png' | 'image/webp'; observedByteSize: number; observedMagicBytes: string; sha256: string; }
export class MediaArtifactError extends Error { readonly code: 'invalid_url' | 'unsafe_host' | 'unsupported_type' | 'too_large' | 'download_failed' | 'ownership_failed'; constructor(code: MediaArtifactError['code'], message: string) { super(message); this.name = 'MediaArtifactError'; this.code = code; } }

export function mediaArtifactPublicError(error: MediaArtifactError): { code: string; message: string; status: number } {
  const errors: Record<MediaArtifactError['code'], { code: string; message: string; status: number }> = {
    invalid_url: { code: 'artifact_invalid_url', message: 'The media URL is invalid.', status: 400 },
    unsafe_host: { code: 'artifact_unsafe_host', message: 'The media host is not approved.', status: 400 },
    unsupported_type: { code: 'artifact_unsupported_type', message: 'The media type is unsupported.', status: 400 },
    too_large: { code: 'artifact_too_large', message: 'The media exceeds the allowed size.', status: 413 },
    download_failed: { code: 'artifact_download_failed', message: 'The media could not be downloaded.', status: 502 },
    ownership_failed: { code: 'artifact_ownership_failed', message: 'The media is not owned by this job.', status: 403 },
  };
  return errors[error.code];
}
export function attestImageBytes(bytes: Uint8Array, declaredContentType?: string): ImageAttestation {
  const type = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? 'image/jpeg'
    : bytes.length >= 8 && bytes.slice(0, 8).every((value, index) => value === [137, 80, 78, 71, 13, 10, 26, 10][index]) ? 'image/png'
      : bytes.length >= 12 && new TextDecoder().decode(bytes.slice(0, 4)) === 'RIFF' && new TextDecoder().decode(bytes.slice(8, 12)) === 'WEBP' ? 'image/webp' : undefined;
  if (!type) throw new MediaArtifactError('unsupported_type', 'Image bytes are not a supported PNG, JPEG, or WEBP.');
  if (declaredContentType && declaredContentType.split(';')[0].toLowerCase() !== type) throw new MediaArtifactError('unsupported_type', 'Declared and observed image types do not match.');
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_SOURCE_IMAGE_BYTES) throw new MediaArtifactError('too_large', 'Image exceeds the 10 MB limit.');
  return { observedContentType: type, observedByteSize: bytes.byteLength, observedMagicBytes: Array.from(bytes.slice(0, 16)).map((value) => value.toString(16).padStart(2, '0')).join(''), sha256: createHash('sha256').update(bytes).digest('hex') };
}

function unsafeIp(address: string): boolean {
  const ip = address.toLowerCase().replace(/^::ffff:/, '');
  if (net.isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  return ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd')
    || ip.startsWith('fe80') || ip.startsWith('ff');
}

function normalizedHosts(value: string[] | undefined): Set<string> {
  return new Set((value || []).map((item) => item.trim().toLowerCase()).filter(Boolean));
}

export async function fetchTrustedImage(
  url: string,
  options: { hostAllowlist?: string[]; maxBytes?: number } = {},
): Promise<TrustedMedia> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new MediaArtifactError('invalid_url', 'Image URL is invalid.');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new MediaArtifactError('unsafe_host', 'Image URL must use HTTPS.');
  }

  const host = parsed.hostname.toLowerCase();
  const allowlist = normalizedHosts(options.hostAllowlist);
  if (allowlist.size > 0 && !allowlist.has(host) && !allowlist.has(`${host}:${parsed.port || '443'}`)) {
    throw new MediaArtifactError('unsafe_host', 'Image host is not approved.');
  }
  if (net.isIP(host) && unsafeIp(host)) throw new MediaArtifactError('unsafe_host', 'Image host is private.');
  let records;
  try { records = await dns.lookup(host, { all: true }); } catch { throw new MediaArtifactError('unsafe_host', 'Image host could not be resolved.'); }
  if (records.length === 0 || records.some((record) => unsafeIp(record.address))) {
    throw new MediaArtifactError('unsafe_host', 'Image host is private.');
  }

  let response: Response;
  try {
    response = await fetch(parsed.toString(), {
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new MediaArtifactError('download_failed', 'Image could not be downloaded.');
  }
  if (!response.ok) throw new MediaArtifactError('download_failed', 'Image could not be downloaded.');
  const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
    throw new MediaArtifactError('unsupported_type', 'Image media type is invalid.');
  }
  const maxBytes = options.maxBytes || MAX_SOURCE_IMAGE_BYTES;
  const declared = Number(response.headers.get('content-length') || 0);
  if (response.headers.has('content-length') && (declared < 1 || declared > maxBytes)) {
    throw new MediaArtifactError('too_large', 'Image exceeded the artifact limit');
  }
  let bytes: Uint8Array;
  try {
    bytes = await readBoundedBytes(response.body, maxBytes);
  } catch (error) {
    if (error instanceof Error && error.message === 'bounded_read_exceeded') throw new MediaArtifactError('too_large', 'Image exceeded the artifact limit');
    throw new MediaArtifactError('download_failed', 'Image could not be downloaded.');
  }
  if (bytes.byteLength < 1) throw new MediaArtifactError('too_large', 'Image exceeded the artifact limit');
  const attestation = attestImageBytes(bytes, contentType);
  return { bytes, contentType: attestation.observedContentType, attestation };
}

export async function uploadArtifactBytes(
  adapter: PlatformAdapter,
  input: CreateArtifactInput,
  media: TrustedMedia,
  requestId: string,
): Promise<{ artifact: ArtifactRecord; delivery: ArtifactDelivery | null }> {
  const upload = await adapter.createArtifact({
    ...input,
    contentType: media.contentType,
    byteSize: media.bytes.byteLength,
    metadata: media.attestation ? { observedContentType: media.attestation.observedContentType, observedByteSize: media.attestation.observedByteSize, observedMagicBytes: media.attestation.observedMagicBytes, sha256: media.attestation.sha256 } : undefined,
  });
  if (!upload.uploadUrl) throw new Error('Artifact upload is unavailable');
  let response: Response;
  try {
    response = await fetch(upload.uploadUrl, {
      method: 'PUT',
      headers: upload.uploadHeaders,
      body: media.bytes,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (cause) {
    if (adapter.completeArtifact) {
      await adapter.completeArtifact({ artifactId: upload.artifact.artifactId, requestId, outcome: 'failed' }).catch(() => undefined);
    }
    throw cause instanceof Error ? cause : new Error('Artifact upload failed');
  }
  if (!response.ok) {
    if (adapter.completeArtifact) {
      await adapter.completeArtifact({ artifactId: upload.artifact.artifactId, requestId, outcome: 'failed' }).catch(() => undefined);
    }
    throw new Error('Artifact upload failed');
  }
  const completed = adapter.completeArtifact
    ? await adapter.completeArtifact({ artifactId: upload.artifact.artifactId, requestId, outcome: 'ready', attestation: media.attestation })
    : { ...upload.artifact, status: 'ready' as const };
  const delivery = await adapter.getArtifact(upload.artifact.artifactId, requestId, { projectId: input.projectId });
  if (adapter.config.mode === 'byteplus' && (completed.status !== 'ready' || !delivery?.downloadUrl || !isArtifactUrlAllowed(delivery.downloadUrl, adapter.config))) {
    throw new Error('Signed artifact delivery is unavailable');
  }
  return { artifact: { ...completed, byteSize: media.bytes.byteLength }, delivery };
}
