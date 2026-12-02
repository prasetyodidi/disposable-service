import { describe, expect, it, vi } from 'vitest';
import { contrastStrokeColor, drawWatermarkText } from './drawWatermark';
import { computeTileLayout, DEFAULT_CONFIG, type WatermarkConfig } from './watermarkLayout';

/** Spy ctx that records the ordered calls and the globalAlpha at each text call. */
function makeCtx() {
  const calls: string[] = [];
  const alphas: number[] = [];
  const rotations: number[] = [];
  const ctx = {
    globalAlpha: 1,
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn((r: number) => rotations.push(r)),
    strokeText: vi.fn(() => {
      calls.push('stroke');
      alphas.push(ctx.globalAlpha);
    }),
    fillText: vi.fn(() => {
      calls.push('fill');
      alphas.push(ctx.globalAlpha);
    }),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, spy: ctx, calls, alphas, rotations };
}

const SIZE = { width: 1000, height: 600 };
const cfg = (over: Partial<WatermarkConfig>): WatermarkConfig => ({
  ...DEFAULT_CONFIG,
  text: 'UNTUK KEPERLUAN BANK',
  ...over,
});

describe('drawWatermarkText', () => {
  it('draws stroke before fill for every text call (single mode)', () => {
    const { ctx, calls } = makeCtx();
    drawWatermarkText(ctx, cfg({ mode: 'single' }), SIZE);
    expect(calls).toEqual(['stroke', 'fill']);
  });

  it('draws stroke before fill in each tile (tiled mode)', () => {
    const { ctx, calls } = makeCtx();
    drawWatermarkText(ctx, cfg({ mode: 'tiled' }), SIZE);
    calls.forEach((c, i) => expect(c).toBe(i % 2 === 0 ? 'stroke' : 'fill'));
  });

  it('applies clamped opacity as globalAlpha', () => {
    for (const [raw, expected] of [
      [5, 0.8],
      [0, 0.05],
      [0.3, 0.3],
    ] as const) {
      const { ctx, alphas } = makeCtx();
      drawWatermarkText(ctx, cfg({ opacity: raw, mode: 'single' }), SIZE);
      expect(alphas.length).toBeGreaterThan(0);
      alphas.forEach((a) => expect(a).toBe(expected));
    }
  });

  it('restores globalAlpha and balances save/restore', () => {
    const { ctx, spy } = makeCtx();
    drawWatermarkText(ctx, cfg({ mode: 'tiled' }), SIZE);
    expect(spy.save.mock.calls.length).toBe(spy.restore.mock.calls.length);
  });

  it('rotates in radians, clamped to [-90, 90] degrees', () => {
    const a = makeCtx();
    drawWatermarkText(a.ctx, cfg({ rotationDeg: -30, mode: 'single' }), SIZE);
    expect(a.rotations).toEqual([(-30 * Math.PI) / 180]);

    const b = makeCtx();
    drawWatermarkText(b.ctx, cfg({ rotationDeg: 500, mode: 'single' }), SIZE);
    expect(b.rotations).toEqual([Math.PI / 2]);
  });

  it('calls text once per tile grid cell', () => {
    const { ctx, spy } = makeCtx();
    const c = cfg({ mode: 'tiled', sizeScale: 1.5 });
    const cells = computeTileLayout(SIZE, c.sizeScale);
    expect(cells.length).toBeGreaterThan(1);
    drawWatermarkText(ctx, c, SIZE);
    expect(spy.fillText).toHaveBeenCalledTimes(cells.length);
    expect(spy.strokeText).toHaveBeenCalledTimes(cells.length);
  });

  it('draws nothing for blank text', () => {
    const { ctx, spy } = makeCtx();
    drawWatermarkText(ctx, cfg({ text: '   ' }), SIZE);
    expect(spy.fillText).not.toHaveBeenCalled();
    expect(spy.strokeText).not.toHaveBeenCalled();
  });
});

describe('contrastStrokeColor', () => {
  it('uses a dark stroke on light fills and a light stroke on dark fills', () => {
    expect(contrastStrokeColor('#ffffff')).toBe('#000000');
    expect(contrastStrokeColor('#000000')).toBe('#ffffff');
    expect(contrastStrokeColor('not-a-color')).toBe('#ffffff');
  });
});
