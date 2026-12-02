// Validates: Requirements 8.4, 8.5, 8.7
// Audits build output (dist/*.html) and React sources against the CSP of Req 8.1
// (default-src 'self'; script-src 'self' + hashes; img-src 'self' blob: data:; object-src 'none').
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const FRONTEND = resolve(__dirname, '../..');
const DIST = join(FRONTEND, 'dist');
const COMPONENTS = join(FRONTEND, 'src/components');
const hasDist = existsSync(DIST) && existsSync(join(DIST, 'csp-hashes.json'));

/**
 * Explicit exceptions. Each entry is a known finding that has been reported to the user.
 * `default-src 'self'` also governs style-src, so an inline <style> block is blocked by the browser.
 */
const INLINE_STYLE_EXCEPTIONS = [
  // Still injected by Astro for every page that hydrates an island, and blocked harmlessly by the CSP
  // (no 'unsafe-inline' in style-src). The equivalent rule lives in src/styles/global.css, so layout is correct.
  'astro-island,astro-slot,astro-static-slot{display:contents}',
];
/** React `style={{...}}` is applied via the CSSOM (element.style), which CSP does not block. */
const REACT_STYLE_PROP_FILES = [
  'FloatingMonitor.tsx',
  'PdfToMarkdown.tsx',
  'ServerMonitor.tsx',
];

function walk(dir: string, pred: (f: string) => boolean): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p, pred));
    else if (pred(p)) out.push(p);
  }
  return out;
}

const htmlFiles = hasDist ? readdirSync(DIST).filter((f) => f.endsWith('.html')) : [];
const read = (f: string) => readFileSync(join(DIST, f), 'utf8');
const isExternal = (u: string) => /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(u.trim()) || /^https?:/i.test(u.trim());
const attrValues = (html: string, tag: string, attr: string) => {
  const out: string[] = [];
  const re = new RegExp(`<${tag}\\b[^>]*?\\s${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'gi');
  for (const m of html.matchAll(re)) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
};

describe.skipIf(!hasDist)('CSP compatibility of dist/*.html', () => {
  it('finds at least one HTML page', () => {
    expect(htmlFiles.length).toBeGreaterThan(0);
  });

  it.each(htmlFiles)('%s: no external script/link/img/@import', (f) => {
    const html = read(f);
    for (const tag of [['script', 'src'], ['link', 'href'], ['img', 'src']] as const) {
      for (const v of attrValues(html, tag[0], tag[1])) expect(isExternal(v), `${tag[0]} ${v}`).toBe(false);
    }
    expect(html).not.toMatch(/@import/i);
  });

  it.each(htmlFiles)('%s: no inline event handlers or javascript: URLs', (f) => {
    const html = read(f);
    // Strip script/style bodies so JS source text is not mistaken for markup.
    const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '<script></script>').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '<style></style>');
    expect(markup).not.toMatch(/<[a-z][^>]*\son[a-z]+\s*=/i);
    expect(markup).not.toMatch(/javascript:/i);
  });

  it.each(htmlFiles)('%s: no iframe/object/embed', (f) => {
    expect(read(f)).not.toMatch(/<(iframe|object|embed)\b/i);
  });

  it.each(htmlFiles)('%s: every inline script is hashed in csp-hashes.json', (f) => {
    const hashes: string[] = JSON.parse(readFileSync(join(DIST, 'csp-hashes.json'), 'utf8'));
    for (const m of read(f).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (/\ssrc\s*=/i.test(m[1])) continue;
      const h = `sha256-${createHash('sha256').update(m[2], 'utf8').digest('base64')}`;
      expect(hashes).toContain(h);
    }
  });

  it.each(htmlFiles)('%s: no style= attribute and no data: fonts/images in static HTML', (f) => {
    const html = read(f);
    const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
    expect(markup).not.toMatch(/<[a-z][^>]*\sstyle\s*=/i);
    expect(markup).not.toMatch(/\b(?:src|href|srcset)\s*=\s*["']?\s*data:/i);
  });

  it.each(htmlFiles)('%s: inline <style> blocks are only the explicitly known exceptions', (f) => {
    for (const m of read(f).matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
      expect(INLINE_STYLE_EXCEPTIONS, `unexpected inline <style>: ${m[1].slice(0, 80)}`).toContain(m[1]);
    }
  });

  it('built CSS files contain no @import, external url() or data: fonts', () => {
    const assets = join(DIST, '_astro');
    if (!existsSync(assets)) return;
    for (const p of walk(assets, (x) => x.endsWith('.css'))) {
      const css = readFileSync(p, 'utf8');
      expect(css).not.toMatch(/@import/i);
      expect(css).not.toMatch(/url\(\s*["']?(?:https?:)?\/\//i);
      expect(css).not.toMatch(/@font-face[^}]*url\(\s*["']?data:/i);
    }
  });
});

describe('astro-island layout under CSP', () => {
  it('global.css provides display:contents for astro-island/slot elements', () => {
    const css = readFileSync(join(FRONTEND, 'src/styles/global.css'), 'utf8').replace(/\s+/g, '');
    expect(css).toContain('astro-island,astro-slot,astro-static-slot{display:contents;}');
  });
});

describe('CSP compatibility of src/components/**/*.tsx', () => {
  const sources = walk(COMPONENTS, (f) => f.endsWith('.tsx') && !/\.test\.tsx$/.test(f));

  it('has component sources to scan', () => {
    expect(sources.length).toBeGreaterThan(0);
  });

  it.each([
    ['dangerouslySetInnerHTML', /dangerouslySetInnerHTML/],
    ['eval()', /(?<![\w.])eval\s*\(/],
    ['new Function', /new\s+Function\s*\(/],
    ['<iframe/<object/<embed', /<(iframe|object|embed)\b/],
    ['<style> element', /<style\b/],
    ['srcDoc', /\bsrcDoc\s*=/],
    ['javascript: URL', /javascript:/],
    ['external http(s) URL in src/href', /\b(?:src|href)\s*=\s*["'{`]*\s*https?:\/\//],
    ['@import', /@import/],
  ])('no %s', (_name, re) => {
    const offenders = sources.filter((f) => re.test(readFileSync(f, 'utf8'))).map((f) => f.replace(FRONTEND, ''));
    expect(offenders).toEqual([]);
  });

  it('data: URLs are not used as static src/href (blob:/data: images are allowed by img-src only)', () => {
    const offenders = sources
      .filter((f) => /\b(?:src|href)\s*=\s*["']data:/.test(readFileSync(f, 'utf8')))
      .map((f) => f.replace(FRONTEND, ''));
    expect(offenders).toEqual([]);
  });

  it('style={{...}} props appear only in the audited exception list (CSSOM, not blocked by CSP)', () => {
    const offenders = sources
      .filter((f) => /\bstyle=\{\{/.test(readFileSync(f, 'utf8')))
      .map((f) => f.split('/').pop()!)
      .filter((n) => !REACT_STYLE_PROP_FILES.includes(n));
    expect(offenders).toEqual([]);
  });

  it('no static style="..." string attribute (would be blocked as inline style)', () => {
    const offenders = sources.filter((f) => /\sstyle\s*=\s*"/.test(readFileSync(f, 'utf8'))).map((f) => f.replace(FRONTEND, ''));
    expect(offenders).toEqual([]);
  });
});
