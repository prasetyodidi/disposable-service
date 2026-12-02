import { describe, it } from 'vitest';
import * as fc from 'fast-check';
import { computeTileLayout } from '../watermarkLayout';

const EPS = 1e-6;

function uniqueSorted(values: number[]): number[] {
  return Array.from(new Set(values)).sort((a, b) => a - b);
}

function nearestDistance(sorted: number[], target: number): number {
  return Math.min(...sorted.map((v) => Math.abs(v - target)));
}

function assertConstantPitch(sorted: number[]): number {
  if (sorted.length < 2) return Infinity;
  const pitch = sorted[1] - sorted[0];
  if (!(pitch > 0)) throw new Error('pitch must be positive');
  for (let i = 1; i < sorted.length; i++) {
    const diff = sorted[i] - sorted[i - 1];
    if (Math.abs(diff - pitch) > EPS * Math.max(1, pitch)) {
      throw new Error(`pitch not constant: ${diff} vs ${pitch}`);
    }
  }
  return pitch;
}

describe('Property 3: Tiled_Mode grid', () => {
  // Feature: id-document-watermark, Property 3: Grid Tiled_Mode menutupi seluruh kanvas tanpa celah berlebih
  it('covers the whole canvas with constant pitch on both axes', () => {
    // Bounds keep the cell count manageable (font >= ~1.35 px, canvas <= 4000 px).
    fc.assert(
      fc.property(
        fc.integer({ min: 100, max: 4000 }),
        fc.integer({ min: 100, max: 4000 }),
        fc.double({ min: 0.3, max: 10, noNaN: true }),
        (width, height, sizeScale) => {
          const cells = computeTileLayout({ width, height }, sizeScale);
          if (cells.length === 0) return false;

          const xs = uniqueSorted(cells.map((c) => c.x));
          const ys = uniqueSorted(cells.map((c) => c.y));

          const pitchX = assertConstantPitch(xs);
          const pitchY = assertConstantPitch(ys);
          if (!Number.isFinite(pitchX) || !Number.isFinite(pitchY)) return false;

          // Full grid: every (x, y) combination exists.
          if (cells.length !== xs.length * ys.length) return false;

          // Distance from each canvas edge to the nearest cell is at most one pitch.
          return (
            nearestDistance(xs, 0) <= pitchX + EPS &&
            nearestDistance(xs, width) <= pitchX + EPS &&
            nearestDistance(ys, 0) <= pitchY + EPS &&
            nearestDistance(ys, height) <= pitchY + EPS
          );
        },
      ),
      { numRuns: 100 },
    );
  });
});
