import { readFile } from 'node:fs/promises';

const required = [
  'lib/selection/contract.ts', 'lib/selection/platform-profiles.ts', 'lib/selection/style-profiles.ts', 'lib/selection/decision-gates.ts', 'lib/selection/normalize.ts',
  'lib/provider/seedance-capabilities.ts', 'lib/platform/execution-capabilities.ts', 'lib/video/scene-planner.ts', 'lib/video/execution-admission.ts', 'lib/video/assembly-plan.ts',
  'lib/platform/contracts.ts', 'lib/platform/worker/video-job.ts', 'app/api/jobs/[jobId]/resume-scenes/route.ts', 'lib/platform/media-artifacts.ts', 'lib/selection/telemetry.ts', 'app/api/selection-availability/route.ts',
];
for (const file of required) await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
const requirements = await readFile(new URL('../.kiro/specs/selection-contract-alignment/requirements.md', import.meta.url), 'utf8');
const requirementIds = [...new Set(requirements.match(/\bSEL-\d{3}\b/g) || [])].sort();
const acceptanceCriteria = [...new Set(requirements.match(/\bAC-\d{3}\b/g) || [])].sort();
if (requirementIds.length === 0 || acceptanceCriteria.length === 0) throw new Error('requirements document has no machine-readable requirement or acceptance IDs');
console.log(`selection traceability static boundary check: ${required.length} implementation boundaries present; ${requirementIds.length} SEL requirements and ${acceptanceCriteria.length} acceptance criteria discovered; runtime evidence and complete requirement mapping not established; unresolved decisions remain fail-closed; no provider calls made`);
