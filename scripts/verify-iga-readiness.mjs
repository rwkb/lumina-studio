import { readFile } from 'node:fs/promises';

const project = JSON.parse(await readFile(new URL('../.iga/project.json', import.meta.url), 'utf8'));
if (project.projectName !== 'seedreel-byteplus' || project.projectId !== 'bpgorjozwd' || project.provider !== 'github') throw new Error('Unexpected IGA project metadata');
const report = {
  project: { name: project.projectName, id: project.projectId, provider: project.provider },
  readOnly: true,
  checkType: 'static-project-metadata-only',
  runtimeInspection: 'not-run',
  readiness: 'blocked',
  execution: { workerDeadline: 'unknown', durableContinuation: 'unknown', checkpointStorage: 'unknown', assemblyReserve: 'unknown', maxJobWall: 'unknown' },
  configuredVideo: 'blocked until verified execution evidence is supplied',
  deploymentPerformed: false,
  secretsChanged: false,
  trafficChanged: false,
};
console.log(`IGA static metadata check only: ${JSON.stringify(report)}`);
