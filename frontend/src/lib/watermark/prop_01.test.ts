import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  clampOpacity,
  clampRotation,
  OPACITY_MIN,
  OPACITY_MAX,
  ROTATION_MIN_DEG,
  ROTATION_MAX_DEG,
} from '../watermarkLayout';

describe('Property 1: Pembatasan rentang', () => {
  it('clampOpacity dan clampRotation berada dalam batas dan idempoten', () => {
    // Feature: id-document-watermark, Property 1: Pembatasan rentang bersifat dalam-batas dan idempoten
    fc.assert(
      fc.property(fc.float({ noNaN: true }), (v) => {
        const o = clampOpacity(v);
        expect(o).toBeGreaterThanOrEqual(OPACITY_MIN);
        expect(o).toBeLessThanOrEqual(OPACITY_MAX);
        expect(clampOpacity(o)).toBe(o);

        const r = clampRotation(v);
        expect(r).toBeGreaterThanOrEqual(ROTATION_MIN_DEG);
        expect(r).toBeLessThanOrEqual(ROTATION_MAX_DEG);
        expect(clampRotation(r)).toBe(r);
      }),
      { numRuns: 200 },
    );
  });
});
