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
const repository = path.resolve(process.cwd());
if (!output || !path.isAbsolute(output) || path.resolve(output).toLowerCase().startsWith(repository.toLowerCase())) throw new Error('Evidence output must be an absolute temporary path outside the repository.');
const imagePath = process.env.SEEDREEL_SMOKE_IMAGE;
const endpoint = process.env.SEEDREEL_SMOKE_ENDPOINT;
const model = process.env.SEEDREEL_SMOKE_MODEL;
const duration = Number(process.env.SEEDREEL_SMOKE_DURATION_SECONDS);
const minimumAcceptedDuration = Number(process.env.SEEDREEL_SMOKE_MIN_ACCEPTED_DURATION_SECONDS);
const apiKey = process.env.ARK_API_KEY;
if (!imagePath || !endpoint || !model || !apiKey || !Number.isFinite(duration) || !Number.isFinite(minimumAcceptedDuration) || minimumAcceptedDuration <= 0) throw new Error('Smoke requires owner-supplied endpoint, model, minimum duration, image artifact, and credentials.');
if (duration !== minimumAcceptedDuration) throw new Error('Smoke duration must equal the owner-approved minimum accepted duration.');
const parsedEndpoint = new URL(endpoint);
if (parsedEndpoint.protocol !== 'https:') throw new Error('Smoke endpoint must use HTTPS.');
const image = await readFile(imagePath);
const imageSha256 = createHash('sha256').update(image).digest('hex');
const contentType = process.env.SEEDREEL_SMOKE_IMAGE_CONTENT_TYPE || 'image/jpeg';
const payload = { model, duration, content: [{ type: 'image', image: { data: `data:${contentType};base64,${image.toString('base64')}` } }] };
const createResponse = await fetch(parsedEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` }, body: JSON.stringify(payload) });
const createText = await createResponse.text();
let created;
try { created = JSON.parse(createText); } catch { throw new Error('Smoke create response was not JSON; no evidence was written.'); }
if (!createResponse.ok) throw new Error(`Smoke create request failed with status ${createResponse.status}; no evidence was written.`);
const taskId = created.id || created.task_id;
if (typeof taskId !== 'string' || taskId.length < 1 || taskId.length > 256) throw new Error('Smoke create response did not contain a task ID; no evidence was written.');
const statusTemplate = process.env.SEEDREEL_SMOKE_STATUS_ENDPOINT_TEMPLATE || `${parsedEndpoint.origin}${parsedEndpoint.pathname.replace(/\/$/, '')}/{taskId}`;
const deadline = Date.now() + Math.min(Math.max(Number(process.env.SEEDREEL_SMOKE_TIMEOUT_SECONDS) || 300, 30), 900) * 1000;
let terminal;
while (Date.now() < deadline) {
  const statusUrl = statusTemplate.replace('{taskId}', encodeURIComponent(taskId));
  const response = await fetch(statusUrl, { headers: { Accept: 'application/json', Authorization: `Bearer ${apiKey}` } });
  const text = await response.text();
  if (!response.ok) throw new Error(`Smoke status request failed with status ${response.status}; no evidence was written.`);
  let value;
  try { value = JSON.parse(text); } catch { throw new Error('Smoke status response was not JSON; no evidence was written.'); }
  const status = value.status;
  if (status === 'failed' || status === 'cancelled' || status === 'canceled') throw new Error('Smoke task reached a terminal failure; no evidence was written.');
  if (status === 'completed' || status === 'succeeded') { terminal = value; break; }
  await new Promise((resolve) => setTimeout(resolve, 2_000));
}
if (!terminal) throw new Error('Smoke task did not complete before the deadline; no evidence was written.');
const videoUrl = terminal.output?.url || terminal.output?.video_url || terminal.content?.video_url;
if (typeof videoUrl !== 'string' || !videoUrl.startsWith('https://')) throw new Error('Smoke completion did not contain an HTTPS output video; no evidence was written.');
const mediaResponse = await fetch(videoUrl, { redirect: 'error' });
if (!mediaResponse.ok) throw new Error('Smoke output media could not be downloaded; no evidence was written.');
const mediaType = (mediaResponse.headers.get('content-type') || '').split(';')[0].toLowerCase();
if (mediaType !== 'video/mp4') throw new Error('Smoke output media was not video/mp4; no evidence was written.');
const media = new Uint8Array(await mediaResponse.arrayBuffer());
if (media.byteLength < 1 || media.byteLength > 250 * 1024 * 1024) throw new Error('Smoke output media size was outside the accepted range; no evidence was written.');
const evidence = {
  schemaVersion: 'seedance-evidence-v2',
  verifiedAt: new Date().toISOString(),
  status: 'observed',
  modelIdObserved: model,
  durationRequestedSeconds: duration,
  taskIdObserved: true,
  payloadFieldsObserved: ['model', 'duration', 'content.image.data'],
  output: { contentType: mediaType, byteSize: media.byteLength, https: true, sha256: createHash('sha256').update(media).digest('hex') },
  inputSha256: imageSha256,
  createResponseSha256: createHash('sha256').update(createText).digest('hex'),
};
await writeFile(output, JSON.stringify(evidence, null, 2), { mode: 0o600 });
console.log(`Seedance contract evidence written to ${output} (raw responses, image data, URLs, and credentials redacted).`);
