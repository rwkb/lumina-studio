import { readFile } from 'node:fs/promises';
const required = ['lib/selection/contract.ts', 'lib/selection/platform-profiles.ts', 'lib/selection/style-profiles.ts', 'lib/selection/decision-gates.ts', 'lib/selection/normalize.ts', 'app/api/selection-availability/route.ts'];
for (const file of required) await readFile(file, 'utf8');
console.log(`selection traceability: ${required.length} required files present; no provider calls made`);
