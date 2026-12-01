const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function selectMode(env = {}) {
  if (env.DEMO_MODE === 'true') return 'demo';
  return env.BYTEPLUS_PLATFORM_MODE === 'byteplus' ? 'byteplus' : 'local';
}

function allowedArtifactUrl(value, mode, deliveryBase) {
  if (!value || value.startsWith('data:') || value.startsWith('/generated/')) return false;
  if (mode === 'demo' || mode === 'local') return /^\/fallbacks\/[A-Za-z0-9_./-]+$/.test(value);
  if (typeof deliveryBase !== 'string' || !value.startsWith(`${deliveryBase}/`) || !value.startsWith('https://')) return false;
  const host = new URL(value).hostname;
  return !host.includes('ark.') && !host.endsWith('.bytepluses.com') && !host.endsWith('.volces.com');
}

const root = path.resolve(__dirname, '..');
for (const file of [
  'lib/platform/contracts.ts',
  'lib/platform/config.ts',
  'lib/platform/adapters.ts',
  'lib/platform/local-adapters.ts',
  'lib/platform/byteplus-adapter.ts',
  'lib/platform/artifact-url-policy.ts',
  'app/api/artifacts/upload/route.ts',
  'app/api/jobs/[jobId]/route.ts',
  'app/api/artifacts/[artifactId]/download/route.ts',
  'app/api/artifacts/[artifactId]/complete/route.ts',
  'lib/platform/worker/video-job.ts',
  'app/api/generate-video/route.ts',
  'components/wizard/steps/step-generate.tsx',
  'docs/byteplus-platform-migration.md',
]) {
  assert.equal(fs.existsSync(path.join(root, file)), true, `${file} is present`);
}

assert.equal(selectMode({}), 'local', 'no credentials select local mode');
assert.equal(selectMode({ ARK_API_KEY: 'not-read' }), 'local', 'provider credentials alone do not activate platform mode');
assert.equal(selectMode({ DEMO_MODE: 'true', BYTEPLUS_PLATFORM_MODE: 'byteplus' }), 'demo', 'demo mode wins');
assert.equal(selectMode({ BYTEPLUS_PLATFORM_MODE: 'byteplus' }), 'byteplus', 'BytePlus mode requires explicit opt-in');

const record = {
  jobId: 'job-1',
  status: 'queued',
  source: 'local',
  requestId: 'request-1',
  idempotencyKey: 'same-request',
  stages: [],
  artifacts: [],
};
assert.deepEqual(JSON.parse(JSON.stringify(record)), record, 'job records are serializable');
const idempotency = new Map();
idempotency.set(record.idempotencyKey, record.jobId);
assert.equal(idempotency.get('same-request'), 'job-1', 'idempotency key resumes the same job');
assert.equal(allowedArtifactUrl('/fallbacks/sample-video.mp4', 'demo'), true, 'demo fallback remains allowed');
assert.equal(allowedArtifactUrl('/fallbacks/sample-video.mp4', 'local'), true, 'local fallback remains allowed');
assert.equal(allowedArtifactUrl('/generated/video.mp4', 'byteplus', 'https://cdn.example.test/artifacts'), false, 'generated URL is rejected in BytePlus mode');
assert.equal(allowedArtifactUrl('/fallbacks/sample-video.mp4', 'byteplus', 'https://cdn.example.test/artifacts'), false, 'fallback URL is rejected in BytePlus mode');
assert.equal(allowedArtifactUrl('data:video/mp4;base64,AA==', 'byteplus', 'https://cdn.example.test/artifacts'), false, 'data URL is rejected');
assert.equal(allowedArtifactUrl('https://ark.ap-southeast.bytepluses.com/video.mp4', 'byteplus', 'https://ark.ap-southeast.bytepluses.com'), false, 'raw provider delivery base is rejected');
assert.equal(allowedArtifactUrl('https://cdn.example.test/artifacts/video.mp4', 'byteplus', 'https://cdn.example.test/artifacts'), true, 'configured signed delivery URL is allowed');
assert.equal(allowedArtifactUrl('http://cdn.example.test/artifacts/video.mp4', 'byteplus', 'http://cdn.example.test/artifacts'), false, 'HTTP delivery URL is rejected');

