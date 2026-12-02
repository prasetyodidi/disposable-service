/** Matriks affine untuk `ctx.setTransform(a, b, c, d, e, f)`. */
export type CanvasMatrix = readonly [number, number, number, number, number, number];

export interface OrientationTransform {
  matrix: CanvasMatrix;
  width: number;
  height: number;
}

/**
 * Membaca tag EXIF Orientation (0x0112) dari JPEG. Mengembalikan 1 bila bukan
 * JPEG, tidak ada EXIF, nilai di luar 1..8, atau data terpotong/korup.
 * Tidak pernah melempar.
 */
export function readExifOrientation(bytes: Uint8Array): number {
  try {
    return parseOrientation(bytes);
  } catch {
    return 1;
  }
}

/**
 * Salinan JPEG dengan nilai tag Orientation diubah menjadi 1, supaya decoder
 * browser tidak menerapkan rotasi sendiri (Chromium tetap memutar bitmap
 * walau `imageOrientation: 'none'`), sehingga rotasi hanya diterapkan sekali
 * secara manual. Mengembalikan `bytes` apa adanya bila tidak ada tag
 * Orientation bernilai 2..8. Tidak pernah melempar.
 */
export function neutralizeExifOrientation(bytes: Uint8Array): Uint8Array {
  try {
    const loc: OrientationLocation = {};
    const value = parseOrientation(bytes, loc);
    if (value === 1 || loc.offset === undefined) return bytes;
    const copy = bytes.slice();
    new DataView(copy.buffer).setUint16(loc.offset, 1, loc.little ?? false);
    return copy;
  } catch {
    return bytes;
  }
}

interface OrientationLocation {
  offset?: number;
  little?: boolean;
}

function parseOrientation(bytes: Uint8Array, loc?: OrientationLocation): number {
  const len = bytes.length;
  if (len < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;

  const view = new DataView(bytes.buffer, bytes.byteOffset, len);
  let pos = 2;

  while (pos + 4 <= len) {
    if (bytes[pos] !== 0xff) return 1;
    let marker = bytes[pos + 1];
    // Lewati byte pengisi 0xFF.
    while (marker === 0xff && pos + 2 < len) {
      pos += 1;
      marker = bytes[pos + 1];
    }
    // SOS atau EOI: tidak ada APP1 lagi.
    if (marker === 0xda || marker === 0xd9) return 1;
    // Marker tanpa panjang (RSTn, TEM).
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2;
      continue;
    }
    const segLen = view.getUint16(pos + 2, false);
    if (segLen < 2) return 1;
    const segStart = pos + 4;
    const segEnd = pos + 2 + segLen;
    if (segEnd > len) return 1;

    if (marker === 0xe1 && segEnd - segStart >= 6 && isExifHeader(bytes, segStart)) {
      return parseTiff(view, segStart + 6, segEnd, loc);
    }
    pos = segEnd;
  }
  return 1;
}

function isExifHeader(bytes: Uint8Array, at: number): boolean {
  return (
    bytes[at] === 0x45 && // E
    bytes[at + 1] === 0x78 && // x
    bytes[at + 2] === 0x69 && // i
    bytes[at + 3] === 0x66 && // f
    bytes[at + 4] === 0x00 &&
    bytes[at + 5] === 0x00
  );
}

function parseTiff(view: DataView, tiff: number, end: number, loc?: OrientationLocation): number {
  if (tiff + 8 > end) return 1;
  const order = view.getUint16(tiff, false);
  let little: boolean;
  if (order === 0x4949) little = true;
  else if (order === 0x4d4d) little = false;
  else return 1;
  if (view.getUint16(tiff + 2, little) !== 0x002a) return 1;

  const ifd = tiff + view.getUint32(tiff + 4, little);
  if (ifd < tiff || ifd + 2 > end) return 1;
  const count = view.getUint16(ifd, little);

  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > end) return 1;
    if (view.getUint16(entry, little) !== 0x0112) continue;
    const type = view.getUint16(entry + 2, little);
    const n = view.getUint32(entry + 4, little);
    if (type !== 3 || n < 1) return 1; // harus SHORT
    const value = view.getUint16(entry + 8, little);
    if (loc) {
      loc.offset = entry + 8;
      loc.little = little;
    }
    return value >= 1 && value <= 8 ? value : 1;
  }
  return 1;
}

/**
 * Matriks kanvas dan dimensi keluaran untuk menggambar gambar sumber (w x h)
 * dengan orientasi EXIF 1..8. Nilai lain diperlakukan sebagai 1.
 * Pemakaian: `ctx.setTransform(...matrix); ctx.drawImage(img, 0, 0)`.
 */
export function orientationTransform(
  orientation: number,
  w: number,
  h: number,
): OrientationTransform {
  switch (orientation) {
    case 2:
      return { matrix: [-1, 0, 0, 1, w, 0], width: w, height: h };
    case 3:
      return { matrix: [-1, 0, 0, -1, w, h], width: w, height: h };
    case 4:
      return { matrix: [1, 0, 0, -1, 0, h], width: w, height: h };
    case 5:
      return { matrix: [0, 1, 1, 0, 0, 0], width: h, height: w };
    case 6:
      return { matrix: [0, 1, -1, 0, h, 0], width: h, height: w };
    case 7:
      return { matrix: [0, -1, -1, 0, h, w], width: h, height: w };
    case 8:
      return { matrix: [0, -1, 1, 0, 0, w], width: h, height: w };
    default:
      return { matrix: [1, 0, 0, 1, 0, 0], width: w, height: h };
  }
}
