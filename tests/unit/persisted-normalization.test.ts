import { describe, expect, it } from 'vitest';
import { normalizePersistedState } from '@/lib/selection/normalize';
import type { ProductDraft } from '@/lib/wizard/types';

const current: any = { version: 1, currentStep: 1 as const, product: { imageUrl: null, imageSource: null, name: '', description: '', platform: 'TikTok', style: 'Clean Luxury', brandNotes: '', duration: '30s', language: 'English' } as ProductDraft, script: null, keyframes: [], selectedKeyframeIds: [], generatedVideos: [], demoMode: false, artifacts: [], telemetry: {} };
describe('version-1 hydration normalization', () => {
  it('keeps the persistence version and normalizes selections and IDs', () => {
    const result = normalizePersistedState({ version: 1, demoMode: 'true', currentStep: 9, product: { ...current.product, name: '  Serum  ', platform: 'unknown' }, keyframes: [{ id: 'a', label: 'Lifestyle', imageUrl: '/a.png' }, { id: 'a', label: 'Hero Close-up', imageUrl: '/b.png' }], selectedKeyframeIds: ['a'], projectId: 'bad id' }, current);
    expect(result.state.version).toBe(1); expect(result.state.demoMode).toBe(false); expect(result.state.product.platform).toBe('TikTok'); expect(result.state.selectedKeyframeIds).toEqual(['a']); expect(result.state.projectId).toBeUndefined();
  });
  it('keeps scoped application artifact references for browser rehydration', () => {
    const result = normalizePersistedState({
      ...current,
      script: { hook: 'h', body: 'b', cta: 'c', voiceover: 'v', seedancePrompt: 'p', caption: 'c', hashtags: '#x' },
      keyframes: [
        { id: 'k', label: 'Hero Close-up', imageUrl: '/api/artifacts/artifact-keyframe/download?projectId=project-1' },
        { id: 'l', label: 'Lifestyle', imageUrl: '/api/artifacts/artifact-keyframe-2/download?projectId=project-1' },
      ],
      selectedKeyframeIds: ['k', 'l'],
      generatedVideos: [{ id: 'v', title: 'Final video', platform: 'TikTok', posterUrl: '/api/artifacts/artifact-poster/download?projectId=project-1&jobId=job-1', videoUrl: '/api/artifacts/artifact-assembly/download?projectId=project-1&jobId=job-1', caption: 'c', hashtags: '#x', createdAt: '2024-01-01T00:00:00.000Z', source: 'byteplus' }],
      product: { ...current.product, imageUrl: '/api/artifacts/artifact-source/download?projectId=project-1', name: 'Product', description: 'Description' },
      projectId: 'project-1',
      jobId: 'job-1',
      telemetry: { video: { source: 'byteplus', status: 'success' } },
    }, current);
    expect(result.state.generatedVideos[0].videoUrl).toContain('/api/artifacts/artifact-assembly/download');
    expect(result.state.keyframes).toHaveLength(2);
  });

  it('strips persisted artifact URLs and stale byteplus media', () => {
    const result = normalizePersistedState({ ...current, script: { hook: 'h', body: 'b', cta: 'c', voiceover: 'v', seedancePrompt: 'p', caption: 'c', hashtags: '#x' }, artifacts: [{ artifactId: 'a', kind: 'video', url: 'https://signed.example/x?sig=secret' }], generatedVideos: [{ id: 'v', title: 'Video', platform: 'TikTok', posterUrl: '/p', videoUrl: 'https://cdn.example/x?X-Amz-Signature=secret', caption: 'c', hashtags: '#x', createdAt: '2024-01-01T00:00:00.000Z', source: 'byteplus' }] }, current);
    expect(result.state.artifacts).toEqual([]); expect(result.state.generatedVideos).toEqual([]);
  });
});
