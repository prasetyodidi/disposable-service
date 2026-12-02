import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  MAX_MEGAPIXELS,
  MAX_UPLOAD_BYTES,
  validateImageDimensions,
  validateWatermarkFileMeta,
} from '../validateWatermarkFile';

const SUPPORTED = ['image/jpeg', 'image/png', 'image/webp'];

const sizeArb = fc.oneof(
  fc.integer({ min: -5, max: 5 }),
  fc.integer({ min: MAX_UPLOAD_BYTES - 5, max: MAX_UPLOAD_BYTES + 5 }),
  fc.integer({ min: -1000, max: MAX_UPLOAD_BYTES * 2 }),
);

const dimArb = fc.oneof(
  fc.integer({ min: 1, max: 20000 }),
  fc.integer({ min: 4000, max: 10000 }),
);

describe('Property 9: Validasi ukuran dan resolusi berbanding lurus dengan ambang batas', () => {
  // Feature: id-document-watermark, Property 9: Validasi ukuran dan resolusi berbanding lurus dengan ambang batas
  it('validateWatermarkFileMeta menerima iff 1 <= size <= MAX_UPLOAD_BYTES (MIME didukung)', () => {
    fc.assert(
      fc.property(fc.constantFrom(...SUPPORTED), sizeArb, (type, size) => {
        const expected = size >= 1 && size <= MAX_UPLOAD_BYTES;
        expect(validateWatermarkFileMeta({ type, size }).ok).toBe(expected);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: id-document-watermark, Property 9: Validasi ukuran dan resolusi berbanding lurus dengan ambang batas
  it('validateImageDimensions menerima iff w*h <= MAX_MEGAPIXELS', () => {
    fc.assert(
      fc.property(dimArb, dimArb, (w, h) => {
        const expected = w * h <= MAX_MEGAPIXELS;
        expect(validateImageDimensions(w, h).ok).toBe(expected);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: id-document-watermark, Property 9: Validasi ukuran dan resolusi berbanding lurus dengan ambang batas
  it('batas tepat: diterima pada ambang, ditolak satu di atasnya', () => {
    fc.assert(
      fc.property(fc.constantFrom(...SUPPORTED), (type) => {
        expect(validateWatermarkFileMeta({ type, size: MAX_UPLOAD_BYTES }).ok).toBe(true);
        expect(validateWatermarkFileMeta({ type, size: MAX_UPLOAD_BYTES + 1 }).ok).toBe(false);
        expect(validateWatermarkFileMeta({ type, size: 0 }).ok).toBe(false);
        expect(validateImageDimensions(8000, 5000).ok).toBe(true);
        expect(validateImageDimensions(8000, 5001).ok).toBe(false);
      }),
      { numRuns: 100 },
    );
  });
});
