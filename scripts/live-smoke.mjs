const PROJECT_ID = 'bpgorjozwd';
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_DEADLINE_MS = 10 * 60 * 1_000;
const TERMINAL_STATUSES = new Set(['succeeded', 'partial', 'failed', 'cancelled']);
const RAW_PROVIDER_HOST = /(?:^|\.)(?:bytepluses\.com|volces\.com)$/i;

class SmokeError extends Error {
  constructor(category, message) {
    super(message);
    this.category = category;
  }
}

function safePreviewUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('unsupported protocol');
    if (url.username || url.password || url.hash) throw new Error('credentials or fragments are not allowed');
    return url.toString().replace(/\/$/, '');
  } catch {
    throw new SmokeError('prerequisite', 'IGA_PREVIEW_URL must be an http(s) URL without credentials or a fragment.');
  }
}

function endpoint(base, path) {
  return new URL(path, `${base}/`).toString();
}

function safeErrorMessage(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const error = value.error;
  if (typeof error === 'object' && error !== null && !Array.isArray(error)) {
    const message = error.message;
    const code = error.code;
    if (typeof code === 'string' && typeof message === 'string') return `${code}: ${message}`;
    if (typeof message === 'string') return message;
  }
  return typeof value.errorMessage === 'string' ? value.errorMessage : undefined;
}

function assertBytePlus(category, value, requirePlatformMode = true) {
  if (!value || value.source !== 'byteplus' || (requirePlatformMode && value.platformMode !== 'byteplus')) {
    throw new SmokeError(category, 'The live endpoint did not return a BytePlus response; fallback or local output is not accepted.');
  }
  if (value.status === 'error') throw new SmokeError(category, safeErrorMessage(value) || 'The live endpoint returned a public error.');
}

function assertSignedUrl(category, value) {
  if (typeof value !== 'string' || !value) throw new SmokeError(category, 'Signed artifact delivery URL is missing.');
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new SmokeError(category, 'Signed artifact delivery URL is invalid.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname.startsWith('/fallbacks/') || url.pathname.startsWith('/generated/') || RAW_PROVIDER_HOST.test(url.hostname)) {
    throw new SmokeError(category, 'Artifact delivery was not a signed application-boundary URL.');
  }
}

async function requestJson(url, init = {}, category) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEFAULT_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: { Accept: 'application/json', ...(init.headers || {}) },
    });
    let value;
    try {
      value = await response.json();
    } catch {
      throw new SmokeError(category, `The live endpoint returned HTTP ${response.status} with a non-JSON response.`);
    }
    if (!response.ok) throw new SmokeError(category, safeErrorMessage(value) || `The live endpoint returned HTTP ${response.status}.`);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SmokeError(category, 'The live endpoint returned an invalid JSON envelope.');
    return value;
  } catch (error) {
    if (error instanceof SmokeError) throw error;
    if (error?.name === 'AbortError') throw new SmokeError(category, 'The live endpoint timed out.');
    throw new SmokeError(category, 'The live endpoint could not be reached.');
  } finally {
    clearTimeout(timeout);
  }
}

function requireObject(category, value, message) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SmokeError(category, message);
  return value;
}

function requireScript(value) {
  const script = requireObject('text', value.script, 'The live script response did not include a script.');
  for (const field of ['hook', 'body', 'cta', 'voiceover', 'seedancePrompt', 'caption', 'hashtags']) {
    if (typeof script[field] !== 'string' || !script[field].trim()) throw new SmokeError('text', `The live script is missing ${field}.`);
  }
  return script;
}

function requireKeyframes(value) {
  if (!Array.isArray(value.keyframes) || value.keyframes.length !== 4) throw new SmokeError('image/keyframes', 'The live keyframe response did not contain four keyframes.');
  value.keyframes.forEach((keyframe) => {
    if (!keyframe || keyframe.source !== 'byteplus' || typeof keyframe.artifactId !== 'string') throw new SmokeError('image/keyframes', 'A live keyframe is missing its BytePlus source or artifact reference.');
    assertSignedUrl('signed artifacts', keyframe.imageUrl);
  });
  return value.keyframes;
}