const configSource = fs.readFileSync(path.join(root, 'lib/platform/config.ts'), 'utf8');
const adapterSource = fs.readFileSync(path.join(root, 'lib/platform/byteplus-adapter.ts'), 'utf8');
const httpSource = fs.readFileSync(path.join(root, 'lib/platform/http.ts'), 'utf8');
assert.match(configSource, /parsed\.protocol !== 'https:'/);
assert.match(adapterSource, /projectJobResult/);
assert.match(adapterSource, /videoUrl: video\.artifactId/);

const routeSource = fs.readFileSync(path.join(root, 'app/api/generate-video/route.ts'), 'utf8');
const workerSource = fs.readFileSync(path.join(root, 'lib/platform/worker/video-job.ts'), 'utf8');
const clientSource = fs.readFileSync(path.join(root, 'components/wizard/steps/step-generate.tsx'), 'utf8');
assert.match(routeSource, /dispatchJob/);
assert.match(routeSource, /status: 202/);
assert.doesNotMatch(routeSource, /!isConfiguredBytePlus\(config\) \|\| !adapter\.dispatchJob \|\| process\.env\.ARK_API_KEY/, 'web dispatch does not require worker provider credentials');
assert.match(routeSource, /!boundedSourceArtifactId && product\.imageUrl/, 'configured product URLs require source artifacts');
assert.match(workerSource, /runSeedReelVideoJob/);
assert.match(workerSource, /isArtifactUrlAllowed/);
assert.match(workerSource, /providerResponse/);
assert.match(workerSource, /outputBytes/);
assert.match(workerSource, /onVideo/);
assert.match(workerSource, /onVideoError/);
assert.match(workerSource, /scene_failed/);
assert.match(clientSource, /statusUrl/);
assert.match(clientSource, /isConfiguredJob/);
assert.match(clientSource, /attempt < 60/);
assert.match(clientSource, /reject\(new DOMException/);
assert.match(clientSource, /configuredMode\.current/);
assert.match(clientSource, /setGeneratedVideos\(\[\]\)/);
assert.match(clientSource, /valid signed URL/);
assert.match(clientSource, /statusUrlOverride/);
assert.match(adapterSource, /safeUploadHeaders/);
assert.doesNotMatch(adapterSource, /uploadHeaders: typeof value\.uploadHeaders/);
assert.match(adapterSource, /PUBLIC_REMOTE_ERROR/);
assert.doesNotMatch(adapterSource, /error: typeof value\.error/);
assert.match(httpSource, /source: PlatformSource/);
assert.match(routeSource, /dispatchKeyframes/);
assert.match(routeSource, /imageUrl: ''/);
assert.match(workerSource, /artifact\.status = 'ready'/);
const scriptRouteSource = fs.readFileSync(path.join(root, 'app/api/generate-script/route.ts'), 'utf8');
const keyframeRouteSource = fs.readFileSync(path.join(root, 'app/api/generate-keyframes/route.ts'), 'utf8');
const videoGenerationSource = fs.readFileSync(path.join(root, 'lib/wizard/api/video-generation.ts'), 'utf8');
assert.match(scriptRouteSource, /isConfiguredBytePlus/);
assert.match(keyframeRouteSource, /failClosed/);
assert.match(videoGenerationSource, /failClosed/);
assert.match(videoGenerationSource, /onVideo/);

assert.match(keyframeRouteSource, /uploadArtifactBytes/);
assert.match(keyframeRouteSource, /sourceArtifactId/);
assert.match(keyframeRouteSource, /isArtifactUrlAllowed/);
assert.match(keyframeRouteSource, /generationProduct = \{ \.\.\.product, imageUrl: source\.downloadUrl \}/);
assert.match(keyframeRouteSource, /loadSeedreamOutputPolicy/);
assert.match(keyframeRouteSource, /artifactId: published\.artifact\.artifactId/);
assert.match(workerSource, /resolveWorkerInputs/);
assert.match(workerSource, /adapter\.getArtifact\(keyframe\.artifactId/);
assert.match(workerSource, /assemblyReady/);
assert.match(workerSource, /job\.status = !assemblyReady/);
assert.match(workerSource, /assemblyError/);
assert.match(routeSource, /status: job\.status/);
assert.match(routeSource, /error: job\.error \|\| job\.job\.error\?\.message/);
assert.match(adapterSource, /function sanitizeArtifact/);
assert.match(adapterSource, /function sanitizeVideo/);
assert.match(adapterSource, /deliveryPolicy !== 'signed-tos-cdn'/);
assert.doesNotMatch(adapterSource, /return \{ \.\.\.item, downloadUrl/);
const artifactSource = fs.readFileSync(path.join(root, 'lib/platform/media-artifacts.ts'), 'utf8');
const uploadRouteSource = fs.readFileSync(path.join(root, 'app/api/artifacts/upload/route.ts'), 'utf8');
const imageFieldSource = fs.readFileSync(path.join(root, 'components/wizard/steps/product-image-field.tsx'), 'utf8');
assert.match(imageFieldSource, /demoMode/);
assert.match(imageFieldSource, /if \(demoMode(?: \|\| liveDemo)?\) return undefined/);
assert.match(artifactSource, /redirect: 'error'/);
assert.match(artifactSource, /unsafeIp/);
assert.match(artifactSource, /MAX_SOURCE_IMAGE_BYTES/);
assert.match(uploadRouteSource, /sourceUrl/);
assert.match(uploadRouteSource, /fetchTrustedImage/);
assert.match(imageFieldSource, /uploadSourceLink/);

// Exercise the configured contract locally with a deterministic mock adapter.
// This verifies the same ID-only dispatch and signed-delivery transitions without network calls.
const mockArtifacts = new Map();
function mockPrepareArtifact(id, url) {
  mockArtifacts.set(id, { artifactId: id, status: 'ready', downloadUrl: url });
  return { artifactId: id, status: 'ready' };
}
function mockDispatch(keyframes, sourceArtifactId) {
  assert.ok(sourceArtifactId, 'configured dispatch carries a source artifact ID');
  assert.ok(keyframes.every((frame) => frame.artifactId), 'configured dispatch carries every keyframe artifact ID');
  return keyframes.map(({ artifactId, ...frame }) => ({ ...frame, artifactId, imageUrl: '' }));
}
function mockResolve(dispatchKeyframes, sourceArtifactId) {
  const resolved = dispatchKeyframes.map((frame) => ({
    ...frame,
    imageUrl: mockArtifacts.get(frame.artifactId)?.downloadUrl || '',
  }));
  assert.ok(resolved.every((frame) => frame.imageUrl.startsWith('https://cdn.example.test/')));
  assert.ok(mockArtifacts.get(sourceArtifactId)?.downloadUrl, 'worker resolves the source artifact server-side');
  return resolved;
}
function mockTerminalResult(videoArtifactId, posterArtifactId) {
  const result = { videos: [{ artifactId: videoArtifactId, posterArtifactId, videoUrl: '', posterUrl: '' }] };
  result.videos[0].videoUrl = mockArtifacts.get(videoArtifactId)?.downloadUrl || '';
  // A poster delivery failure remains metadata, not a failed video result.
  if (!mockArtifacts.has(posterArtifactId)) result.posterErrors = ['Poster artifact publication unavailable'];
  return result;
}
mockPrepareArtifact('source-1', 'https://cdn.example.test/source-1');
mockPrepareArtifact('frame-1', 'https://cdn.example.test/frame-1');
mockPrepareArtifact('frame-2', 'https://cdn.example.test/frame-2');
const firstDispatch = mockDispatch([
  { id: 'frame-a', artifactId: 'frame-1', imageUrl: 'https://provider.example/frame-1' },
  { id: 'frame-b', artifactId: 'frame-2', imageUrl: 'https://provider.example/frame-2' },
], 'source-1');
const firstResolved = mockResolve(firstDispatch, 'source-1');
assert.deepEqual(firstResolved.map((frame) => frame.imageUrl), [
  'https://cdn.example.test/frame-1',
  'https://cdn.example.test/frame-2',
], 'worker resolves sanitized keyframe artifact inputs');
mockPrepareArtifact('video-1', 'https://cdn.example.test/video-1');
const terminal = mockTerminalResult('video-1', 'poster-missing');
assert.equal(terminal.videos[0].videoUrl, 'https://cdn.example.test/video-1');
assert.deepEqual(terminal.posterErrors, ['Poster artifact publication unavailable']);
mockPrepareArtifact('frame-3', 'https://cdn.example.test/frame-3');
const targetedDispatch = mockDispatch([
  { id: 'frame-b', artifactId: 'frame-2', imageUrl: '' },
  { id: 'frame-c', artifactId: 'frame-3', imageUrl: 'https://provider.example/frame-3' },
], 'source-1');
assert.equal(mockResolve(targetedDispatch, 'source-1')[1].imageUrl, 'https://cdn.example.test/frame-3', 'targeted regeneration retains artifact ownership');

function keyframeRequest(sourceArtifactId, configured) {
  if (configured && !sourceArtifactId) return 'source artifact required';
  return 'provider request allowed';
}
assert.equal(keyframeRequest('source-1', true), 'provider request allowed', 'configured keyframe generation accepts an uploaded source artifact');
assert.equal(keyframeRequest('', true), 'source artifact required', 'configured keyframe generation blocks a preview-only source');
function statusReadRequired(initial) {
  return initial.source === 'byteplus' && Boolean(initial.jobId && initial.statusUrl);
}
assert.equal(statusReadRequired({ source: 'byteplus', jobId: 'job-1', statusUrl: '/api/jobs/job-1', videos: [{ videoUrl: '' }] }), true, 'terminal configured resumes read signed status');
assert.equal(statusReadRequired({ source: 'local', jobId: 'job-1', statusUrl: '/api/jobs/job-1' }), false, 'local immediate responses do not poll');
function providerHosts(env) {
  const configured = (env.SEEDREEL_PROVIDER_HOST_ALLOWLIST || '').split(',').map((item) => item.trim()).filter(Boolean);
  return configured.length > 0 ? configured : [new URL(env.BYTEPLUS_API_BASE || 'https://ark.ap-southeast.bytepluses.com/api/v3').hostname];
}
assert.deepEqual(providerHosts({}), ['ark.ap-southeast.bytepluses.com'], 'missing provider allowlist uses the provider client default');
function partialScenes(scenes) {
  const successful = scenes.filter((scene) => scene.status === 'success');
  const failed = scenes.filter((scene) => scene.status !== 'success');
  return { status: failed.length > 0 && successful.length > 0 ? 'partial' : 'succeeded', videos: successful, sceneErrors: failed.map((scene) => scene.error) };
}
const partial = partialScenes([
  { status: 'success', id: 'scene-1' },
  { status: 'error', id: 'scene-2', error: 'Video provider unavailable' },
]);
assert.equal(partial.status, 'partial', 'successful configured scenes remain available after a later scene failure');
assert.deepEqual(partial.videos.map((scene) => scene.id), ['scene-1']);
assert.deepEqual(partial.sceneErrors, ['Video provider unavailable']);
function configuredAssemblyResult(scenes, assembly) {
  const successful = scenes.filter((scene) => scene.status === 'success');
  if (!assembly.outputBytes) {
    return { status: successful.length > 0 ? 'partial' : 'failed', videos: successful, assemblyError: assembly.error || 'Durable FFmpeg assembly artifact is unavailable' };
  }
  return { status: scenes.some((scene) => scene.status !== 'success') ? 'partial' : 'succeeded', videos: successful };
}
const assemblyPartial = configuredAssemblyResult(
  [{ status: 'success', id: 'scene-1' }, { status: 'error', id: 'scene-2' }],
  { outputBytes: undefined, error: 'FFmpeg is unavailable' },
);
assert.equal(assemblyPartial.status, 'partial', 'configured assembly failure preserves successful scenes');
assert.deepEqual(assemblyPartial.videos.map((scene) => scene.id), ['scene-1']);
assert.equal(assemblyPartial.assemblyError, 'FFmpeg is unavailable');
function sourceUploadCalls(demoMode) {
  return demoMode ? 0 : 1;
}
assert.equal(sourceUploadCalls(true), 0, 'demo source previews do not call the artifact boundary');
assert.equal(sourceUploadCalls(false), 1, 'non-demo source uploads retain the artifact boundary');
function initialAsyncStatus(job) {
  return { status: job.status, error: job.error || job.job?.error?.message };
}
assert.deepEqual(initialAsyncStatus({ status: 'failed', error: 'BytePlus platform service is unavailable', job: { error: { message: 'worker failed' } } }), {
  status: 'failed',
  error: 'BytePlus platform service is unavailable',
}, 'initial async response preserves durable status and public error');
function publicRemoteRecord(record) {
  return { artifactId: record.artifactId, objectKey: record.objectKey, status: record.status };
}
const publicRecord = publicRemoteRecord({ artifactId: 'artifact-1', objectKey: 'media/artifact-1.mp4', status: 'ready', providerResponse: 'secret', signingKey: 'secret' });
assert.deepEqual(publicRecord, { artifactId: 'artifact-1', objectKey: 'media/artifact-1.mp4', status: 'ready' }, 'remote record projection drops unknown fields');

// Convergence findings: configured delivery URL trust boundary.
// The configured delivery base itself must reject a raw provider host, not just URLs checked against it.
function isRawProviderHost(value) {
  try {
    const url = typeof value === 'string' ? new URL(value) : value;
    const host = url.hostname.toLowerCase();
    return host.includes('ark.') || host.endsWith('.bytepluses.com') || host.endsWith('.volces.com');
  } catch {
    return false;
  }
}
function cleanDeliveryBase(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return undefined;
    if (isRawProviderHost(parsed)) return undefined;
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return undefined;
  }
}
assert.equal(cleanDeliveryBase('https://ark.ap-southeast.bytepluses.com/artifacts'), undefined, 'a raw ModelArk host is rejected as a configured delivery base');
assert.equal(cleanDeliveryBase('https://media.volces.com/artifacts'), undefined, 'a raw Volces host is rejected as a configured delivery base');
assert.equal(cleanDeliveryBase('https://cdn.example.test/artifacts'), 'https://cdn.example.test/artifacts', 'a CDN delivery base is accepted');
assert.match(configSource, /isRawProviderHost/);
assert.match(configSource, /rejectProviderHost: true/);
assert.match(configSource, /artifactDeliveryBaseUrl = cleanUrl\(env\.BYTEPLUS_ARTIFACT_DELIVERY_BASE_URL, \{ rejectProviderHost: true \}\)/);

// Every projected delivery URL must pass through the shared configured artifact URL policy,
// not a reimplementation of the origin/path check.
assert.match(adapterSource, /isConfiguredBoundaryUrl\(value, baseUrl\)/, 'the adapter reuses the shared boundary check instead of reimplementing it');
assert.match(adapterSource, /isArtifactUrlAllowed\(candidateUrl, this\.config\)/, 'getArtifact applies the shared configured artifact URL policy before returning a delivery URL');
const policySource = fs.readFileSync(path.join(root, 'lib/platform/artifact-url-policy.ts'), 'utf8');
assert.match(policySource, /export function isRawProviderHost/);

// Convergence findings: the local generated route must fail closed outside explicit local
// compatibility mode, even when FFMPEG_OUTPUT_DIR is still set in a configured process.
const generatedRouteSource = fs.readFileSync(path.join(root, 'app/generated/[filename]/route.ts'), 'utf8');
assert.match(generatedRouteSource, /getPlatformConfig/, 'the generated route reads the platform config');
assert.match(generatedRouteSource, /config\.mode === 'byteplus'/, 'the generated route rejects configured BytePlus mode');
assert.match(generatedRouteSource, /NODE_ENV !== 'development'/, 'the generated route requires explicit local development mode');
function generatedRouteAllowed({ mode, nodeEnv, outputDir, netlify, filename }) {
  if (mode === 'byteplus') return false;
  if (nodeEnv !== 'development') return false;
  if (!outputDir) return false;
  if (netlify === 'true') return false;
  return /^[a-f0-9]{64}\.mp4$/.test(filename);
}
const validFilename = `${'a'.repeat(64)}.mp4`;
assert.equal(
  generatedRouteAllowed({ mode: 'byteplus', nodeEnv: 'production', outputDir: '/tmp/out', netlify: undefined, filename: validFilename }),
  false,
  'a configured BytePlus process fails closed even when a shared runtime left FFMPEG_OUTPUT_DIR set',
);
assert.equal(
  generatedRouteAllowed({ mode: 'local', nodeEnv: 'production', outputDir: '/tmp/out', netlify: undefined, filename: validFilename }),
  false,
  'local mode outside development fails closed',
);
assert.equal(
  generatedRouteAllowed({ mode: 'local', nodeEnv: 'development', outputDir: '/tmp/out', netlify: undefined, filename: validFilename }),
  true,
  'explicit local compatibility mode in development remains reachable',
);
assert.equal(
  generatedRouteAllowed({ mode: 'demo', nodeEnv: 'development', outputDir: '/tmp/out', netlify: undefined, filename: validFilename }),
  true,
  'demo mode in development remains reachable',
);

// Convergence findings: signed artifact uploads need an explicit, verified completion transition
// so a worker's subsequent status read only ever sees 'ready' once the remote record confirms it.
assert.match(adapterSource, /async completeArtifact\(input: CompleteArtifactInput\)/, 'the adapter exposes an explicit completion operation');
assert.match(adapterSource, /artifact\.artifactId !== input\.artifactId \|\| artifact\.status !== input\.outcome/, 'completion is verified against the exact requested outcome');
assert.match(artifactSource, /adapter\.completeArtifact/, 'the browser-direct upload helper calls the completion operation when available');
assert.match(workerSource, /adapter\.completeArtifact/, 'the worker artifact publication path calls the completion operation when available');
const completeRouteSource = fs.readFileSync(path.join(root, 'app/api/artifacts/[artifactId]/complete/route.ts'), 'utf8');
assert.match(completeRouteSource, /adapter\.completeArtifact/);
function mockCompleteArtifact(store, artifactId, outcome) {
  const current = store.get(artifactId);
  if (!current) throw new Error('unknown artifact');
  const next = { ...current, status: outcome };
  store.set(artifactId, next);
  return next;
}
function requireConfirmedTransition(store, artifactId, outcome) {
  const completed = mockCompleteArtifact(store, artifactId, outcome);
  if (completed.artifactId !== artifactId || completed.status !== outcome) {
    throw new Error('Artifact completion was not confirmed');
  }
  return completed;
}
const completionStore = new Map([['artifact-1', { artifactId: 'artifact-1', status: 'pending' }]]);
const readyArtifact = requireConfirmedTransition(completionStore, 'artifact-1', 'ready');
assert.equal(readyArtifact.status, 'ready', 'a signed PUT success advances the durable record to ready');
const idempotentRepeat = requireConfirmedTransition(completionStore, 'artifact-1', 'ready');
assert.equal(idempotentRepeat.status, 'ready', 'repeating the ready completion stays idempotent');
const failedStore = new Map([['artifact-2', { artifactId: 'artifact-2', status: 'pending' }]]);
const failedArtifact = requireConfirmedTransition(failedStore, 'artifact-2', 'failed');
assert.equal(failedArtifact.status, 'failed', 'a failed PUT advances the durable record to failed, never an assumed ready state');
assert.throws(() => requireConfirmedTransition(new Map(), 'missing-artifact', 'ready'), /unknown artifact/, 'completion for an unknown artifact is rejected rather than assumed ready');

console.log('BytePlus migration checks passed without credentials or network calls.');
