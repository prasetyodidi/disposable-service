import { describe, expect, it } from 'vitest';
import {
  BASE_FONT_RATIO,
  DEFAULT_CONFIG,
  clampOpacity,
  clampRotation,
  computeFontSizePx,
  computeSingleLayout,
  computeTileLayout,
  type Anchor,
} from './watermarkLayout';

describe('DEFAULT_CONFIG (Req 4.3)', () => {
  it('uses tiled mode, opacity 0.30, rotation -30, center anchor, scale 1.0', () => {
    expect(DEFAULT_CONFIG.mode).toBe('tiled');
    expect(DEFAULT_CONFIG.opacity).toBe(0.3);
    expect(DEFAULT_CONFIG.rotationDeg).toBe(-30);
    expect(DEFAULT_CONFIG.anchor).toBe('center');
    expect(DEFAULT_CONFIG.sizeScale).toBe(1.0);
  });
});

describe('clamping (Req 4.4)', () => {
  it('clamps opacity to 0.05..0.80', () => {
    expect(clampOpacity(0)).toBe(0.05);
    expect(clampOpacity(1)).toBe(0.8);
    expect(clampOpacity(0.5)).toBe(0.5);
  });

  it('clamps rotation to -90..90', () => {
    expect(clampRotation(-200)).toBe(-90);
    expect(clampRotation(200)).toBe(90);
    expect(clampRotation(45)).toBe(45);
  });
});

describe('computeSingleLayout (Req 4.8)', () => {
  const canvas = { width: 1000, height: 500 };
  const margin = 500 * 0.02;
  const cases: Array<[Anchor, number, number]> = [
    ['top-left', margin, margin],
    ['top-center', 500, margin],
    ['top-right', 1000 - margin, margin],
    ['center-left', margin, 250],
    ['center', 500, 250],
    ['center-right', 1000 - margin, 250],
    ['bottom-left', margin, 500 - margin],
    ['bottom-center', 500, 500 - margin],
    ['bottom-right', 1000 - margin, 500 - margin],
  ];

  it.each(cases)('places anchor %s at (%d, %d)', (anchor, x, y) => {
    const p = computeSingleLayout(canvas, anchor, 1);
    expect(p.x).toBeCloseTo(x);
    expect(p.y).toBeCloseTo(y);
    expect(p.fontSizePx).toBeCloseTo(500 * BASE_FONT_RATIO);
  });

  it('scales font size with extreme sizeScale while keeping the point in the canvas', () => {
    const small = computeSingleLayout(canvas, 'bottom-right', 0.01);
    const large = computeSingleLayout(canvas, 'bottom-right', 10);
    expect(small.fontSizePx).toBeCloseTo(500 * BASE_FONT_RATIO * 0.01);
    expect(large.fontSizePx).toBeCloseTo(500 * BASE_FONT_RATIO * 10);
    for (const p of [small, large]) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(1000);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(500);
    }
  });

  it('uses the same margin on both axes for a square canvas', () => {
    const p = computeSingleLayout({ width: 800, height: 800 }, 'top-left', 1);
    expect(p.x).toBeCloseTo(16);
    expect(p.y).toBeCloseTo(16);
  });

  it('derives margin from the shortest side on a very elongated canvas', () => {
    const p = computeSingleLayout({ width: 20000, height: 100 }, 'top-left', 1);
    expect(p.x).toBeCloseTo(2);
    expect(p.y).toBeCloseTo(2);
    expect(p.fontSizePx).toBeCloseTo(100 * BASE_FONT_RATIO);
  });
});

describe('computeFontSizePx', () => {
  it('is proportional to the shortest side', () => {
    expect(computeFontSizePx({ width: 2000, height: 1000 }, 2)).toBeCloseTo(1000 * BASE_FONT_RATIO * 2);
  });
});

describe('computeTileLayout', () => {
  it('covers a square canvas, including half cells outside the edges', () => {
    const cells = computeTileLayout({ width: 1000, height: 1000 }, 1);
    expect(cells.length).toBeGreaterThan(0);
    expect(Math.min(...cells.map((c) => c.x))).toBeLessThan(0);
    expect(Math.max(...cells.map((c) => c.x))).toBeGreaterThanOrEqual(1000);
    expect(Math.min(...cells.map((c) => c.y))).toBeLessThan(0);
    expect(Math.max(...cells.map((c) => c.y))).toBeGreaterThanOrEqual(1000);
  });

  it('handles a very elongated canvas and returns [] for degenerate input', () => {
    expect(computeTileLayout({ width: 20000, height: 50 }, 1).length).toBeGreaterThan(0);
    expect(computeTileLayout({ width: 0, height: 100 }, 1)).toEqual([]);
    expect(computeTileLayout({ width: 100, height: 100 }, 0)).toEqual([]);
  });
});
