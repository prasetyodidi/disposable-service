import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  computeSingleLayout,
  computeTileLayout,
  type Anchor,
} from '../watermarkLayout';

const anchors: Anchor[] = [
  'top-left',
  'top-center',
  'top-right',
  'center-left',
  'center',
  'center-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

const canvasArb = fc.record({
  width: fc.integer({ min: 64, max: 4000 }),
  height: fc.integer({ min: 64, max: 4000 }),
});
const scaleArb = fc.double({ min: 0.5, max: 3, noNaN: true });

describe('Property 5: Determinisme layout murni', () => {
  it('dua panggilan dengan argumen sama menghasilkan hasil identik', () => {
    // Feature: id-document-watermark, Property 5: Determinisme layout murni
    // Validates: Requirements 4.14
    fc.assert(
      fc.property(canvasArb, fc.constantFrom(...anchors), scaleArb, (canvas, anchor, scale) => {
        expect(computeSingleLayout(canvas, anchor, scale)).toEqual(
          computeSingleLayout(canvas, anchor, scale),
        );
        expect(computeTileLayout(canvas, scale)).toEqual(computeTileLayout(canvas, scale));
      }),
      { numRuns: 100 },
    );
  });
});
