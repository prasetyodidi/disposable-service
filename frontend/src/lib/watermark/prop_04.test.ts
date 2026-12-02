import { describe, it } from 'vitest';
import fc from 'fast-check';
import { computeFontSizePx } from '../watermarkLayout';

const dim = fc.integer({ min: 1, max: 20000 });
const canvas = fc.record({ width: dim, height: dim });
const scale = fc.double({ min: 0.01, max: 10, noNaN: true });

describe('Property 4: Ukuran font proporsional terhadap sisi terpendek', () => {
  // Feature: id-document-watermark, Property 4: Ukuran font proporsional terhadap sisi terpendek
  it('rasio font / sisi terpendek sama lintas ukuran kanvas untuk sizeScale yang sama', () => {
    fc.assert(
      fc.property(canvas, canvas, scale, (a, b, s) => {
        const ratioA = computeFontSizePx(a, s) / Math.min(a.width, a.height);
        const ratioB = computeFontSizePx(b, s) / Math.min(b.width, b.height);
        // Toleransi pembulatan: satu piksel pada sisi terpendek terkecil (1 px) diabaikan,
        // rasio dibandingkan secara relatif.
        return Math.abs(ratioA - ratioB) <= 1e-9 * Math.max(ratioA, ratioB, 1e-12);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: id-document-watermark, Property 4: Ukuran font proporsional terhadap sisi terpendek
  it('monoton naik (non-decreasing) terhadap sizeScale pada kanvas tetap', () => {
    fc.assert(
      fc.property(canvas, scale, scale, (c, s1, s2) => {
        const lo = Math.min(s1, s2);
        const hi = Math.max(s1, s2);
        return computeFontSizePx(c, lo) <= computeFontSizePx(c, hi);
      }),
      { numRuns: 200 },
    );
  });
});
