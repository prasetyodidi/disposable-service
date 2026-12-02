import { test, expect, type Page, type Response } from '@playwright/test';
import { login } from './helpers';

// Requirements 8.1-8.5, 8.7: every page loads under the real CSP header with
// no violations, React islands hydrate, and security headers are present.

interface Violation {
  directive: string;
  blocked: string;
  sample: string;
}

declare global {
  interface Window {
    __cspViolations: Violation[];
  }
}

/**
 * KNOWN, DOCUMENTED violation (the only one filtered).
 *
 * Astro injects an inline `<style>astro-island,astro-slot,astro-static-slot{display:contents}</style>`
 * at runtime for client islands. The policy has no `style-src`, so it falls back to
 * `default-src 'self'`, which blocks inline styles. The equivalent rule is supplied by
 * `frontend/src/styles/global.css`, so rendering is unaffected. Matching is deliberately
 * narrow: `style-src-elem` directive with an inline blocked URI. Chromium reports no sample
 * for <style> elements, so `assertOnlyAstroStyle` also checks the DOM: the page must hold a
 * <style> that is exactly the astro-island rule, and at most one such violation is allowed.
 */
function isKnownAstroIslandStyle(v: Violation): boolean {
  return (
    v.directive === 'style-src-elem' && v.blocked === 'inline' && v.sample === ''
  );
}

async function remainingViolations(page: Page): Promise<Violation[]> {
  const all = await page.evaluate(() => window.__cspViolations);
  const known = all.filter(isKnownAstroIslandStyle);
  const rest = all.filter((v) => !isKnownAstroIslandStyle(v));
  if (known.length > 0) {
    expect(known).toHaveLength(1);
    const styleText = await page.evaluate(() =>
      Array.from(document.querySelectorAll('style')).map((el) => el.textContent ?? ''),
    );
    expect(styleText.some((t) => /^\s*astro-island,astro-slot,astro-static-slot\{display:contents\}\s*$/.test(t))).toBe(true);
  }
  return rest;
}

async function instrument(page: Page): Promise<string[]> {
  const consoleCsp: string[] = [];
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__cspViolations.push({
        directive: e.effectiveDirective,
        blocked: e.blockedURI,
        sample: e.sample ?? '',
      });
    });
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error' && msg.text().includes('Content Security Policy')) {
      consoleCsp.push(msg.text());
    }
  });
  return consoleCsp;
}

function expectSecurityHeaders(res: Response): void {
  const h = res.headers();
  const csp = h['content-security-policy'] ?? '';
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['referrer-policy']).toBeTruthy();
}

async function expectHydrated(page: Page): Promise<void> {
  const island = page.locator('astro-island').first();
  await expect(island).toBeAttached();
  // Astro removes the `ssr` attribute once the island has mounted.
  await expect(island).not.toHaveAttribute('ssr', /.*/, { timeout: 10_000 });
  // React rendered real content into the island.
  await expect
    .poll(() => island.evaluate((el) => el.querySelectorAll('*').length), { timeout: 10_000 })
    .toBeGreaterThan(3);
}

const AUTH_PAGES = ['/', '/pandoc', '/monitor', '/scrubber', '/redactor', '/pdf-to-markdown', '/watermark'];

for (const path of AUTH_PAGES) {
  test(`CSP: ${path} loads with a valid session without violations`, async ({ page }) => {
    const consoleCsp = await instrument(page);
    await login(page.context().request);
    const res = await page.goto(path);
    expect(res).not.toBeNull();
    expectSecurityHeaders(res!);
    expect(new URL(page.url()).pathname).toBe(path);
    await expectHydrated(page);
    await page.waitForLoadState('networkidle').catch(() => undefined);

    const violations = await remainingViolations(page);
    expect(violations).toEqual([]);
    expect(consoleCsp.filter((m) => !/style-src/.test(m))).toEqual([]);
  });
}

test('CSP: /login without a session loads without violations', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  const consoleCsp = await instrument(page);
  const res = await page.goto('/login');
  expect(res).not.toBeNull();
  expectSecurityHeaders(res!);
  expect(new URL(page.url()).pathname).toBe('/login');
  await expectHydrated(page);
  await expect(page.locator('input[type="password"]').first()).toBeVisible();
  await page.waitForLoadState('networkidle').catch(() => undefined);

  const violations = await remainingViolations(page);
  expect(violations).toEqual([]);
  expect(consoleCsp.filter((m) => !/style-src/.test(m))).toEqual([]);
  await context.close();
});

test('CSP: inline script without hash is blocked (policy is active)', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await instrument(page);
  await page.goto('/login');
  await expectHydrated(page);

  await page.evaluate(() => {
    const s = document.createElement('script');
    s.textContent = 'window.__injectedRan = true;';
    document.head.appendChild(s);
  });
  await expect
    .poll(() =>
      page.evaluate(() => window.__cspViolations.some((v) => v.directive.startsWith('script-src'))),
    )
    .toBe(true);
  expect(await page.evaluate(() => (window as unknown as { __injectedRan?: boolean }).__injectedRan)).toBeUndefined();
  await context.close();
});