function requireJob(value) {
  if (typeof value.jobId !== 'string' || typeof value.statusUrl !== 'string') throw new SmokeError('video', 'The live video response did not return a job ID and application status URL.');
  try {
    const statusUrl = new URL(value.statusUrl);
    if (statusUrl.protocol !== 'https:' && statusUrl.protocol !== 'http:') throw new Error('unsupported protocol');
  } catch {
    throw new SmokeError('video', 'The returned application status URL is invalid.');
  }
  return value.statusUrl;
}

function publicStatusError(value) {
  if (value?.job?.error?.message && typeof value.job.error.message === 'string') return value.job.error.message;
  return safeErrorMessage(value) || 'The live video job failed.';
}

async function pollJob(statusUrl, outcomes, deadlineAt) {
  let delayMs = 1_000;
  while (Date.now() < deadlineAt) {
    const value = await requestJson(statusUrl, {}, 'video');
    assertBytePlus('video', value, false);
    const status = value.status || value.job?.status;
    if (typeof status !== 'string') throw new SmokeError('video', 'The application status response did not include a job status.');
    if (TERMINAL_STATUSES.has(status)) {
      if (status === 'failed' || status === 'cancelled') throw new SmokeError('video', publicStatusError(value));
      outcomes.video = status;
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(delayMs, Math.max(0, deadlineAt - Date.now()))));
    delayMs = Math.min(delayMs * 2, 10_000);
  }
  throw new SmokeError('video', 'The live video job did not reach a terminal status before the bounded deadline.');
}

function verifyVideoResult(value, outcomes) {
  if (!Array.isArray(value.videos) || value.videos.length === 0) throw new SmokeError('assembly', 'The live job completed without a video result.');
  if (value.videos.some((video) => video.source !== 'byteplus' || typeof video.artifactId !== 'string')) throw new SmokeError('assembly', 'The live job returned a video without a BytePlus source and artifact reference.');
  value.videos.forEach((video) => {
    assertSignedUrl('signed artifacts', video.videoUrl);
    if (video.posterUrl) assertSignedUrl('signed artifacts', video.posterUrl);
  });
  const assembly = requireObject('assembly', value.assembly, 'The live job did not return an assembly record.');
  if (typeof assembly.artifactId !== 'string') throw new SmokeError('assembly', 'The live job did not return an assembled artifact reference.');
  if (typeof assembly.videoUrl !== 'string') throw new SmokeError('assembly', 'The live job did not return a signed assembled video URL.');
  assertSignedUrl('signed artifacts', assembly.videoUrl);
  outcomes.assembly = 'passed';

  if (!Array.isArray(value.artifacts)) throw new SmokeError('signed artifacts', 'The live job did not return artifact records.');
  const readyArtifacts = value.artifacts.filter((artifact) => artifact?.status === 'ready' && artifact?.deliveryPolicy === 'signed-tos-cdn' && typeof artifact.downloadUrl === 'string');
  if (readyArtifacts.length === 0) throw new SmokeError('signed artifacts', 'The live job did not return a ready signed artifact delivery.');
  readyArtifacts.forEach((artifact) => assertSignedUrl('signed artifacts', artifact.downloadUrl));
  const assemblyArtifact = readyArtifacts.find((artifact) => artifact.artifactId === assembly.artifactId);
  if (!assemblyArtifact) throw new SmokeError('signed artifacts', 'The assembled video artifact has no signed delivery URL.');
  outcomes['signed artifacts'] = 'passed';
}

function artifactApplicationUrl(base, artifactId, projectId = PROJECT_ID, jobId) {
  if (typeof artifactId !== 'string' || !artifactId) throw new SmokeError('Result & Library', 'A live result is missing an artifact reference for browser rehydration.');
  const url = new URL(endpoint(base, `/api/artifacts/${encodeURIComponent(artifactId)}/download`));
  url.searchParams.set('projectId', projectId);
  if (jobId) url.searchParams.set('jobId', jobId);
  return url.toString();
}

