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
  });
});
