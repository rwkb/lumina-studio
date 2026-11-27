import type { SeedanceCapabilityManifest } from '@/lib/provider/seedance-capabilities';
import type { ExecutionCapabilityManifest } from '@/lib/platform/execution-capabilities';
import type { ScenePlan } from './scene-planner';

export interface ExecutionAdmission { admitted: boolean; code?: 'selection_unavailable' | 'provider_capability_unverified'; reason?: string; concurrency: number; batches: number; estimatedWallSeconds: number; invocationSeconds: number; strategy: 'durable-batched-v1'; }
export function admitExecution(plan: ScenePlan, provider: SeedanceCapabilityManifest, execution: ExecutionCapabilityManifest): ExecutionAdmission {
  if (!provider || !execution || provider.revision !== plan.capabilityRevision || provider.verificationStatus !== 'verified' || execution.verificationStatus !== 'verified' || execution.durableContinuation !== true) return { admitted: false, code: 'provider_capability_unverified', reason: 'capability revisions or durable execution evidence do not match', concurrency: 0, batches: 0, estimatedWallSeconds: 0, invocationSeconds: 0, strategy: 'durable-batched-v1' };
  const scenes = plan.scenes.length;
  const concurrency = Math.min(scenes, provider.execution.maxConcurrentTasks);
  const batches = Math.ceil(scenes / concurrency);
  const rate = provider.execution.maxCreatesPerMinute;
  const taskDeadline = provider.execution.perTaskDeadlineSeconds;
  const ingest = execution.mediaIngestProbeSecondsPerScene;
  const checkpoint = execution.checkpointReserveSeconds;
  let estimated = execution.assemblyReserveSeconds;
  let invocation = execution.assemblyReserveSeconds + checkpoint;
  for (let batch = 0; batch < batches; batch += 1) {
    const count = Math.min(concurrency, scenes - batch * concurrency);
    const createSpan = (count - 1) * 60 / rate;
    estimated += createSpan + taskDeadline + count * ingest + checkpoint;
    invocation = Math.max(invocation, createSpan + execution.requestReserveSeconds + checkpoint, ingest + execution.requestReserveSeconds + checkpoint);
  }
  const reason = concurrency < 1 || rate < 1 || taskDeadline < 1 ? 'execution limits are invalid'
    : invocation > execution.workerDeadlineSeconds ? 'one durable invocation exceeds the worker deadline'
      : estimated > execution.maxJobWallSeconds ? 'the plan exceeds the maximum job wall time'
        : batches > 1 && execution.durableContinuation !== true ? 'durable continuation is unavailable' : undefined;
  return { admitted: !reason, ...(reason ? { code: 'selection_unavailable' as const, reason } : {}), concurrency, batches, estimatedWallSeconds: estimated, invocationSeconds: invocation, strategy: 'durable-batched-v1' };
}
export const checkExecutionAdmission = admitExecution;
