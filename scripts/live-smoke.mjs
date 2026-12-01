const PROJECT_ID = 'bpgorjozwd';
import { stat } from 'node:fs/promises';

const REQUEST_TIMEOUT_MS = 30_000;
const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'cancelled']);

class SmokeError extends Error {
  constructor(category, message) { super(message); this.category = category; }
}

function baseUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('invalid');
    return url.toString().replace(/\/$/, '');
  } catch { throw new SmokeError('prerequisite', 'IGA_PREVIEW_URL must be an HTTPS URL without credentials or a fragment.'); }
}
function endpoint(base, path) {
  const preview = new URL(base);
  const target = new URL(path, `${preview.origin}/`);
  for (const key of ['iga_token', 'iga_time']) {
    const value = preview.searchParams.get(key);
    if (value) target.searchParams.set(key, value);
  }
  return target.toString();
}
function publicError(value) {
  if (value?.error?.code && typeof value.error.code === 'string') return value.error.code;
  return 'public_error';
}
async function requestJson(url, init, category) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal, headers: { Accept: 'application/json', ...(init?.headers || {}) } });
    const value = await response.json().catch(() => undefined);
    if (!response.ok) throw new SmokeError(category, publicError(value));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SmokeError(category, 'invalid_json');
    return value;
  } catch (error) {
    if (error instanceof SmokeError) throw error;
    throw new SmokeError(category, error?.name === 'AbortError' ? 'timeout' : 'unreachable');
  } finally { clearTimeout(timer); }
}
function assertLive(category, value) {
  if (value?.source !== 'byteplus' || value?.platformMode !== 'byteplus' || value?.liveDemo !== true) throw new SmokeError(category, 'live_demo_not_confirmed');
  return value;
}
function assertMedia(category, value, kind) {
  if (typeof value !== 'string') throw new SmokeError(category, 'media_url_missing');
  const url = new URL(value);
  if (url.protocol !== 'https:') throw new SmokeError(category, 'direct_media_not_https');
  if (!url.pathname.startsWith('/api/live-media') && !url.hostname.match(/(?:bytepluses\.com|volces\.com|volccdn\.com|volcengine\.com)$/i)) throw new SmokeError(category, `${kind}_media_not_validated`);
}
function assertScript(value) {
  const script = value.script;
  if (!script || ['hook', 'body', 'cta', 'voiceover', 'seedancePrompt', 'caption', 'hashtags'].some((field) => typeof script[field] !== 'string' || !script[field].trim())) throw new SmokeError('text', 'script_incomplete');
  return script;
}
function assertKeyframes(value) {
  if (!Array.isArray(value.keyframes) || value.keyframes.length !== 4 || value.keyframes.some((frame) => frame.source !== 'byteplus' || typeof frame.proxyUrl !== 'string')) throw new SmokeError('image/keyframes', 'keyframes_incomplete');
  value.keyframes.forEach((frame) => { assertMedia('image/keyframes', frame.imageUrl, 'image'); assertMedia('image/keyframes', frame.proxyUrl, 'image'); });
  return value.keyframes;
}
async function poll(url, deadlineAt) {
  let value;
  while (Date.now() < deadlineAt) {
    value = assertLive('video', await requestJson(url, {}, 'video'));
    if (TERMINAL_STATUSES.has(value.status)) {
      if (value.status !== 'succeeded') throw new SmokeError('video', 'provider_task_failed');
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new SmokeError('video', 'provider_task_timeout');
}
async function verifyBrowser(base, product, script, keyframes, result) {
  let chromium;
  try { ({ chromium } = await import('@playwright/test')); } catch { throw new SmokeError('Result & Library', 'playwright_unavailable'); }
  const video = result.videos?.[0];
  if (!video || typeof video.videoUrl !== 'string' || !video.proxyUrl) throw new SmokeError('Result & Library', 'video_missing');
  const persisted = {
    state: {
      version: 1, currentStep: 5, product, script,
      keyframes: keyframes.map((frame) => ({ ...frame, imageUrl: frame.proxyUrl })),
      selectedKeyframeIds: keyframes.map((frame) => frame.id), generatedVideos: [{ ...video, videoUrl: video.videoUrl, posterUrl: video.posterUrl || video.proxyUrl, source: 'byteplus', status: 'success' }],
      demoMode: false, projectId: PROJECT_ID, telemetry: { script: { source: 'byteplus', status: 'success' }, keyframes: { source: 'byteplus', status: 'success' }, video: { source: 'byteplus', status: 'success' } },
    }, version: 1,
  };
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.route(video.videoUrl, (route) => route.abort());
    await page.addInitScript((value) => window.localStorage.setItem('lumina-studio-wizard', JSON.stringify(value)), persisted);
    await page.goto(endpoint(base, '/create'), { waitUntil: 'domcontentloaded', timeout: REQUEST_TIMEOUT_MS });
    await page.getByText('Your video is ready', { exact: true }).waitFor({ state: 'visible', timeout: REQUEST_TIMEOUT_MS });
    await page.getByText('Video Library', { exact: true }).waitFor({ state: 'visible', timeout: REQUEST_TIMEOUT_MS });
    const player = page.locator('video').first();
    await player.evaluate((element) => element.dispatchEvent(new Event('error')));
    await expectAttribute(player, 'src', /\/api\/live-media/);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download', exact: true }).click();
    const downloadResult = await download;
    if (await downloadResult.failure()) throw new SmokeError('Result & Library', 'download_failed');
    const downloadPath = await downloadResult.path();
    if (!downloadPath || (await stat(downloadPath)).size === 0) throw new SmokeError('Result & Library', 'download_empty');
    await page.reload({ waitUntil: 'domcontentloaded', timeout: REQUEST_TIMEOUT_MS });
    await page.getByText('Video Library', { exact: true }).waitFor({ state: 'visible', timeout: REQUEST_TIMEOUT_MS });
    const thumbnailUrl = await page.locator('img').first().getAttribute('src');
    if (!thumbnailUrl || !thumbnailUrl.includes('/api/live-media') || !thumbnailUrl.includes('type=image')) throw new SmokeError('Result & Library', 'archive_thumbnail_not_image_proxy');
  } catch (error) {
    if (error instanceof SmokeError) throw error;
    throw new SmokeError('Result & Library', 'browser_playback_download_reload_failed');
  } finally { await browser?.close(); }
}

async function expectAttribute(locator, name, expected) {
  const deadline = Date.now() + REQUEST_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const value = await locator.getAttribute(name);
    if (value && expected.test(value)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new SmokeError('Result & Library', 'browser_proxy_playback_not_selected');
}

async function main() {
  const preview = process.env.IGA_PREVIEW_URL?.trim();
  const sourceImage = process.env.LIVE_SMOKE_SOURCE_IMAGE_URL?.trim();
  if (!preview || !sourceImage) {
    console.error('smoke:live blocked (prerequisite): IGA_PREVIEW_URL and LIVE_SMOKE_SOURCE_IMAGE_URL are required. No request was made.');
    process.exitCode = 1;
    return;
  }
  let base;
  try { base = baseUrl(preview); } catch (error) { console.error(`smoke:live failed (${error.category}): ${error.message}`); process.exitCode = 1; return; }
  const product = { imageUrl: sourceImage, imageSource: 'url', name: 'Live smoke product', description: 'A lightweight skincare ritual with a calm, considered finish.', brandNotes: 'Keep the product as the visual focus.', platform: 'TikTok', style: 'Clean Luxury', duration: '15s', language: 'English' };
  const outcomes = { text: 'not-run', 'image/keyframes': 'not-run', video: 'not-run', 'Result & Library': 'not-run' };
  try {
    const scriptResponse = assertLive('text', await requestJson(endpoint(base, '/api/generate-script'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: PROJECT_ID, product, demoMode: false, liveDemo: true }) }, 'text'));
    const script = assertScript(scriptResponse); outcomes.text = 'passed';
    const keyframeResponse = assertLive('image/keyframes', await requestJson(endpoint(base, '/api/generate-keyframes'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: PROJECT_ID, product, script, demoMode: false, liveDemo: true }) }, 'image/keyframes'));
    const keyframes = assertKeyframes(keyframeResponse); outcomes['image/keyframes'] = 'passed';
    const videoResponse = assertLive('video', await requestJson(endpoint(base, '/api/generate-video'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: PROJECT_ID, product, script, keyframes, demoMode: false, liveDemo: true }) }, 'video'));
    if (videoResponse.status !== 'queued' || typeof videoResponse.statusUrl !== 'string') throw new SmokeError('video', 'task_not_queued');
    const result = await poll(videoResponse.statusUrl, Date.now() + 10 * 60 * 1_000);
    if (!result.videos?.[0]?.videoUrl || !result.videos[0].proxyUrl) throw new SmokeError('video', 'terminal_media_missing');
    assertMedia('video', result.videos[0].videoUrl, 'video'); assertMedia('video', result.videos[0].proxyUrl, 'video');
    outcomes.video = 'passed';
    await verifyBrowser(base, product, script, keyframes, result); outcomes['Result & Library'] = 'passed';
    console.log(JSON.stringify({ projectId: PROJECT_ID, outcomes }));
  } catch (error) {
    console.error(`smoke:live failed (${error.category || 'unknown'}): ${error.message || 'public_error'}`);
    console.error(JSON.stringify({ projectId: PROJECT_ID, outcomes }));
    process.exitCode = 1;
  }
}
main();