async function verifyLibraryInBrowser(base, input, outcomes) {
  let chromium;
  try {
    ({ chromium } = await import('@playwright/test'));
  } catch {
    throw new SmokeError('Result & Library', 'Playwright is unavailable for the browser Result & Library check.');
  }
  const scene = input.result.videos[0];
  const assembly = requireObject('Result & Library', input.result.assembly, 'The live result is missing its assembled artifact.');
  const keyframes = input.keyframes.map((keyframe) => ({
    ...keyframe,
    // Signed delivery URLs are runtime-only. Persist scoped application references.
    imageUrl: artifactApplicationUrl(base, keyframe.artifactId, PROJECT_ID),
  }));
  const sourceImageUrl = artifactApplicationUrl(base, input.sourceArtifactId, PROJECT_ID);
  const posterUrl = artifactApplicationUrl(base, scene.posterArtifactId || input.keyframes[0].artifactId, PROJECT_ID, input.jobId);
  const finalVideo = {
    ...scene,
    id: `assembly-${assembly.artifactId}`,
    kind: 'assembly',
    title: `${input.product.name} - Final video`,
    artifactId: assembly.artifactId,
    videoUrl: artifactApplicationUrl(base, assembly.artifactId, PROJECT_ID, input.jobId),
    posterUrl,
    platformMode: 'byteplus',
    fulfillment: 'fulfilled',
    status: 'success',
  };
  const persisted = {
    state: {
      version: 1,
      currentStep: 5,
      product: { ...input.product, imageUrl: sourceImageUrl, imageSource: 'url' },
      script: input.script,
      keyframes,
      selectedKeyframeIds: keyframes.map((keyframe) => keyframe.id),
      generatedVideos: [finalVideo, ...input.result.videos.map((video) => ({
        ...video,
        kind: 'scene',
        videoUrl: artifactApplicationUrl(base, video.artifactId, PROJECT_ID, input.jobId),
        posterUrl: artifactApplicationUrl(base, video.posterArtifactId || input.keyframes[0].artifactId, PROJECT_ID, input.jobId),
        platformMode: 'byteplus',
        fulfillment: 'fulfilled',
      }))],
      demoMode: false,
      projectId: PROJECT_ID,
      jobId: input.jobId,
      sourceArtifactId: input.sourceArtifactId,
      artifacts: input.result.artifacts.filter((artifact) => typeof artifact.artifactId === 'string').map((artifact) => ({ artifactId: artifact.artifactId, kind: artifact.kind })),
      telemetry: { script: { source: 'byteplus', status: 'success' }, keyframes: { source: 'byteplus', status: 'success' }, video: { source: 'byteplus', status: input.result.status === 'partial' ? 'partial' : 'success' } },
    },
    version: 1,
  };
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.addInitScript((value) => {
      window.localStorage.setItem('lumina-studio-wizard', JSON.stringify(value));
    }, persisted);
    await page.goto(endpoint(base, '/create'), { waitUntil: 'domcontentloaded', timeout: DEFAULT_REQUEST_TIMEOUT_MS });
    await page.getByText('Your video is ready', { exact: true }).waitFor({ state: 'visible', timeout: DEFAULT_REQUEST_TIMEOUT_MS });
    await page.getByText('Video Library', { exact: true }).waitFor({ state: 'visible', timeout: DEFAULT_REQUEST_TIMEOUT_MS });
    outcomes['Result & Library'] = 'passed: completed signed result is visible in the existing browser library';
  } catch (error) {
    if (error instanceof SmokeError) throw error;
    throw new SmokeError('Result & Library', 'The deployed browser did not show the completed result and Video Library.');
  } finally {
    await browser?.close();
  }
}

