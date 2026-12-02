import type { WatermarkConfig } from './watermarkLayout';

export interface DocumentPreset {
  id: string;
  label: string;
  defaultText: string;
}

export const DOCUMENT_PRESETS: readonly DocumentPreset[] = [
  { id: 'ktp', label: 'KTP', defaultText: 'Fotokopi KTP untuk keperluan verifikasi saja' },
  { id: 'sim', label: 'SIM', defaultText: 'Fotokopi SIM untuk keperluan verifikasi saja' },
  { id: 'kk', label: 'Kartu Keluarga', defaultText: 'Fotokopi Kartu Keluarga untuk keperluan verifikasi saja' },
  { id: 'paspor', label: 'Paspor', defaultText: 'Fotokopi Paspor untuk keperluan verifikasi saja' },
  { id: 'npwp', label: 'NPWP', defaultText: 'Fotokopi NPWP untuk keperluan verifikasi saja' },
];

/** Returns a new config with only `text` replaced by the preset's default text. */
export function applyPreset(config: WatermarkConfig, preset: DocumentPreset): WatermarkConfig {
  return { ...config, text: preset.defaultText };
}

/** Joins purpose and date as "<tujuan> – <tanggal>" (en dash). */
export function composeText(purpose: string, date: string): string {
  return `${purpose} \u2013 ${date}`;
}
