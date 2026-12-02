import { detectImageFormat, type DetectedFormat } from './detectImageFormat';

export interface WatermarkFileValidation {
  ok: boolean;
  /** Pesan Bahasa Indonesia siap tampil; null saat ok=true. */
  errorMessage: string | null;
}

export const MAX_UPLOAD_BYTES = 26_214_400; // 25 MB
export const MAX_MEGAPIXELS = 40_000_000;

const ALLOWED_MIME: Record<string, Exclude<DetectedFormat, null>> = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const SUPPORTED_FORMATS_TEXT = 'JPEG, PNG, atau WebP';

const OK: WatermarkFileValidation = { ok: true, errorMessage: null };

function fail(errorMessage: string): WatermarkFileValidation {
  return { ok: false, errorMessage };
}

/**
 * Validasi MIME type dan ukuran (1 byte sampai 25 MB). Tidak memeriksa
 * megapiksel maupun magic bytes.
 */
export function validateWatermarkFileMeta(file: { type: string; size: number }): WatermarkFileValidation {
  if (!Object.prototype.hasOwnProperty.call(ALLOWED_MIME, file.type)) {
    return fail(`Format berkas tidak didukung. Gunakan gambar ${SUPPORTED_FORMATS_TEXT}.`);
  }
  if (!(file.size > 0)) {
    return fail('Berkas kosong (0 byte). Pilih berkas gambar yang valid.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return fail('Ukuran berkas melebihi batas 25 MB. Pilih gambar yang lebih kecil.');
  }
  return OK;
}

/** Memeriksa batas Max_Megapixels (40 megapiksel) setelah gambar didekode. */
export function validateImageDimensions(width: number, height: number): WatermarkFileValidation {
  if (width * height > MAX_MEGAPIXELS) {
    return fail('Resolusi gambar melebihi batas 40 megapiksel. Pilih gambar dengan resolusi lebih kecil.');
  }
  return OK;
}

/** Mencocokkan MIME yang diklaim dengan format hasil deteksi magic bytes. */
export function validateMagicBytes(declaredMime: string, bytes: Uint8Array): WatermarkFileValidation {
  const expected = Object.prototype.hasOwnProperty.call(ALLOWED_MIME, declaredMime)
    ? ALLOWED_MIME[declaredMime]
    : null;
  const detected = detectImageFormat(bytes);
  if (expected === null || detected !== expected) {
    return fail(
      `Isi berkas tidak sesuai dengan tipe yang dinyatakan. Gunakan gambar ${SUPPORTED_FORMATS_TEXT} yang valid.`,
    );
  }
  return OK;
}
