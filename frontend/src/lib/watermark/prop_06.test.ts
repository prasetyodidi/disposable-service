import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { detectImageFormat } from '../detectImageFormat';

const JPEG = [0xff, 0xd8, 0xff];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const tailArb = fc.uint8Array({ minLength: 0, maxLength: 64 });

function hasMagic(b: Uint8Array): boolean {
  const at = (off: number, exp: number[]) =>
    b.length >= off + exp.length && exp.every((v, i) => b[off + i] === v);
  return (
    at(0, JPEG) ||
    at(0, PNG) ||
    (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50]))
  );
}

describe('Property 6: deteksi format dari magic bytes', () => {
  // Feature: id-document-watermark, Property 6: Deteksi format dari magic bytes konsisten dengan ekstensi standar
  it('header valid + byte acak dikenali sebagai format yang benar', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('jpeg', 'png', 'webp'),
        tailArb,
        fc.uint8Array({ minLength: 4, maxLength: 4 }),
        (format, tail, size) => {
          let header: number[];
          if (format === 'jpeg') header = JPEG;
          else if (format === 'png') header = PNG;
          else header = [0x52, 0x49, 0x46, 0x46, ...size, 0x57, 0x45, 0x42, 0x50];
          const bytes = new Uint8Array([...header, ...tail]);
          expect(detectImageFormat(bytes)).toBe(format);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: id-document-watermark, Property 6: Deteksi format dari magic bytes konsisten dengan ekstensi standar
  it('deret acak 0..64 byte tanpa magic bytes menghasilkan null', () => {
    fc.assert(
      fc.property(tailArb.filter((b) => !hasMagic(b)), (bytes) => {
        expect(detectImageFormat(bytes)).toBeNull();
      }),
      { numRuns: 200 },
    );
  });

  it('input kosong menghasilkan null', () => {
    expect(detectImageFormat(new Uint8Array())).toBeNull();
  });
});
