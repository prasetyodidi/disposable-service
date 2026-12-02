// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useWatermarkCanvas } from './useWatermarkCanvas';

function fakeCanvas(width: number, height: number, toBlob: HTMLCanvasElement['toBlob']) {
  const ctx = {
    drawImage: vi.fn(),
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    fillStyle: '',
  };
  const canvas = { width, height, toBlob, getContext: vi.fn(() => ctx) };
  return { canvas: canvas as unknown as HTMLCanvasElement, ctx };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useWatermarkCanvas', () => {
  it('exportBlob resolves null when toBlob callback receives null (PNG)', async () => {
    const { result } = renderHook(() => useWatermarkCanvas());
    const { canvas } = fakeCanvas(10, 10, (cb) => cb(null));
    result.current.canvasRef.current = canvas;
    await expect(result.current.exportBlob('image/png')).resolves.toBeNull();
  });

  it('exportBlob resolves null for JPEG when toBlob gives null', async () => {
    const { result } = renderHook(() => useWatermarkCanvas());
    const { canvas } = fakeCanvas(10, 10, () => {});
    result.current.canvasRef.current = canvas;
    const flat = fakeCanvas(0, 0, (cb) => cb(null));
    vi.spyOn(document, 'createElement').mockReturnValue(flat.canvas);
    await expect(result.current.exportBlob('image/jpeg')).resolves.toBeNull();
    expect(flat.ctx.fillRect).toHaveBeenCalled();
  });

  it('exportBlob resolves the blob on success', async () => {
    const { result } = renderHook(() => useWatermarkCanvas());
    const blob = new Blob(['x'], { type: 'image/png' });
    const { canvas } = fakeCanvas(10, 10, (cb) => cb(blob));
    result.current.canvasRef.current = canvas;
    await expect(result.current.exportBlob('image/png')).resolves.toBe(blob);
  });

  it('exportBlob resolves null for an empty canvas', async () => {
    const { result } = renderHook(() => useWatermarkCanvas());
    const { canvas } = fakeCanvas(0, 0, (cb) => cb(new Blob(['x'])));
    result.current.canvasRef.current = canvas;
    await expect(result.current.exportBlob('image/png')).resolves.toBeNull();
  });

  it('rejects an image above 40 MP before drawImage', async () => {
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 8000, height: 6000, close }));
    const { result } = renderHook(() => useWatermarkCanvas());
    const { canvas, ctx } = fakeCanvas(1, 1, (cb) => cb(null));
    result.current.canvasRef.current = canvas;
    const file = new File([new Uint8Array([1, 2, 3])], 'big.jpg', { type: 'image/jpeg' });
    await expect(result.current.loadImage(file)).rejects.toThrow();
    expect(ctx.drawImage).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });

  it('draws an image within the limit', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({ width: 100, height: 50, close: vi.fn() }),
    );
    const { result } = renderHook(() => useWatermarkCanvas());
    const { canvas, ctx } = fakeCanvas(1, 1, (cb) => cb(null));
    result.current.canvasRef.current = canvas;
    const file = new File([new Uint8Array([1, 2, 3])], 'ok.jpg', { type: 'image/jpeg' });
    await expect(result.current.loadImage(file)).resolves.toEqual({ width: 100, height: 50 });
    expect(ctx.drawImage).toHaveBeenCalledTimes(1);
  });

  it('clearCanvas sets width and height to 0', () => {
    const { result } = renderHook(() => useWatermarkCanvas());
    const { canvas } = fakeCanvas(10, 20, (cb) => cb(null));
    result.current.canvasRef.current = canvas;
    result.current.clearCanvas();
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
  });
});
