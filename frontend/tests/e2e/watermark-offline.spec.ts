import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  FIXTURE_JPEG,
  activeObjectUrls,
  imageSize,
  login,
  parseExif,
  trackObjectUrls,
} from './helpers';

const FIXTURE_NAME = 'exif-gps-sample';

test.describe('Watermark offline', () => {
  test('fixture really carries EXIF Orientation 6, Make, Model and GPS', () => {
    const fixture = new Uint8Array(readFileSync(FIXTURE_JPEG));
    const exif = parseExif(fixture);
    expect(exif.isJpeg).toBe(true);
    expect(exif.orientation).toBe(6);
    expect(exif.make).toBeTruthy();
    expect(exif.model).toBeTruthy();
    expect(exif.hasGps).toBe(true);
    // Stored 96x64; Orientation 6 (rotate 90 CW) displays as 64x96.
    expect(imageSize(fixture)).toEqual({ width: 96, height: 64 });
  });

  test('edits and downloads with zero network requests and no metadata or leftovers', async ({ page }) => {
    await trackObjectUrls(page);
    await login(page.context().request);
    await page.goto('/watermark');

    const fileInput = page.getByTestId('file-input');
    await fileInput.waitFor({ state: 'attached' });
    await expect(page.getByTestId('dropzone')).toBeVisible();

    const requests: string[] = [];
    page.on('request', (req) => requests.push(req.url()));

    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    requests.length = 0;

    // Upload; the editor must show the EXIF-oriented size (64x96, not the stored 96x64).
    await fileInput.setInputFiles(FIXTURE_JPEG);
    await expect(page.getByTestId('file-caption')).toContainText('64 × 96 px');

    // Edit text, opacity and mode.
    await page.locator('#wm-text').fill('Untuk keperluan bank 2025');
    await page.locator('#wm-opacity').fill('50');
    await page.getByRole('radio', { name: /Tunggal/ }).check();
    await page.getByRole('radio', { name: 'Tengah bawah' }).click();
    await page.getByRole('radio', { name: /Berulang/ }).check();

    // Download.
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^watermarked-\d{8}-\d{6}\.jpg$/);
    const savedPath = await download.path();
    const bytes = new Uint8Array(readFileSync(savedPath));
    expect(bytes.length).toBeGreaterThan(0);

    const exif = parseExif(bytes);
    expect(exif.isJpeg).toBe(true);
    expect(exif.hasExif).toBe(false);
    expect(exif.hasGps).toBe(false);
    expect(exif.make).toBeUndefined();
    expect(exif.model).toBeUndefined();
    expect(exif.orientation).toBeUndefined();
    expect(exif.tags).toEqual([]);
    expect(imageSize(bytes)).toEqual({ width: 64, height: 96 });

    // Reset.
    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(page.getByTestId('file-caption')).toHaveCount(0);
    await expect.poll(() => activeObjectUrls(page)).toBe(0);

    // No request at all while offline, including Reset, and no EventSource traffic.
    expect(requests).toEqual([]);
    expect(requests.filter((u) => /\/api\/apps\/monitor\/stream|\/api\/burn\/events/.test(u))).toEqual([]);

    // Nothing image- or filename-related persisted in the browser.
    const leftovers = await page.evaluate(async () => {
      const dump: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)!;
        dump.push(k, localStorage.getItem(k) ?? '');
      }
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i)!;
        dump.push(k, sessionStorage.getItem(k) ?? '');
      }
      const dbs = await indexedDB.databases();
      const caches_ = await caches.keys();
      return { dump: dump.join('\n'), dbs: dbs.length, caches: caches_.length };
    });
    expect(leftovers.dump).not.toContain(FIXTURE_NAME);
    expect(leftovers.dump).not.toMatch(/data:image|blob:|base64/i);
    expect(leftovers.dbs).toBe(0);
    expect(leftovers.caches).toBe(0);

    const cookies = await page.context().cookies();
    for (const c of cookies.filter((c) => c.expires !== -1)) {
      // Persistent cookies must not carry image data or the file name.
      expect(c.name + c.value).not.toContain(FIXTURE_NAME);
      expect(c.value).not.toMatch(/data:image|blob:/i);
    }
  });

  test('without a session /watermark redirects to login and the editor is not shown', async ({ browser, request }) => {
    await login(request); // makes sure the workspace is claimed, so the redirect target is /login
    const context = await browser.newContext({ baseURL: 'http://localhost:8099' });
    const page = await context.newPage();
    try {
      await page.goto('/watermark');
      await page.waitForURL(/\/login$/, { timeout: 1000 });
      await expect(page.getByTestId('file-input')).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Watermark Dokumen' })).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});
