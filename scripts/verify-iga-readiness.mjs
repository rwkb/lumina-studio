import { readFile } from 'node:fs/promises';
const project = JSON.parse(await readFile('.iga/project.json', 'utf8'));
if (project.name !== 'seedreel-byteplus' || project.id !== 'bpgorjozwd') throw new Error('Unexpected IGA project metadata');
console.log('IGA readiness: project identity verified read-only; execution capabilities remain unknown and configured video stays blocked');
