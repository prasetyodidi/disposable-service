import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { watermarkFilename } from '../watermarkFilename';

// Years 0001..9999 in local time so the pattern's 4-digit year holds
// (range kept away from the extremes to avoid timezone offset spill-over).
const validDate = fc
  .date({ min: new Date(Date.UTC(1000, 0, 2)), max: new Date(Date.UTC(9998, 11, 30)), noInvalidDate: true });

describe('Property 8: watermark download filename', () => {
  // Feature: id-document-watermark, Property 8: Nama berkas unduhan mengikuti pola tetap dan tidak memuat nama file asli
  it('matches the fixed pattern for any valid Date and format', () => {
    fc.assert(
      fc.property(validDate, fc.constantFrom<'png' | 'jpeg'>('png', 'jpeg'), (date, format) => {
        const name = watermarkFilename(date, format);
        expect(name).toMatch(/^watermarked-\d{8}-\d{6}\.(png|jpg)$/);
        expect(name.endsWith(format === 'png' ? '.png' : '.jpg')).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});
