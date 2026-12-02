import { useCallback, useRef } from 'react';
import type { RefObject } from 'react';
import { neutralizeExifOrientation, orientationTransform, readExifOrientation } from '../lib/readExifOrientation';
import { validateImageDimensions } from '../lib/validateWatermarkFile';

export interface UseWatermarkCanvasResult {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  /** Decodes the file onto the canvas, applying EXIF orientation. Throws Error on failure. */
  loadImage: (file: File) => Promise<{ width: number; height: number }>;
  /** Runs the caller's draw callback against the canvas 2D context. */
  paintWatermark: (draw: (ctx: CanvasRenderingContext2D) => void) => void;
  /** Resolves null when toBlob fails. JPEG gets a white background under transparent pixels. */
  exportBlob: (mime: 'image/png' | 'image/jpeg', quality?: number) => Promise<Blob | null>;
  /** Sets canvas width and height to 0. */
  clearCanvas: () => void;
}

const DEFAULT_JPEG_QUALITY = 0.92;

type Decoded = { source: CanvasImageSource; width: number; height: number; close: () => void };

async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    // EXIF orientation is applied manually from the parsed bytes (the tag is neutralized beforehand).
    const bmp = await createImageBitmap(file, { imageOrientation: 'none' });
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function useWatermarkCanvas(): UseWatermarkCanvasResult {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadImage = useCallback(async (file: File) => {
    const canvas = canvasRef.current;
    if (!canvas) throw new Error('Kanvas belum siap.');

    let orientation = 1;
    let source: Blob = file;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      orientation = readExifOrientation(bytes);
      // Decode with the tag neutralized so the browser never rotates on its own.
      if (orientation !== 1) source = new Blob([neutralizeExifOrientation(bytes) as Uint8Array<ArrayBuffer>], { type: file.type });
    } catch {
      orientation = 1;
      source = file;
    }

    let decoded: Decoded;
    try {
      decoded = await decode(source);
    } catch {
      throw new Error('Gambar tidak dapat dibaca. Berkas mungkin rusak.');
    }

    try {
      const check = validateImageDimensions(decoded.width, decoded.height);
      if (!check.ok) throw new Error(check.errorMessage ?? 'Resolusi gambar terlalu besar.');

      const t = orientationTransform(orientation, decoded.width, decoded.height);

      canvas.width = t.width;
      canvas.height = t.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Kanvas tidak didukung oleh browser ini.');
      ctx.setTransform(...t.matrix);
      ctx.drawImage(decoded.source, 0, 0);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      return { width: t.width, height: t.height };
    } finally {
      decoded.close();
    }
  }, []);

  const paintWatermark = useCallback((draw: (ctx: CanvasRenderingContext2D) => void) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) draw(ctx);
  }, []);

  const exportBlob = useCallback(
    (mime: 'image/png' | 'image/jpeg', quality: number = DEFAULT_JPEG_QUALITY) =>
      new Promise<Blob | null>((resolve) => {
        const canvas = canvasRef.current;
        if (!canvas || canvas.width === 0 || canvas.height === 0) {
          resolve(null);
          return;
        }
        try {
          let target: HTMLCanvasElement = canvas;
          if (mime === 'image/jpeg') {
            const flat = document.createElement('canvas');
            flat.width = canvas.width;
            flat.height = canvas.height;
            const fctx = flat.getContext('2d');
            if (!fctx) {
              resolve(null);
              return;
            }
            fctx.fillStyle = '#ffffff';
            fctx.fillRect(0, 0, flat.width, flat.height);
            fctx.drawImage(canvas, 0, 0);
            target = flat;
          }
          target.toBlob(
            (blob) => {
              if (target !== canvas) {
                target.width = 0;
                target.height = 0;
              }
              resolve(blob);
            },
            mime,
            mime === 'image/jpeg' ? quality : undefined,
          );
        } catch {
          resolve(null);
        }
      }),
    [],
  );

  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }, []);

  return { canvasRef, loadImage, paintWatermark, exportBlob, clearCanvas };
}
