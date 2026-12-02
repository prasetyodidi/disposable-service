export type DetectedFormat = 'jpeg' | 'png' | 'webp' | null;

const HEADER_LENGTH = 16;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(head: Uint8Array, expected: number[], offset = 0): boolean {
  if (head.length < offset + expected.length) return false;
  return expected.every((b, i) => head[offset + i] === b);
}

/**
 * Cocokkan magic bytes awal berkas. Hanya membaca 16 byte pertama.
 * Input kosong atau lebih pendek dari magic bytes menghasilkan null.
 */
export function detectImageFormat(bytes: Uint8Array): DetectedFormat {
  const head = bytes.subarray(0, HEADER_LENGTH);
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWith(head, PNG_MAGIC)) return 'png';
  // "RIFF" <4 byte ukuran> "WEBP"
  if (startsWith(head, [0x52, 0x49, 0x46, 0x46]) && startsWith(head, [0x57, 0x45, 0x42, 0x50], 8)) {
    return 'webp';
  }
  return null;
}
