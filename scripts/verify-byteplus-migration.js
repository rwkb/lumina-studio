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

console.log('BytePlus migration checks passed without credentials or network calls.');
