import { describe, expect, it } from 'vitest';
import { orientationTransform, readExifOrientation } from './readExifOrientation';

function u16(v: number, little: boolean): number[] {
  return little ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff];
}
function u32(v: number, little: boolean): number[] {
  const b = [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
  return little ? b.reverse() : b;
}

/** JPEG minimal: SOI, APP1 Exif dengan satu entri Orientation, EOI. */
function jpegWithOrientation(orientation: number, little = true): Uint8Array {
  const tiff = [
    ...(little ? [0x49, 0x49] : [0x4d, 0x4d]),
    ...u16(0x2a, little),
    ...u32(8, little),
    ...u16(1, little), // jumlah entri
    ...u16(0x0112, little),
    ...u16(3, little), // SHORT
    ...u32(1, little),
    ...u16(orientation, little),
    0,
    0,
    ...u32(0, little), // tidak ada IFD berikutnya
  ];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, ...u16(body.length + 2, false), ...body, 0xff, 0xd9]);
}

describe('readExifOrientation', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('membaca orientasi %i (little-endian)', (o) => {
    expect(readExifOrientation(jpegWithOrientation(o, true))).toBe(o);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('membaca orientasi %i (big-endian)', (o) => {
    expect(readExifOrientation(jpegWithOrientation(o, false))).toBe(o);
  });

  it('mengembalikan 1 untuk nilai di luar 1..8', () => {
    expect(readExifOrientation(jpegWithOrientation(0))).toBe(1);
    expect(readExifOrientation(jpegWithOrientation(9))).toBe(1);
  });

  it('mengembalikan 1 untuk JPEG tanpa EXIF', () => {
    const jfif = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9,
    ]);
    expect(readExifOrientation(jfif)).toBe(1);
  });

  it('mengembalikan 1 untuk non-JPEG dan input kosong/pendek', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(readExifOrientation(png)).toBe(1);
    expect(readExifOrientation(new Uint8Array(0))).toBe(1);
    expect(readExifOrientation(new Uint8Array([0xff, 0xd8]))).toBe(1);
  });

  it('mengembalikan 1 tanpa melempar untuk segmen terpotong', () => {
    const full = jpegWithOrientation(6);
    for (const cut of [5, 8, 12, 16, 20, 24]) {
      expect(readExifOrientation(full.subarray(0, cut))).toBe(1);
    }
  });

  it('mengembalikan 1 bila panjang segmen melebihi data', () => {
    const bytes = jpegWithOrientation(6).slice();
    bytes[4] = 0xff;
    bytes[5] = 0xff;
    expect(readExifOrientation(bytes)).toBe(1);
  });

  it('mengembalikan 1 bila header TIFF rusak', () => {
    const bytes = jpegWithOrientation(6).slice();
    bytes[12] = 0x00; // byte order TIFF (indeks 12) bukan II/MM
    bytes[13] = 0x00;
    expect(readExifOrientation(bytes)).toBe(1);
  });

  it('menghormati byteOffset pada subarray', () => {
    const inner = jpegWithOrientation(3);
    const padded = new Uint8Array(inner.length + 7);
    padded.set(inner, 7);
    expect(readExifOrientation(padded.subarray(7))).toBe(3);
  });
});

describe('orientationTransform', () => {
  const W = 40;
  const H = 20;
  const cases: [number, number[], number, number][] = [
    [1, [1, 0, 0, 1, 0, 0], W, H],
    [2, [-1, 0, 0, 1, W, 0], W, H],
    [3, [-1, 0, 0, -1, W, H], W, H],
    [4, [1, 0, 0, -1, 0, H], W, H],
    [5, [0, 1, 1, 0, 0, 0], H, W],
    [6, [0, 1, -1, 0, H, 0], H, W],
    [7, [0, -1, -1, 0, H, W], H, W],
    [8, [0, -1, 1, 0, 0, W], H, W],
  ];

  it.each(cases)('orientasi %i: matriks dan dimensi', (o, matrix, w, h) => {
    const t = orientationTransform(o, W, H);
    expect([...t.matrix]).toEqual(matrix);
    expect(t.width).toBe(w);
    expect(t.height).toBe(h);
  });

  it('nilai di luar 1..8 diperlakukan sebagai 1', () => {
    for (const o of [0, 9, -1, NaN]) {
      const t = orientationTransform(o, W, H);
      expect([...t.matrix]).toEqual([1, 0, 0, 1, 0, 0]);
      expect([t.width, t.height]).toEqual([W, H]);
    }
  });

  it.each(cases)('orientasi %i: seluruh sudut sumber jatuh di dalam kanvas keluaran', (o) => {
    const { matrix: [a, b, c, d, e, f], width, height } = orientationTransform(o, W, H);
    for (const [x, y] of [[0, 0], [W, 0], [0, H], [W, H]]) {
      const px = a * x + c * y + e;
      const py = b * x + d * y + f;
      expect(px).toBeGreaterThanOrEqual(0);
      expect(px).toBeLessThanOrEqual(width);
      expect(py).toBeGreaterThanOrEqual(0);
      expect(py).toBeLessThanOrEqual(height);
    }
  });
});
