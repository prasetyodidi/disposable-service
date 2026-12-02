import { describe, expect, it } from 'vitest';
import {
  MAX_MEGAPIXELS,
  MAX_UPLOAD_BYTES,
  validateImageDimensions,
  validateMagicBytes,
  validateWatermarkFileMeta,
} from './validateWatermarkFile';

describe('validateWatermarkFileMeta', () => {
  it('menerima tepat 25 MB dan 25 MB - 1', () => {
    expect(validateWatermarkFileMeta({ type: 'image/png', size: MAX_UPLOAD_BYTES }).ok).toBe(true);
    expect(validateWatermarkFileMeta({ type: 'image/png', size: MAX_UPLOAD_BYTES - 1 }).ok).toBe(true);
  });

  it('menolak 25 MB + 1 dengan pesan batas 25 MB', () => {
    const r = validateWatermarkFileMeta({ type: 'image/jpeg', size: MAX_UPLOAD_BYTES + 1 });
    expect(r.ok).toBe(false);
    expect(r.errorMessage).toContain('25 MB');
  });

  it('menerima ukuran 1 byte dan menolak 0 byte', () => {
    expect(validateWatermarkFileMeta({ type: 'image/webp', size: 1 }).ok).toBe(true);
    const r = validateWatermarkFileMeta({ type: 'image/webp', size: 0 });
    expect(r.ok).toBe(false);
    expect(r.errorMessage).toBeTruthy();
  });

  it('menolak MIME tidak didukung', () => {
    for (const type of ['image/gif', 'application/pdf', '', 'image/svg+xml']) {
      const r = validateWatermarkFileMeta({ type, size: 100 });
      expect(r.ok).toBe(false);
      expect(r.errorMessage).toContain('JPEG');
    }
  });
});

describe('validateImageDimensions', () => {
  it('menerima tepat 40 MP dan 40 MP - 1', () => {
    expect(validateImageDimensions(8000, 5000).ok).toBe(true);
    expect(validateImageDimensions(MAX_MEGAPIXELS - 1, 1).ok).toBe(true);
  });

  it('menolak 40 MP + 1 dengan pesan batas 40 megapiksel', () => {
    const r = validateImageDimensions(MAX_MEGAPIXELS + 1, 1);
    expect(r.ok).toBe(false);
    expect(r.errorMessage).toContain('40 megapiksel');
  });
});

describe('validateMagicBytes', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);

  it('menerima MIME yang cocok dengan magic bytes', () => {
    expect(validateMagicBytes('image/png', png).ok).toBe(true);
    expect(validateMagicBytes('image/jpeg', jpeg).ok).toBe(true);
  });

  it('menolak MIME cocok tetapi magic bytes tidak cocok', () => {
    const r = validateMagicBytes('image/png', jpeg);
    expect(r.ok).toBe(false);
    expect(r.errorMessage).toBeTruthy();
    expect(validateMagicBytes('image/jpeg', new Uint8Array([1, 2, 3, 4])).ok).toBe(false);
    expect(validateMagicBytes('image/webp', new Uint8Array(0)).ok).toBe(false);
  });

  it('menolak MIME tidak didukung', () => {
    expect(validateMagicBytes('image/gif', png).ok).toBe(false);
  });
});
