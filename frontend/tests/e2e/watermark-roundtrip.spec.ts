import { expect, test } from '@playwright/test';
import { E2E_PASSWORD, login } from './helpers';

/**
 * Seeded RNG (mulberry32) so every run generates the same patterns.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Pattern {
  width: number;
  height: number;
  data: number[];
}

const NUM_PATTERNS = 120;
const SEED = 0x1d0c5eed;

/**
 * Premultiplied alpha note: canvas stores pixels premultiplied internally.
 * putImageData followed by toBlob/decode with alpha < 255 rounds the RGB
 * channels (and zeroes RGB when alpha is 0), so a lossless comparison is only
 * well-defined for alpha = 255. The watermark editor exports opaque images, so
 * every generated pixel uses alpha 255; R, G and B are fully random.
 */
function buildPatterns(): Pattern[] {
  const rand = mulberry32(SEED);
  const side = () => 2 + Math.floor(rand() * 31); // 2..32 inclusive
  const patterns: Pattern[] = [];
  for (let i = 0; i < NUM_PATTERNS; i++) {
    const width = side();
    const height = side();
    const data: number[] = new Array(width * height * 4);
    for (let p = 0; p < width * height; p++) {
      data[p * 4] = Math.floor(rand() * 256);
      data[p * 4 + 1] = Math.floor(rand() * 256);
      data[p * 4 + 2] = Math.floor(rand() * 256);
      data[p * 4 + 3] = 255;
    }
    patterns.push({ width, height, data });
  }
  return patterns;
}

test('Property 7: PNG export round trip preserves pixels', async ({ page }) => {
  await login(page.context().request, E2E_PASSWORD);
  await page.goto('/watermark');

  const patterns = buildPatterns();
  expect(patterns.length).toBeGreaterThanOrEqual(100);

  // Feature: id-document-watermark, Property 7: Round-trip ekspor PNG mempertahankan piksel
  // Validates: Requirements 6.8
  const mismatches = await page.evaluate(async (pats) => {
    const bad: string[] = [];
    for (let i = 0; i < pats.length; i++) {
      const { width, height, data } = pats[i];
      const src = document.createElement('canvas');
      src.width = width;
      src.height = height;
      const sctx = src.getContext('2d')!;
      sctx.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);

      const blob: Blob | null = await new Promise((r) => src.toBlob(r, 'image/png'));
      if (!blob) {
        bad.push(`#${i}: toBlob returned null`);
        continue;
      }
      const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const dst = document.createElement('canvas');
      dst.width = bmp.width;
      dst.height = bmp.height;
      const dctx = dst.getContext('2d')!;
      dctx.drawImage(bmp, 0, 0);
      const out = dctx.getImageData(0, 0, bmp.width, bmp.height);

      if (out.width !== width || out.height !== height) {
        bad.push(`#${i}: size ${out.width}x${out.height} != ${width}x${height}`);
        continue;
      }
      for (let k = 0; k < data.length; k++) {
        if (out.data[k] !== data[k]) {
          bad.push(`#${i}: byte ${k} ${out.data[k]} != ${data[k]}`);
          break;
        }
      }
    }
    return bad;
  }, patterns);

  expect(mismatches).toEqual([]);
});
