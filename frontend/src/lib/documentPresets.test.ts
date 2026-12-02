import { describe, expect, it } from 'vitest';
import { DOCUMENT_PRESETS, applyPreset, composeText } from './documentPresets';
import { DEFAULT_CONFIG } from './watermarkLayout';

describe('DOCUMENT_PRESETS (Req 4.10)', () => {
  it('contains the five presets with non-empty default text', () => {
    expect(DOCUMENT_PRESETS.map((p) => p.label)).toEqual(['KTP', 'SIM', 'Kartu Keluarga', 'Paspor', 'NPWP']);
    for (const p of DOCUMENT_PRESETS) expect(p.defaultText.length).toBeGreaterThan(0);
  });

  it.each(DOCUMENT_PRESETS.map((p) => [p.label, p] as const))('applyPreset(%s) changes only text', (_l, preset) => {
    const base = { ...DEFAULT_CONFIG, opacity: 0.5, rotationDeg: 10, text: 'old' };
    const out = applyPreset(base, preset);
    expect(out.text).toBe(preset.defaultText);
    expect({ ...out, text: '' }).toEqual({ ...base, text: '' });
    expect(base.text).toBe('old');
  });
});

describe('composeText (Req 4.12)', () => {
  it('joins purpose and date with an en dash', () => {
    expect(composeText('Verifikasi bank', '5 Januari 2024')).toBe('Verifikasi bank \u2013 5 Januari 2024');
  });
});
