import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  ANCHOR_ALIGNMENT,
  MIN_MARGIN_RATIO,
  computeSingleLayout,
  type Anchor,
} from '../watermarkLayout';

const ANCHORS = Object.keys(ANCHOR_ALIGNMENT) as Anchor[];
const EPS = 1e-9;

// Feature: id-document-watermark, Property 2: Posisi Single_Mode selalu berada dalam batas kanvas dengan margin minimum
describe('Property 2: Posisi Single_Mode dalam batas kanvas dengan margin minimum', () => {
  it('**Validates: Requirements 4.8, 10.6**', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 20000 }),
        fc.integer({ min: 1, max: 20000 }),
        fc.constantFrom(...ANCHORS),
        fc.double({ min: 0.01, max: 10, noNaN: true }),
        (width, height, anchor, sizeScale) => {
          const { x, y, fontSizePx } = computeSingleLayout({ width, height }, anchor, sizeScale);
          const margin = Math.min(width, height) * MIN_MARGIN_RATIO;
          const { textAlign, textBaseline } = ANCHOR_ALIGNMENT[anchor];

          expect(Number.isFinite(fontSizePx) && fontSizePx > 0).toBe(true);

          // Never outside the canvas.
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(width);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(height);

          // Margin on the sides relevant to the anchor.
          if (textAlign === 'left') expect(x).toBeGreaterThanOrEqual(margin - EPS);
          if (textAlign === 'right') expect(width - x).toBeGreaterThanOrEqual(margin - EPS);
          if (textAlign === 'center') expect(x).toBeCloseTo(width / 2, 6);
          if (textBaseline === 'top') expect(y).toBeGreaterThanOrEqual(margin - EPS);
          if (textBaseline === 'bottom') expect(height - y).toBeGreaterThanOrEqual(margin - EPS);
          if (textBaseline === 'middle') expect(y).toBeCloseTo(height / 2, 6);
        },
      ),
      { numRuns: 200 },
    );
  });
});
