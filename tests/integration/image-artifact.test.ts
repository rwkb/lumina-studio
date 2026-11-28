import { describe, expect, it } from 'vitest';
import { attestImageBytes } from '@/lib/platform/media-artifacts';
import { LocalPlatformAdapter } from '@/lib/platform/local-adapters';

describe('image artifact attestation', () => {
  it('requires observed magic bytes and records a digest', () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const result = attestImageBytes(bytes, 'image/png');
    expect(result.observedContentType).toBe('image/png');
    expect(result.observedByteSize).toBe(bytes.byteLength);
    expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects spoofed content types', () => {
    expect(() => attestImageBytes(new Uint8Array([1, 2, 3]), 'image/png')).toThrow();
  });

  it('requires the requested project scope for artifact delivery', async () => {
    const adapter = new LocalPlatformAdapter({ mode: 'local' });
    const created = await adapter.createArtifact({ projectId: 'project-a', kind: 'video', contentType: 'video/mp4' });
    expect((await adapter.getArtifact(created.artifact.artifactId, 'request', { projectId: 'project-a' }))?.downloadUrl).toBe('/fallbacks/sample-video.mp4');
    expect(await adapter.getArtifact(created.artifact.artifactId, 'request', { projectId: 'project-b' })).toBeNull();
  });
});
