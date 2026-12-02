import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { applyPreset, DOCUMENT_PRESETS } from '../documentPresets';
import type { Anchor, WatermarkConfig } from '../watermarkLayout';

const anchors: Anchor[] = [
  'top-left',
  'top-center',
  'top-right',
  'center-left',
  'center',
  'center-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

const configArb: fc.Arbitrary<WatermarkConfig> = fc.record({
  text: fc.string({ maxLength: 120 }),
  mode: fc.constantFrom<'single' | 'tiled'>('single', 'tiled'),
  anchor: fc.constantFrom(...anchors),
  opacity: fc.double({ min: 0, max: 1, noNaN: true }),
  rotationDeg: fc.double({ min: -180, max: 180, noNaN: true }),
  sizeScale: fc.double({ min: 0.5, max: 3, noNaN: true }),
  colorHex: fc
    .array(fc.integer({ min: 0, max: 255 }), { minLength: 3, maxLength: 3 })
    .map((c) => '#' + c.map((n) => n.toString(16).padStart(2, '0')).join('')),
});

describe('Property 10: Document_Preset hanya mengubah teks, tidak pernah parameter lain', () => {
  it('applyPreset hanya mengganti text; field lain identik dan input tidak dimutasi', () => {
    // Feature: id-document-watermark, Property 10: Document_Preset hanya mengubah teks, tidak pernah parameter lain
    // Validates: Requirements 4.10, 10.5
    fc.assert(
      fc.property(configArb, fc.constantFrom(...DOCUMENT_PRESETS), (config, preset) => {
        const before = { ...config };
        const result = applyPreset(config, preset);
        expect(result.text).toBe(preset.defaultText);
        const { text: _a, ...restResult } = result;
        const { text: _b, ...restBefore } = before;
        expect(restResult).toEqual(restBefore);
        expect(config).toEqual(before);
      }),
      { numRuns: 100 },
    );
  });
});
