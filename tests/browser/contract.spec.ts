import { existsSync } from 'node:fs';
import { test, expect } from '@playwright/test';

const browserInstalled = existsSync(process.env.PLAYWRIGHT_BROWSERS_PATH && process.env.PLAYWRIGHT_BROWSERS_PATH !== '0'
  ? `${process.env.PLAYWRIGHT_BROWSERS_PATH}/chromium-1124/chrome-win/chrome.exe`
  : `${process.env.LOCALAPPDATA || ''}/ms-playwright/chromium-1124/chrome-win/chrome.exe`);

test.describe('wizard browser contract', () => {
  test('uses the application availability endpoint without external requests', async ({ request }) => {
    const response = await request.get('/api/selection-availability?demoMode=true');
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    expect(await response.json()).toMatchObject({ contractVersion: 'selection-v1', platformMode: 'demo' });
  });

  test('keeps malformed availability queries fail closed', async ({ request }) => {
    const response = await request.get('/api/selection-availability?demoMode=true&demoMode=true');
    expect(response.status()).toBe(400);
    expect((await response.json()).error.code).toBe('invalid_body');
  });

  test.describe('rendered wizard', () => {
    test.skip(!browserInstalled, 'Playwright Chromium is not installed in this environment');

    test('preserves the five-step wizard with mocked availability', async ({ page, baseURL }) => {
      const externalRequests: string[] = [];
      page.on('request', (request) => {
        if (!request.url().startsWith(baseURL || '')) externalRequests.push(request.url());
      });
      await page.goto('/create');
      await expect(page.getByText('Tell us about your product')).toBeVisible();
      await expect(page.locator('text=Product Input')).toBeVisible();
      await expect(page.locator('#platform')).toBeEnabled();
      expect(externalRequests).toEqual([]);
    });

    test('switches live playback to the proxy, downloads locally, and restores the browser archive', async ({ page }) => {
      const providerVideo = 'https://cdn.bytepluses.com/live-video.mp4';
      const proxyVideo = '/api/live-media?url=https%3A%2F%2Fcdn.bytepluses.com%2Flive-video.mp4&type=video';
      const state = {
        state: {
          version: 1,
          currentStep: 5,
          product: { imageUrl: 'https://images.example/product.jpg', imageSource: 'url', name: 'Live product', description: 'A product', brandNotes: '', platform: 'TikTok', style: 'Clean Luxury', duration: '15s', language: 'English' },
          script: { hook: 'Try this', body: 'A calm ritual.', cta: 'Shop now.', voiceover: 'A calm ritual.', seedancePrompt: 'A product reveal.', caption: 'A calm ritual.', hashtags: '#live' },
          keyframes: [{ id: 'live-kf-1', label: 'Hero Close-up', imageUrl: proxyVideo }, { id: 'live-kf-2', label: 'Lifestyle', imageUrl: proxyVideo }],
          selectedKeyframeIds: ['live-kf-1', 'live-kf-2'],
          generatedVideos: [{ id: 'live-video-1', title: 'Live product video', platform: 'TikTok', posterUrl: proxyVideo, videoUrl: providerVideo, proxyUrl: proxyVideo, caption: 'A calm ritual.', hashtags: '#live', createdAt: '2026-12-02T00:00:00.000Z', source: 'byteplus', status: 'success' }],
          demoMode: false,
          telemetry: { script: { source: 'byteplus', status: 'success' }, keyframes: { source: 'byteplus', status: 'success' }, video: { source: 'byteplus', status: 'success' } },
        },
        version: 1,
      };
      await page.route(providerVideo, (route) => route.abort());
      await page.route('**/api/live-media**', (route) => route.fulfill({ status: 200, contentType: 'video/mp4', body: 'live-video' }));
      await page.addInitScript((value) => window.localStorage.setItem('lumina-studio-wizard', JSON.stringify(value)), state);
      await page.goto('/create', { waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Your video is ready', { exact: true })).toBeVisible();
      await expect(page.getByText('Video Library', { exact: true })).toBeVisible();
      const video = page.locator('video').first();
      await video.evaluate((element) => element.dispatchEvent(new Event('error')));
      await expect(video).toHaveAttribute('src', /\/api\/live-media/);
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download', exact: true }).click();
      await expect(download).resolves.toBeTruthy();
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Video Library', { exact: true })).toBeVisible();
      await expect(page.getByText('Live product', { exact: false }).first()).toBeVisible();
    });
  });
});
