/**
 * Pure watermark layout math. No DOM, no Canvas, no clock access.
 * All sizes are in pixels of the render canvas.
 */

export type Anchor =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center-left'
  | 'center'
  | 'center-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface WatermarkConfig {
  text: string;
  mode: 'single' | 'tiled';
  /** Used only in 'single' mode. */
  anchor: Anchor;
  /** Raw value; the effective value goes through clampOpacity. */
  opacity: number;
  /** Raw value in degrees; the effective value goes through clampRotation. */
  rotationDeg: number;
  /** > 0, multiplies the base font size. */
  sizeScale: number;
  colorHex: string;
  /** Optional canvas font family key; drawWatermark falls back to sans-serif. */
  fontFamily?: string;
}

export interface CanvasSize {
  width: number;
  height: number;
}

/**
 * Reference point of a single watermark. The caller draws the text with
 * `textAlign`/`textBaseline` from `ANCHOR_ALIGNMENT[anchor]` at (x, y), so the
 * text edge sits on this point and the text body extends toward the canvas
 * interior. The point is inset by at least MIN_MARGIN_RATIO of the shortest side.
 */
export interface SinglePlacement {
  x: number;
  y: number;
  fontSizePx: number;
}

/** Center of one tile in Tiled mode. */
export interface TileCell {
  x: number;
  y: number;
  fontSizePx: number;
}

export const OPACITY_MIN = 0.05;
export const OPACITY_MAX = 0.8;
export const ROTATION_MIN_DEG = -90;
export const ROTATION_MAX_DEG = 90;
/** Minimum Single mode margin: 2% of the shortest side. */
export const MIN_MARGIN_RATIO = 0.02;
/** Base font size as a ratio of the shortest side. */
export const BASE_FONT_RATIO = 0.045;
/** Tile pitch as a multiple of the font size (horizontal / vertical). */
const TILE_PITCH_X_FACTOR = 8;
const TILE_PITCH_Y_FACTOR = 4;

export const DEFAULT_CONFIG: WatermarkConfig = {
  text: '',
  mode: 'tiled',
  anchor: 'center',
  opacity: 0.3,
  rotationDeg: -30,
  sizeScale: 1.0,
  colorHex: '#ff0000',
};

/** Canvas text alignment to use when drawing at a SinglePlacement point. */
export const ANCHOR_ALIGNMENT: Record<
  Anchor,
  { textAlign: 'left' | 'center' | 'right'; textBaseline: 'top' | 'middle' | 'bottom' }
> = {
  'top-left': { textAlign: 'left', textBaseline: 'top' },
  'top-center': { textAlign: 'center', textBaseline: 'top' },
  'top-right': { textAlign: 'right', textBaseline: 'top' },
  'center-left': { textAlign: 'left', textBaseline: 'middle' },
  center: { textAlign: 'center', textBaseline: 'middle' },
  'center-right': { textAlign: 'right', textBaseline: 'middle' },
  'bottom-left': { textAlign: 'left', textBaseline: 'bottom' },
  'bottom-center': { textAlign: 'center', textBaseline: 'bottom' },
  'bottom-right': { textAlign: 'right', textBaseline: 'bottom' },
};

/** Clamp to [min, max]. NaN falls back to min. */
export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function clampOpacity(value: number): number {
  return clamp(value, OPACITY_MIN, OPACITY_MAX);
}

export function clampRotation(value: number): number {
  return clamp(value, ROTATION_MIN_DEG, ROTATION_MAX_DEG);
}

/** Font size proportional to the shortest canvas side. */
export function computeFontSizePx(canvas: CanvasSize, sizeScale: number): number {
  const shortest = Math.min(canvas.width, canvas.height);
  return shortest * BASE_FONT_RATIO * sizeScale;
}

export function computeSingleLayout(
  canvas: CanvasSize,
  anchor: Anchor,
  sizeScale: number,
): SinglePlacement {
  const { width, height } = canvas;
  const margin = Math.min(width, height) * MIN_MARGIN_RATIO;

  const horizontal = anchor.endsWith('left') ? 'left' : anchor.endsWith('right') ? 'right' : 'center';
  const vertical = anchor.startsWith('top') ? 'top' : anchor.startsWith('bottom') ? 'bottom' : 'middle';

  const x = horizontal === 'left' ? margin : horizontal === 'right' ? width - margin : width / 2;
  const y = vertical === 'top' ? margin : vertical === 'bottom' ? height - margin : height / 2;

  return { x, y, fontSizePx: computeFontSizePx(canvas, sizeScale) };
}

/**
 * Regular grid of tile centers covering the whole canvas. Centers start half a
 * pitch before the origin and end at least half a pitch past the far edge, so
 * half cells at every edge are included and no gap exceeds one pitch.
 */
export function computeTileLayout(canvas: CanvasSize, sizeScale: number): TileCell[] {
  const fontSizePx = computeFontSizePx(canvas, sizeScale);
  if (!(fontSizePx > 0) || !(canvas.width > 0) || !(canvas.height > 0)) return [];

  const pitchX = fontSizePx * TILE_PITCH_X_FACTOR;
  const pitchY = fontSizePx * TILE_PITCH_Y_FACTOR;
  const cols = Math.ceil(canvas.width / pitchX) + 1;
  const rows = Math.ceil(canvas.height / pitchY) + 1;

  const cells: TileCell[] = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      cells.push({ x: (c - 0.5) * pitchX, y: (r - 0.5) * pitchY, fontSizePx });
    }
  }
  return cells;
}
