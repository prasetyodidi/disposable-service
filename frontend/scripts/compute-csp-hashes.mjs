import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const QUOTED_RE = /"[^"]*"|'[^']*'/g;
const SRC_ATTR_RE = /(?:^|\s)src(?=\s|=|$)/i;

function hasSrcAttribute(attrs) {
  return SRC_ATTR_RE.test(attrs.replace(QUOTED_RE, '""'));
}

/**
 * Reads every dist/*.html, hashes the content of each inline <script>
 * (no src attribute), writes the sorted unique list to dist/csp-hashes.json
 * and returns it.
 */
export function computeHashes(distDir) {
  if (!existsSync(distDir) || !statSync(distDir).isDirectory()) {
    throw new Error(`dist directory not found: ${distDir}`);
  }

  const hashes = new Set();
  const htmlFiles = readdirSync(distDir).filter((name) => name.endsWith('.html'));

  for (const name of htmlFiles) {
    const html = readFileSync(join(distDir, name), 'utf8');
    for (const match of html.matchAll(SCRIPT_RE)) {
      if (hasSrcAttribute(match[1])) continue;
      const digest = createHash('sha256').update(match[2], 'utf8').digest('base64');
      hashes.add(`sha256-${digest}`);
    }
  }

  const sorted = [...hashes].sort();
  writeFileSync(join(distDir, 'csp-hashes.json'), `${JSON.stringify(sorted, null, 2)}\n`);
  return sorted;
}

function main() {
  const distDir = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
  try {
    const hashes = computeHashes(distDir);
    console.log(`csp-hashes: wrote ${hashes.length} hash(es) to dist/csp-hashes.json`);
  } catch (err) {
    console.error(`csp-hashes: ${err.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
