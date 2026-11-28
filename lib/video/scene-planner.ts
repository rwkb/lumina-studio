import { createHash } from 'node:crypto';
import type { SeedanceCapabilityManifest } from '@/lib/provider/seedance-capabilities';
import type { Selection } from '@/lib/selection/contract';

export const XFADE_SECONDS = 0.25 as const;
export const MAX_SCENES_HARD_LIMIT = 12 as const;
export interface PlannedScene {
  sceneId: string;
  sourceKeyframeId: string;
  requestedDurationSeconds: number;
  trimSeconds: number;
  startSeconds: number;
  endSeconds: number;
  transition: { type: 'xfade'; durationSeconds: 0.25 };
  providerIdempotencyKey?: string;
}
export interface ScenePlan {
  planId: string;
  planHash: string;
  targetDurationSeconds: 15 | 30 | 60;
  transitionSeconds: 0.25;
  scenes: PlannedScene[];
  output: { aspectRatio: string; width: number; height: number; providerResolution: string };
  capabilityRevision: string;
  executionRevision?: string;
  contractVersion: string;
}
export interface ScenePlannerInput {
  selection: Selection;
  keyframeIds: string[];
  capability: SeedanceCapabilityManifest;
  approvedProductMaxScenes?: number;
  decision001Approved?: boolean;
  output?: ScenePlan['output'];
}
export type ScenePlanResult = { ok: true; plan: ScenePlan } | { ok: false; code: 'decision_required' | 'selection_unavailable' | 'provider_capability_unverified'; reason: string };

const ms = (value: number): number => Math.round(value * 1000);
const seconds = (value: number): number => ms(value) / 1000;
function balancedSources(keyframes: string[], count: number): string[] {
  const base = Math.floor(count / keyframes.length);
  let remainder = count % keyframes.length;
  return keyframes.flatMap((id) => { const amount = base + (remainder-- > 0 ? 1 : 0); return Array.from({ length: amount }, () => id); });
}
function compareVectors(a: number[], b: number[]): number { for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return a[i] - b[i]; return 0; }
function chooseDurations(values: number[], count: number, requiredMs: number): number[] | undefined {
  const options = values.map(ms).filter((value) => value >= 1000).sort((a, b) => a - b);
  const states = new Map<number, number[]>(); states.set(0, []);
  for (let index = 0; index < count; index += 1) {
    const next = new Map<number, number[]>();
    states.forEach((vector, sum) => { options.forEach((value) => {
      const candidate = [...vector, value]; const previous = next.get(sum + value);
      if (!previous || compareVectors(candidate, previous) < 0) next.set(sum + value, candidate);
    }); });
    states.clear(); next.forEach((vector, sum) => states.set(sum, vector));
  }
  const candidates: Array<[number, number[]]> = []; states.forEach((vector, sum) => { if (sum >= requiredMs && sum - vector.length * 1000 >= 0) candidates.push([sum, vector]); });
  candidates.sort((a, b) => (a[0] - requiredMs) - (b[0] - requiredMs) || Math.max(...b[1]) - Math.min(...b[1]) - (Math.max(...a[1]) - Math.min(...a[1])) || compareVectors(a[1], b[1]));
  return candidates[0]?.[1];
}
function stableId(prefix: string, value: unknown): string { return `${prefix}-${createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24)}`; }

export function planScenes(input: ScenePlannerInput): ScenePlanResult {
  const { selection, capability, keyframeIds } = input;
  if (keyframeIds.length < 2 || keyframeIds.length > 4 || new Set(keyframeIds).size !== keyframeIds.length) return { ok: false, code: 'selection_unavailable', reason: 'two to four ordered keyframes are required' };
  if (selection.duration === '60s' && input.decision001Approved !== true) return { ok: false, code: 'decision_required', reason: '60-second scene policy is unresolved' };
  if (!capability || capability.verificationStatus !== 'verified' || Date.parse(capability.expiresAt) <= Date.now()) return { ok: false, code: 'provider_capability_unverified', reason: 'provider capability evidence is unavailable' };
  const maxScenes = Math.min(MAX_SCENES_HARD_LIMIT, capability.maxScenes, input.approvedProductMaxScenes || 0);
  if (maxScenes < keyframeIds.length) return { ok: false, code: 'selection_unavailable', reason: 'the selected scene count is not executable' };
  const target = selection.durationSeconds;
  const output = input.output || capability.outputs[0];
  if (!output || !capability.outputs.some((candidate) => candidate.aspectRatio === output.aspectRatio && candidate.width === output.width && candidate.height === output.height && candidate.providerResolution === output.providerResolution)) return { ok: false, code: 'selection_unavailable', reason: 'no exact provider output is available' };
  let best: { scenes: PlannedScene[]; score: [number, number, number, number[]] } | undefined;
  for (let count = keyframeIds.length; count <= maxScenes; count += 1) {
    const required = ms(target + XFADE_SECONDS * (count - 1));
    const requested = chooseDurations(capability.duration.acceptedValues, count, required);
    if (!requested) continue;
    let excess = requested.reduce((sum, value) => sum + value, 0) - required;
    const trims = requested.map(() => 0);
    const indexes = requested.map((_, index) => index).sort((a, b) => requested[b] - requested[a] || b - a); indexes.forEach((index) => { const room = requested[index] - 1000; const trim = Math.min(room, excess); trims[index] = trim; excess -= trim; });
    if (excess > 0) continue;
    const sources = balancedSources(keyframeIds, count); const scenes: PlannedScene[] = []; let cursor = 0;
    for (let index = 0; index < count; index += 1) {
      const effective = requested[index] - trims[index];
      const start = index === 0 ? 0 : cursor - ms(XFADE_SECONDS);
      const end = start + effective;
      scenes.push({ sceneId: stableId('scene', { source: sources[index], requested: requested[index], trim: trims[index], index }), sourceKeyframeId: sources[index], requestedDurationSeconds: seconds(requested[index]), trimSeconds: seconds(trims[index]), startSeconds: seconds(start), endSeconds: seconds(end), transition: { type: 'xfade', durationSeconds: XFADE_SECONDS } });
      cursor = end;
    }
    const score: [number, number, number, number[]] = [requested.reduce((sum, value) => sum + value, 0) - required, count, Math.max(...requested) - Math.min(...requested), requested];
    if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && (score[1] < best.score[1] || (score[1] === best.score[1] && (score[2] < best.score[2] || (score[2] === best.score[2] && compareVectors(score[3], best.score[3]) < 0)))))) best = { scenes, score };
  }
  if (!best) return { ok: false, code: 'selection_unavailable', reason: 'the selected total duration cannot be assembled from verified clip durations' };
  const payload = { contractVersion: selection.contractVersion, capabilityRevision: capability.revision, selection, keyframeIds, scenes: best.scenes, output };
  const planHash = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  return { ok: true, plan: { planId: `plan-${planHash.slice(0, 24)}`, planHash, targetDurationSeconds: target, transitionSeconds: XFADE_SECONDS, scenes: best.scenes, output, capabilityRevision: capability.revision, contractVersion: selection.contractVersion } };
}
export const createScenePlan = planScenes;
