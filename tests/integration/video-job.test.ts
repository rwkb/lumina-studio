import { describe, expect, it } from 'vitest';
import { LocalPlatformAdapter } from '@/lib/platform/local-adapters';
import type { PlatformAdapter } from '@/lib/platform/adapters';
import { runSeedReelVideoJob } from '@/lib/platform/worker/video-job';
import type { JobRecord } from '@/lib/platform/contracts';

function baseJob(): JobRecord {
  const now = new Date().toISOString();
  return { jobId: 'job-worker-fixture', type: 'video', status: 'queued', source: 'byteplus', requestId: 'request-worker-fixture', idempotencyKey: 'idempotency-worker-fixture', createdAt: now, updatedAt: now, stages: [], artifacts: [], plan: { planId: 'plan-worker-fixture', planHash: 'plan-hash-worker-fixture', capabilityRevision: 'capability-fixture', executionRevision: 'execution-fixture', transitionSeconds: 0.25, targetDurationSeconds: 15, scenes: [{ sceneId: 'scene-worker-fixture', sourceKeyframeId: 'keyframe-worker-fixture', status: 'pending', requestedDurationSeconds: 15 }] } };
}

describe('durable video worker boundaries', () => {
  it('fails closed before provider work when the immutable admission is missing', async () => {
    const adapter = { config: { mode: 'byteplus' } } as PlatformAdapter;
    const result = await runSeedReelVideoJob(adapter, baseJob(), { keyframes: [], product: { imageUrl: null, imageSource: null, name: 'Fixture', description: '', brandNotes: '', platform: 'TikTok', style: 'Clean Luxury', duration: '15s', language: 'English' }, script: { hook: '', body: '', cta: '', voiceover: '', seedancePrompt: '', caption: '', hashtags: '' }, plan: undefined, admission: undefined });
    expect(result.status).toBe('failed');
    expect(result.error?.code).toBe('provider_capability_unverified');
  });

  it('does not allow a second claim while the first scene lease is active', async () => {
    const adapter = new LocalPlatformAdapter({ mode: 'local' });
    const created = await adapter.createOrResumeJob({ type: 'video', requestId: 'request', idempotencyKey: 'idempotency' });
    const job = (await adapter.getJob(created.jobId, 'request'))?.job;
    expect(job).toBeTruthy();
    job!.plan = baseJob().plan;
    const expires = new Date(Date.now() + 30_000).toISOString();
    expect(await adapter.claimScene({ jobId: job!.jobId, sceneId: 'scene-worker-fixture', leaseOwner: 'owner-a', leaseExpiresAt: expires, idempotencyKey: 'operation-a' })).toBe(true);
    expect(await adapter.claimScene({ jobId: job!.jobId, sceneId: 'scene-worker-fixture', leaseOwner: 'owner-b', leaseExpiresAt: expires, idempotencyKey: 'operation-b' })).toBe(false);
  });
});
