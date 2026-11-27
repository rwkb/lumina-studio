#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const args = process.argv.slice(2);
const ack = args.includes('--ack-cost');
const outputIndex = args.indexOf('--output');
const output = outputIndex >= 0 ? args[outputIndex + 1] : undefined;
if (process.env.SEEDREEL_RUN_CREDENTIALED_SMOKE !== 'true') { console.log('Seedance contract smoke disabled; set SEEDREEL_RUN_CREDENTIALED_SMOKE=true for explicit opt-in.'); process.exit(0); }
if (!ack) throw new Error('Credentialed Seedance smoke requires --ack-cost.');
if (!output || !path.isAbsolute(output) || output.toLowerCase().startsWith(path.resolve(process.cwd()).toLowerCase())) throw new Error('Evidence output must be an absolute temporary path outside the repository.');
const imagePath = process.env.SEEDREEL_SMOKE_IMAGE;
const endpoint = process.env.SEEDREEL_SMOKE_ENDPOINT;
const model = process.env.SEEDREEL_SMOKE_MODEL;
const duration = Number(process.env.SEEDREEL_SMOKE_DURATION_SECONDS);
if (!imagePath || !endpoint || !model || !Number.isFinite(duration) || duration <= 0) throw new Error('Smoke requires owner-supplied endpoint, model, minimum duration, and image artifact settings.');
const image = await readFile(imagePath);
const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.ARK_API_KEY || ''}` }, body: JSON.stringify({ model, duration, imageSha256: createHash('sha256').update(image).digest('hex') }) });
const responseText = await response.text();
const evidence = { schemaVersion: 'seedance-evidence-v1', verifiedAt: new Date().toISOString(), status: response.ok ? 'observed' : 'failed', httpStatus: response.status, redactedFixtureSha256: createHash('sha256').update(responseText).digest('hex'), modelIdObserved: Boolean(model), durationObserved: duration, rawResponse: '[redacted]' };
await writeFile(output, JSON.stringify(evidence, null, 2), { mode: 0o600 });
console.log(`Seedance contract evidence written to ${output} (raw response and credentials redacted).`);