async function main() {
  const outcomes = {
    'source upload': 'not-run',
    text: 'not-run',
    'image/keyframes': 'not-run',
    video: 'not-run',
    'signed artifacts': 'not-run',
    assembly: 'not-run',
    'Result & Library': 'not-run',
  };
  const previewValue = process.env.IGA_PREVIEW_URL?.trim();
  if (!previewValue) {
    console.error('smoke:live prerequisite missing: IGA_PREVIEW_URL. No request was made.');
    process.exitCode = 1;
    return;
  }

  let base;
  try {
    base = safePreviewUrl(previewValue);
  } catch (error) {
    console.error(`smoke:live failed: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  const sourceImageUrl = process.env.LIVE_SMOKE_SOURCE_IMAGE_URL?.trim();
  if (!sourceImageUrl) {
    console.error('smoke:live blocked (source upload): LIVE_SMOKE_SOURCE_IMAGE_URL is required to verify source-artifact upload and ownership. No request was made.');
    process.exitCode = 1;
    return;
  }

  const product = {
    imageUrl: sourceImageUrl,
    imageSource: 'url',
    name: 'Live smoke product',
    description: 'A lightweight skincare ritual with a calm, considered finish.',
    brandNotes: 'Keep the product as the visual focus.',
    platform: 'TikTok',
    style: 'Clean Luxury',
    duration: '15s',
    language: 'English',
  };

  try {
    const sourceResponse = await requestJson(endpoint(base, '/api/artifacts/upload'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ demoMode: false, projectId: PROJECT_ID, kind: 'source-image', sourceUrl: sourceImageUrl }),
    }, 'source upload');
    assertBytePlus('source upload', sourceResponse, false);
    const sourceArtifactId = sourceResponse.artifact?.artifactId;
    if (typeof sourceArtifactId !== 'string' || !sourceArtifactId) throw new SmokeError('source upload', 'The live source upload did not return an artifact reference.');
    outcomes['source upload'] = 'passed';

    const scriptResponse = await requestJson(endpoint(base, '/api/generate-script'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product, variant: 0, demoMode: false }),
    }, 'text');
    assertBytePlus('text', scriptResponse);
    const script = requireScript(scriptResponse);
    outcomes.text = 'passed';

    const keyframeResponse = await requestJson(endpoint(base, '/api/generate-keyframes'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product, script, projectId: PROJECT_ID, sourceArtifactId, demoMode: false }),
    }, 'image/keyframes');
    assertBytePlus('image/keyframes', keyframeResponse);
    const keyframes = requireKeyframes(keyframeResponse);
    outcomes['image/keyframes'] = 'passed';

    const videoResponse = await requestJson(endpoint(base, '/api/generate-video'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product, script, keyframes, projectId: PROJECT_ID, sourceArtifactId, demoMode: false }),
    }, 'video');
    assertBytePlus('video', videoResponse);
    const statusUrl = requireJob(videoResponse);
    const deadlineMs = Number(process.env.LIVE_SMOKE_DEADLINE_MS || DEFAULT_DEADLINE_MS);
    const deadlineAt = Date.now() + (Number.isFinite(deadlineMs) && deadlineMs > 0 ? Math.min(deadlineMs, 30 * 60 * 1_000) : DEFAULT_DEADLINE_MS);
    const completed = await pollJob(statusUrl, outcomes, deadlineAt);
    verifyVideoResult(completed, outcomes);
    await verifyLibraryInBrowser(base, { product, script, keyframes, sourceArtifactId, jobId: videoResponse.jobId, result: completed }, outcomes);

    console.log(`smoke:live passed: ${JSON.stringify(outcomes)}`);
  } catch (error) {
    const category = error instanceof SmokeError ? error.category : 'unknown';
    const message = error instanceof Error ? error.message : 'The live smoke failed.';
    console.error(`smoke:live failed (${category}): ${message}`);
    console.error(`smoke:live outcomes: ${JSON.stringify(outcomes)}`);
    process.exitCode = 1;
  }
}

await main();
