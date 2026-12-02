import { describe, expect, it } from 'vitest';
import { detectImageFormat } from './detectImageFormat';

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d];
const WEBP = [0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20];

describe('detectImageFormat', () => {
  it('mengenali JPEG', () => {
    expect(detectImageFormat(new Uint8Array(JPEG))).toBe('jpeg');
  });

  it('mengenali PNG', () => {
    expect(detectImageFormat(new Uint8Array(PNG))).toBe('png');
  });

  it('mengenali WebP', () => {
    expect(detectImageFormat(new Uint8Array(WEBP))).toBe('webp');
  });

  it('input kosong menghasilkan null', () => {
    expect(detectImageFormat(new Uint8Array(0))).toBeNull();
  });

  it('input lebih pendek dari magic bytes menghasilkan null', () => {
    expect(detectImageFormat(new Uint8Array([0xff, 0xd8]))).toBeNull();
    expect(detectImageFormat(new Uint8Array(PNG.slice(0, 7)))).toBeNull();
    expect(detectImageFormat(new Uint8Array(WEBP.slice(0, 11)))).toBeNull();
  });

  it('RIFF tanpa penanda WEBP (mis. WAV) menghasilkan null', () => {
    const wav = [...WEBP];
    wav.splice(8, 4, 0x57, 0x41, 0x56, 0x45);
    expect(detectImageFormat(new Uint8Array(wav))).toBeNull();
  });
});
