import {
  ANCHOR_ALIGNMENT,
  clampOpacity,
  clampRotation,
  computeSingleLayout,
  computeTileLayout,
  type CanvasSize,
  type WatermarkConfig,
} from './watermarkLayout';

const FONT_FAMILY = 'sans-serif';
/** Allowed font stacks keyed by the value stored in WatermarkConfig.fontFamily. */
export const FONT_FAMILIES: Record<string, string> = {
  'sans-serif': 'sans-serif',
  serif: 'serif',
  monospace: 'monospace',
};

function resolveFont(key: string | undefined): string {
  return key && Object.prototype.hasOwnProperty.call(FONT_FAMILIES, key) ? FONT_FAMILIES[key] : FONT_FAMILY;
}
/** Stroke width as a ratio of the font size (thin). */
const STROKE_RATIO = 0.06;

/** Returns '#000000' or '#ffffff', whichever contrasts more with the fill color. */
export function contrastStrokeColor(colorHex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(colorHex.trim());
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return lum > 0.4 ? '#000000' : '#ffffff';
}

function strokeThenFill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fontSizePx: number,
  fill: string,
  stroke: string,
): void {
  ctx.lineWidth = Math.max(1, fontSizePx * STROKE_RATIO);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

/**
 * Draws the watermark text on an already-painted canvas. Applies clamped
 * opacity and rotation, and paints a thin contrasting stroke before the fill.
 * Leaves the context state (transform, alpha) as it found it.
 */
export function drawWatermarkText(
  ctx: CanvasRenderingContext2D,
  cfg: WatermarkConfig,
  canvasSize: CanvasSize,
): void {
  if (cfg.text.trim() === '') return;

  const alpha = clampOpacity(cfg.opacity);
  const rotationRad = (clampRotation(cfg.rotationDeg) * Math.PI) / 180;
  const stroke = contrastStrokeColor(cfg.colorHex);
  const family = resolveFont(cfg.fontFamily);

  ctx.save();
  try {
    ctx.globalAlpha = alpha;

    if (cfg.mode === 'single') {
      const p = computeSingleLayout(canvasSize, cfg.anchor, cfg.sizeScale);
      const align = ANCHOR_ALIGNMENT[cfg.anchor];
      ctx.font = `${p.fontSizePx}px ${family}`;
      ctx.textAlign = align.textAlign;
      ctx.textBaseline = align.textBaseline;
      ctx.translate(p.x, p.y);
      ctx.rotate(rotationRad);
      strokeThenFill(ctx, cfg.text, 0, 0, p.fontSizePx, cfg.colorHex, stroke);
    } else {
      const cells = computeTileLayout(canvasSize, cfg.sizeScale);
      if (cells.length === 0) return;
      ctx.font = `${cells[0].fontSizePx}px ${family}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const cell of cells) {
        ctx.save();
        ctx.translate(cell.x, cell.y);
        ctx.rotate(rotationRad);
        strokeThenFill(ctx, cfg.text, 0, 0, cell.fontSizePx, cfg.colorHex, stroke);
        ctx.restore();
      }
    }
  } finally {
    ctx.restore();
  }
}
