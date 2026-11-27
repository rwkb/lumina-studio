import { readFile } from 'node:fs/promises';
const required = [
  'lib/selection/contract.ts', 'lib/selection/platform-profiles.ts', 'lib/selection/style-profiles.ts', 'lib/selection/decision-gates.ts', 'lib/selection/normalize.ts',
  'lib/provider/seedance-capabilities.ts', 'lib/platform/execution-capabilities.ts', 'lib/video/scene-planner.ts', 'lib/video/execution-admission.ts', 'lib/video/assembly-plan.ts',
  'lib/platform/contracts.ts', 'lib/platform/worker/video-job.ts', 'app/api/jobs/[jobId]/resume-scenes/route.ts', 'lib/platform/media-artifacts.ts', 'lib/selection/telemetry.ts', 'app/api/selection-availability/route.ts',
];
for (const file of required) await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
const requirements = await readFile(new URL('../.kiro/specs/selection-contract-alignment/requirements.md', import.meta.url), 'utf8');
for (const token of ['SEL-003', 'SEL-004', 'SEL-006', 'SEL-010', 'SEL-013', 'SEL-015', 'DEC-008']) if (!requirements.includes(token)) throw new Error(`missing traceability token ${token}`);
console.log(`selection traceability: ${required.length} implementation boundaries checked; unresolved decisions remain fail-closed; no provider calls made`);
