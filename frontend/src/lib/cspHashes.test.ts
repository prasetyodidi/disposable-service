// Validates: Requirements 8.3, 8.9
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { computeHashes } from '../../scripts/compute-csp-hashes.mjs';

const ref = (s: string) => `sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}`;

const tmpDirs: string[] = [];
function makeDist(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'csp-hashes-'));
  tmpDirs.push(dir);
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length) rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

describe('computeHashes (fixture HTML)', () => {
  it('matches the reference sha256 base64 of each inline script', () => {
    const a = 'window.a = 1;';
    const b = '\n  console.log("héllo");\n';
    const dir = makeDist({ 'a.html': `<html><script>${a}</script><script type="module">${b}</script></html>` });
    const result = computeHashes(dir);
    expect(result).toEqual([ref(a), ref(b)].sort());
    expect(JSON.parse(readFileSync(join(dir, 'csp-hashes.json'), 'utf8'))).toEqual(result);
  });

  it('ignores scripts with a src attribute', () => {
    const inline = 'var x = 1;';
    const dir = makeDist({
      'a.html': `<script src="/_astro/app.js"></script><script type="module" src='/x.js'>ignored()</script><script>${inline}</script>`,
    });
    expect(computeHashes(dir)).toEqual([ref(inline)]);
  });

  it('removes duplicates across scripts and files', () => {
    const s = 'same();';
    const dir = makeDist({
      'a.html': `<script>${s}</script><script>${s}</script>`,
      'b.html': `<script>${s}</script>`,
    });
    expect(computeHashes(dir)).toEqual([ref(s)]);
  });

  it('throws when the dist directory does not exist', () => {
    expect(() => computeHashes(join(tmpdir(), 'csp-hashes-missing-dir'))).toThrow(/not found/);
  });
});

const DIST = resolve(__dirname, '../../dist');
const hasBuild = existsSync(join(DIST, 'csp-hashes.json'));
if (!hasBuild) {
  console.warn(`cspHashes.test: skipping build check, ${DIST}/csp-hashes.json not found (run "npm run build" first)`);
}

describe.skipIf(!hasBuild)('dist build output', () => {
  it('lists a hash for every inline script in dist/*.html', () => {
    const listed = new Set<string>(JSON.parse(readFileSync(join(DIST, 'csp-hashes.json'), 'utf8')));
    const htmlFiles = readdirSync(DIST).filter((n) => n.endsWith('.html'));
    expect(htmlFiles.length).toBeGreaterThan(0);
    const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
    for (const name of htmlFiles) {
      const html = readFileSync(join(DIST, name), 'utf8');
      for (const m of html.matchAll(re)) {
        if (/(?:^|\s)src(?=\s|=|$)/i.test(m[1].replace(/"[^"]*"|'[^']*'/g, '""'))) continue;
        expect(listed.has(ref(m[2])), `${name}: missing hash for inline script`).toBe(true);
      }
    }
  });
});
