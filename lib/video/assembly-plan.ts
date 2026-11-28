import type { ScenePlan } from './scene-planner';

export interface AssemblyInput { sceneId: string; path: string; }
export interface AssemblyPlan { planHash: string; targetDurationSeconds: number; frameRate: number; width?: number; height?: number; codec: 'h264'; pixelFormat: 'yuv420p'; transitionSeconds: 0.25; scenes: Array<{ sceneId: string; path: string; trimStartSeconds: number; trimEndSeconds: number; startSeconds: number; endSeconds: number }>; }
export function buildAssemblyPlan(plan: ScenePlan, inputs: AssemblyInput[], frameRate: number): AssemblyPlan {
  const byId = new Map(inputs.map((input) => [input.sceneId, input]));
  return { planHash: plan.planHash, targetDurationSeconds: plan.targetDurationSeconds, frameRate, codec: 'h264', pixelFormat: 'yuv420p', transitionSeconds: 0.25, scenes: plan.scenes.map((scene) => ({ sceneId: scene.sceneId, path: byId.get(scene.sceneId)?.path || '', trimStartSeconds: 0, trimEndSeconds: scene.trimSeconds, startSeconds: scene.startSeconds, endSeconds: scene.endSeconds })) };
}
export const createAssemblyPlan = buildAssemblyPlan;
export function buildXfadeFilter(plan: AssemblyPlan): string {
  if (plan.scenes.length === 0 || plan.scenes.some((scene) => !scene.path)) throw new Error('assembly_scene_missing');
  const inputs = plan.scenes.map((_, index) => `[${index}:v]`).join('');
  if (plan.scenes.length === 1) return `${inputs}[vout]trim=duration=${plan.targetDurationSeconds.toFixed(3)},setpts=PTS-STARTPTS[vout]`;
  const trims = plan.scenes.map((scene, index) => `[${index}:v]trim=start=${scene.trimStartSeconds.toFixed(3)}:end=${(scene.endSeconds - scene.startSeconds).toFixed(3)},setpts=PTS-STARTPTS[v${index}]`).join(';');
  let current = 'v0'; let offset = plan.scenes[0].endSeconds - plan.scenes[0].startSeconds - plan.transitionSeconds;
  const filters = [trims];
  for (let index = 1; index < plan.scenes.length; index += 1) { const next = `v${index}`; const output = index === plan.scenes.length - 1 ? 'vout' : `xf${index}`; filters.push(`[${current}][${next}]xfade=transition=fade:duration=${plan.transitionSeconds.toFixed(3)}:offset=${offset.toFixed(3)}[${output}]`); current = output; offset += plan.scenes[index].endSeconds - plan.scenes[index].startSeconds - plan.transitionSeconds; }
  filters.push(`[${current}]trim=duration=${plan.targetDurationSeconds.toFixed(3)},setpts=PTS-STARTPTS[vout]`);
  return filters.join(';');
}
export function durationTolerance(frameRate: number): number { return Math.max(0.1, 1 / frameRate); }
export function isWithinDurationTolerance(actualSeconds: number, targetSeconds: number, frameRate: number): boolean { return Math.abs(actualSeconds - targetSeconds) <= durationTolerance(frameRate); }
export const withinDurationTolerance = isWithinDurationTolerance;
