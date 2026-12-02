import { describe, expect, it } from 'vitest';
import { watermarkFilename } from './watermarkFilename';

describe('watermarkFilename (Req 6.4)', () => {
  const date = new Date(2024, 0, 5, 7, 8, 9);

  it('formats png with zero-padded local date and time', () => {
    expect(watermarkFilename(date, 'png')).toBe('watermarked-20240105-070809.png');
  });

  it('uses the jpg extension for jpeg', () => {
    expect(watermarkFilename(date, 'jpeg')).toBe('watermarked-20240105-070809.jpg');
  });

  it('handles end-of-year timestamps', () => {
    expect(watermarkFilename(new Date(2025, 11, 31, 23, 59, 59), 'png')).toBe('watermarked-20251231-235959.png');
  });
});
