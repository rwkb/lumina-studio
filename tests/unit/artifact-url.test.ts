import { describe, expect, it } from 'vitest';
import { artifactApplicationUrl } from '@/lib/wizard/artifact-url';

describe('scoped application artifact URLs', () => {
  it('includes project scope and optional job scope without signed credentials', () => {
    expect(artifactApplicationUrl('artifact-video', 'project-1', 'job-1')).toBe(
      '/api/artifacts/artifact-video/download?projectId=project-1&jobId=job-1',
    );
    expect(artifactApplicationUrl('artifact-source', 'project-1')).toBe(
      '/api/artifacts/artifact-source/download?projectId=project-1',
    );
  });

  it('rejects missing or malformed ownership identifiers', () => {
    expect(artifactApplicationUrl('artifact-video', undefined, 'job-1')).toBeUndefined();
    expect(artifactApplicationUrl('artifact/video', 'project-1')).toBeUndefined();
    expect(artifactApplicationUrl('artifact-video', 'project-1', 'job/1')).toBeUndefined();
  });
});
