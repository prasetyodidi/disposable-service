import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Upload, Download, AlertCircle, FileImage, ShieldCheck, Info, RotateCcw, Loader2 } from 'lucide-react';
import { PageShell } from './PageShell';
import { formatFileSize } from '../lib/formatFileSize';
import { pickFirstFile } from '../lib/pickFirstFile';
import { PRIMARY_BUTTON } from '../lib/ui';
import { watermarkFilename } from '../lib/watermarkFilename';
import { useWatermarkCanvas } from '../hooks/useWatermarkCanvas';
import { drawWatermarkText, FONT_FAMILIES } from '../lib/drawWatermark';
import { validateMagicBytes, validateWatermarkFileMeta } from '../lib/validateWatermarkFile';
import {
  DEFAULT_CONFIG,
  OPACITY_MAX,
  OPACITY_MIN,
  ROTATION_MAX_DEG,
  ROTATION_MIN_DEG,
  clampOpacity,
  clampRotation,
  type Anchor,
  type WatermarkConfig,
} from '../lib/watermarkLayout';
import { DOCUMENT_PRESETS, applyPreset, composeText, type DocumentPreset } from '../lib/documentPresets';

const MAX_TEXT_LENGTH = 200;
const MAGIC_BYTES_LENGTH = 16;
const BURN_START_EVENT = 'workspace:burn-start';
const DOWNLOAD_URL_REVOKE_MS = 500;
const EXPORT_ERROR_MESSAGE =
  'Gambar tidak dapat diekspor, kemungkinan karena memori tidak cukup. Coba gunakan gambar yang lebih kecil.';

type ExportFormat = 'png' | 'jpeg';

const ANCHORS: { value: Anchor; label: string }[] = [
  { value: 'top-left', label: 'Kiri atas' },
  { value: 'top-center', label: 'Tengah atas' },
  { value: 'top-right', label: 'Kanan atas' },
  { value: 'center-left', label: 'Kiri tengah' },
  { value: 'center', label: 'Tengah' },
  { value: 'center-right', label: 'Kanan tengah' },
  { value: 'bottom-left', label: 'Kiri bawah' },
  { value: 'bottom-center', label: 'Tengah bawah' },
  { value: 'bottom-right', label: 'Kanan bawah' },
];

const FONT_LABELS: Record<string, string> = {
  'sans-serif': 'Sans-serif',
  serif: 'Serif',
  monospace: 'Monospace',
};

const INPUT_CLASS =
  'w-full rounded-sm border border-hairline dark:border-dark-border bg-white dark:bg-dark-surface text-ink dark:text-dark-ink text-sm px-3 py-2 focus:outline-none focus:border-ink dark:focus:border-dark-ink';
const LABEL_CLASS = 'block text-xs font-semibold text-ink dark:text-dark-ink mb-1.5';
const SECONDARY_BUTTON =
  'inline-flex items-center justify-center gap-2 rounded-sm border border-hairline dark:border-dark-border bg-white dark:bg-dark-surface text-ink dark:text-dark-ink text-sm font-semibold px-4 h-10 cursor-pointer hover:border-ink dark:hover:border-dark-ink transition-colors disabled:cursor-not-allowed disabled:opacity-60';

/** Joins non-empty purpose and date as "<tujuan> – <tanggal>"; a lone part is used as is. */
function buildText(purpose: string, date: string): string {
  const p = purpose.trim();
  const d = date.trim();
  const joined = p && d ? composeText(p, d) : p || d;
  return joined.slice(0, MAX_TEXT_LENGTH);
}

export const WatermarkEditor: React.FC = () => {
  const { canvasRef, loadImage, paintWatermark, exportBlob, clearCanvas } = useWatermarkCanvas();

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceDims, setSourceDims] = useState<{ width: number; height: number } | null>(null);
  const [config, setConfig] = useState<WatermarkConfig>({ ...DEFAULT_CONFIG, fontFamily: 'sans-serif' });
  const [purpose, setPurpose] = useState('');
  const [dateText, setDateText] = useState('');
  const [textManuallyEdited, setTextManuallyEdited] = useState(false);
  const [pendingPreset, setPendingPreset] = useState<DocumentPreset | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [format, setFormat] = useState<ExportFormat>('png');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  /** Unscaled copy of the decoded image, so the preview can repaint on every config change. */
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  /** Active blob: URLs (download). Revoked by releaseAll() and shortly after each download. */
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const revokeTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  /** Bumped by every releaseAll(); invalidates in-flight loads and exports. */
  const loadSeqRef = useRef(0);

  /** Single cleanup path: Reset, file change, unmount, and burn-start all call this. */
  const releaseAll = useCallback(() => {
    loadSeqRef.current += 1;
    for (const timer of revokeTimersRef.current) clearTimeout(timer);
    revokeTimersRef.current.clear();
    for (const url of objectUrlsRef.current) URL.revokeObjectURL(url);
    objectUrlsRef.current.clear();
    clearCanvas();
    if (baseCanvasRef.current) {
      baseCanvasRef.current.width = 0;
      baseCanvasRef.current.height = 0;
      baseCanvasRef.current = null;
    }
    setSourceFile(null);
    setSourceDims(null);
    setConfig({ ...DEFAULT_CONFIG, fontFamily: 'sans-serif' });
    setPurpose('');
    setDateText('');
    setTextManuallyEdited(false);
    setPendingPreset(null);
    setFormat('png');
    setLoading(false);
    setExporting(false);
    setError(null);
    setNotice(null);
  }, [clearCanvas]);

  useEffect(() => {
    const onBurnStart = () => releaseAll();
    window.addEventListener(BURN_START_EVENT, onBurnStart);
    return () => {
      window.removeEventListener(BURN_START_EVENT, onBurnStart);
      releaseAll();
    };
  }, [releaseAll]);

  const trimmedText = config.text.trim();
  const textInvalid = trimmedText === '';
  const hasImage = sourceFile !== null && sourceDims !== null;
  const downloadDisabled = !hasImage || textInvalid || loading || exporting;
  const remaining = MAX_TEXT_LENGTH - config.text.length;

  const updateConfig = (patch: Partial<WatermarkConfig>) => setConfig((c) => ({ ...c, ...patch }));

  const selectFiles = async (files: FileList | null) => {
    const { file: first, multiple } = pickFirstFile<File>(files);
    if (!first || loading) return;

    const multipleNotice = multiple ? 'Hanya satu gambar yang diproses. File pertama dipilih, file lainnya diabaikan.' : null;
    setNotice(multipleNotice);

    const meta = validateWatermarkFileMeta(first);
    if (!meta.ok) {
      setError(meta.errorMessage);
      return;
    }

    let seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const head = new Uint8Array(await first.slice(0, MAGIC_BYTES_LENGTH).arrayBuffer());
      const magic = validateMagicBytes(first.type, head);
      if (!magic.ok) {
        setError(magic.errorMessage);
        return;
      }

      releaseAll(); // the previous image goes before the new one is shown
      seq = loadSeqRef.current;
      setLoading(true);
      setNotice(multipleNotice); // releaseAll() cleared it
      const dims = await loadImage(first); // checks megapixels before drawing
      if (seq !== loadSeqRef.current) return;

      const canvas = canvasRef.current;
      if (canvas) {
        const base = baseCanvasRef.current ?? document.createElement('canvas');
        base.width = canvas.width;
        base.height = canvas.height;
        base.getContext('2d')?.drawImage(canvas, 0, 0);
        baseCanvasRef.current = base;
      }

      setSourceFile(first);
      setFormat(first.type === 'image/jpeg' ? 'jpeg' : 'png');
      setSourceDims(dims);
      setError(null);
    } catch (e) {
      if (seq === loadSeqRef.current) {
        setError(e instanceof Error && e.message ? e.message : 'Gambar tidak dapat dibaca.');
      }
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  };

  // Repaint the preview synchronously whenever the image or config changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    const base = baseCanvasRef.current;
    if (!canvas || !base || !sourceDims) return;
    paintWatermark((ctx) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(base, 0, 0);
      drawWatermarkText(ctx, config, { width: canvas.width, height: canvas.height });
    });
  }, [config, sourceDims, canvasRef, paintWatermark]);

  const onDownload = async () => {
    if (downloadDisabled) return;
    const seq = loadSeqRef.current;
    setExporting(true);
    setError(null);
    try {
      const blob = await exportBlob(format === 'jpeg' ? 'image/jpeg' : 'image/png', 0.92);
      if (seq !== loadSeqRef.current) return; // reset or file change while exporting
      if (!blob) {
        setError(EXPORT_ERROR_MESSAGE);
        return;
      }
      const url = URL.createObjectURL(blob);
      objectUrlsRef.current.add(url);
      const a = document.createElement('a');
      a.href = url;
      a.download = watermarkFilename(new Date(), format);
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      const timer = setTimeout(() => {
        revokeTimersRef.current.delete(timer);
        if (objectUrlsRef.current.delete(url)) URL.revokeObjectURL(url);
      }, DOWNLOAD_URL_REVOKE_MS);
      revokeTimersRef.current.add(timer);
    } catch {
      if (seq === loadSeqRef.current) setError(EXPORT_ERROR_MESSAGE);
    } finally {
      if (seq === loadSeqRef.current) setExporting(false);
    }
  };

  const onTextChange = (value: string) => {
    updateConfig({ text: value.slice(0, MAX_TEXT_LENGTH) });
    setTextManuallyEdited(true);
  };

  const onPurposeOrDate = (nextPurpose: string, nextDate: string) => {
    setPurpose(nextPurpose);
    setDateText(nextDate);
    const composed = buildText(nextPurpose, nextDate);
    if (composed) {
      updateConfig({ text: composed });
      setTextManuallyEdited(false);
    }
  };

  const onPresetChange = (id: string) => {
    const preset = DOCUMENT_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    if (textManuallyEdited && trimmedText !== '') {
      setPendingPreset(preset);
      return;
    }
    setConfig((c) => applyPreset(c, preset));
    setTextManuallyEdited(false);
  };

  const confirmPreset = () => {
    if (pendingPreset) {
      const preset = pendingPreset;
      setConfig((c) => applyPreset(c, preset));
      setTextManuallyEdited(false);
    }
    setPendingPreset(null);
  };

  return (
    <PageShell currentPath="/watermark">
      <div className="max-w-5xl">
        <div className="mb-8">
          <div className="flex items-center gap-2 text-xs font-semibold text-rausch uppercase tracking-wider mb-1">
            <ShieldCheck size={14} />
            <span>Privacy Utility</span>
          </div>
          <h1 className="text-3xl font-bold text-ink dark:text-dark-ink tracking-tight mb-2">Watermark Dokumen</h1>
          <p className="text-sm text-muted dark:text-dark-muted">
            Tempelkan watermark pada KTP, SIM, Kartu Keluarga, Paspor, atau NPWP sebelum dibagikan.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-airbnb-error dark:text-red-400 px-4 py-3 rounded-sm text-sm mb-6 flex items-start gap-2.5"
          >
            <AlertCircle size={18} className="shrink-0 mt-0.5" />
            <div className="flex-1 text-xs">{error}</div>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="bg-surface-strong dark:bg-dark-surface border border-hairline dark:border-dark-border text-ink dark:text-dark-ink px-4 py-3 rounded-sm text-sm mb-6"
          >
            {notice}
          </div>
        )}

        <div className="bg-white dark:bg-dark-card rounded-md shadow-airbnb p-6 border border-hairline-soft dark:border-dark-hairline">
          <div
            data-testid="privacy-notice"
            className="flex items-start gap-2.5 bg-surface-soft dark:bg-dark-surface rounded-sm px-4 py-3 mb-4 text-xs text-ink dark:text-dark-ink"
          >
            <ShieldCheck size={16} className="shrink-0 mt-0.5 text-rausch" />
            <p>
              Gambar diproses hanya di browser Anda dan tidak diunggah ke server. Metadata (EXIF, GPS, info perangkat)
              dihapus karena gambar digambar ulang pada kanvas. Gambar tidak disimpan, dan fitur ini tetap berfungsi
              offline setelah halaman dimuat.
            </p>
          </div>

          <div
            data-testid="dropzone"
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void selectFiles(e.dataTransfer.files);
            }}
            className={`border-2 border-dashed rounded-sm p-8 text-center transition-colors bg-surface-soft/40 dark:bg-dark-surface/40 ${
              dragging ? 'border-ink dark:border-dark-ink' : 'border-hairline dark:border-dark-border'
            }`}
          >
            <input
              type="file"
              ref={inputRef}
              multiple
              disabled={loading}
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              onChange={(e) => {
                void selectFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
              aria-label="Pilih gambar dokumen"
              data-testid="file-input"
            />
            <div className="space-y-3">
              <div className="w-12 h-12 rounded-full bg-surface-strong dark:bg-dark-surface text-muted dark:text-dark-muted mx-auto flex items-center justify-center">
                <Upload size={22} />
              </div>
              <p className="font-semibold text-ink dark:text-dark-ink text-sm">Seret dan lepas gambar di sini</p>
              <p className="text-xs text-muted dark:text-dark-muted">JPEG, PNG, atau WebP, maksimal 25 MB dan 40 megapiksel</p>
              <button
                type="button"
                disabled={loading}
                onClick={() => inputRef.current?.click()}
                className={SECONDARY_BUTTON}
              >
                <FileImage size={16} />
                <span>{loading ? 'Memuat...' : 'Pilih gambar'}</span>
              </button>
            </div>
          </div>

          {hasImage && sourceFile && sourceDims && (
            <p data-testid="file-caption" className="mt-3 text-xs text-muted dark:text-dark-muted break-all">
              <span className="font-semibold text-ink dark:text-dark-ink">{sourceFile.name}</span>
              {' · '}
              {formatFileSize(sourceFile.size)}
              {' · '}
              {sourceDims.width} × {sourceDims.height} px
            </p>
          )}
        </div>

        <div className={`mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] ${hasImage ? '' : 'hidden'}`}>
          <div className="bg-white dark:bg-dark-card rounded-md shadow-airbnb p-4 border border-hairline-soft dark:border-dark-hairline">
            <canvas
              ref={canvasRef}
              aria-label="Pratinjau gambar dokumen ber-watermark"
              role="img"
              className="block max-w-full h-auto mx-auto rounded-sm bg-surface-soft dark:bg-dark-surface"
            />
          </div>

          <div className="bg-white dark:bg-dark-card rounded-md shadow-airbnb p-5 border border-hairline-soft dark:border-dark-hairline space-y-5">
            <div>
              <label htmlFor="wm-preset" className={LABEL_CLASS}>
                Jenis dokumen (teks bawaan)
              </label>
              <select
                id="wm-preset"
                className={INPUT_CLASS}
                value=""
                onChange={(e) => onPresetChange(e.target.value)}
              >
                <option value="">Pilih jenis dokumen</option>
                {DOCUMENT_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              {pendingPreset && (
                <div
                  role="alertdialog"
                  aria-label="Konfirmasi timpa teks watermark"
                  className="mt-3 rounded-sm border border-hairline dark:border-dark-border bg-surface-soft dark:bg-dark-surface p-3 text-xs text-ink dark:text-dark-ink"
                >
                  <p className="mb-2">Teks watermark yang sudah Anda ubah akan ditimpa dengan teks {pendingPreset.label}. Lanjutkan?</p>
                  <div className="flex gap-2">
                    <button type="button" onClick={confirmPreset} className={SECONDARY_BUTTON}>
                      Timpa teks
                    </button>
                    <button type="button" onClick={() => setPendingPreset(null)} className={SECONDARY_BUTTON}>
                      Batal
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="wm-purpose" className={LABEL_CLASS}>
                  Tujuan penggunaan
                </label>
                <input
                  id="wm-purpose"
                  type="text"
                  className={INPUT_CLASS}
                  value={purpose}
                  onChange={(e) => onPurposeOrDate(e.target.value, dateText)}
                />
              </div>
              <div>
                <label htmlFor="wm-date" className={LABEL_CLASS}>
                  Tanggal
                </label>
                <input
                  id="wm-date"
                  type="text"
                  className={INPUT_CLASS}
                  value={dateText}
                  onChange={(e) => onPurposeOrDate(purpose, e.target.value)}
                />
              </div>
            </div>

            <div>
              <label htmlFor="wm-text" className={LABEL_CLASS}>
                Teks watermark
              </label>
              <input
                id="wm-text"
                type="text"
                maxLength={MAX_TEXT_LENGTH}
                className={INPUT_CLASS}
                value={config.text}
                aria-invalid={textInvalid}
                aria-describedby="wm-text-help"
                onChange={(e) => onTextChange(e.target.value)}
              />
              <p id="wm-text-help" className="mt-1 text-xs text-muted dark:text-dark-muted">
                Sisa {remaining} karakter
              </p>
              {textInvalid && (
                <p role="alert" className="mt-1 text-xs text-airbnb-error dark:text-red-400">
                  Teks watermark tidak boleh kosong.
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="wm-font" className={LABEL_CLASS}>
                  Font
                </label>
                <select
                  id="wm-font"
                  className={INPUT_CLASS}
                  value={config.fontFamily ?? 'sans-serif'}
                  onChange={(e) => updateConfig({ fontFamily: e.target.value })}
                >
                  {Object.keys(FONT_FAMILIES).map((key) => (
                    <option key={key} value={key}>
                      {FONT_LABELS[key] ?? key}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="wm-color" className={LABEL_CLASS}>
                  Warna
                </label>
                <input
                  id="wm-color"
                  type="color"
                  className="h-10 w-full rounded-sm border border-hairline dark:border-dark-border bg-white dark:bg-dark-surface cursor-pointer"
                  value={config.colorHex}
                  onChange={(e) => updateConfig({ colorHex: e.target.value })}
                />
              </div>
            </div>

            <div>
              <label htmlFor="wm-size" className={LABEL_CLASS}>
                Ukuran ({config.sizeScale.toFixed(1)}×)
              </label>
              <input
                id="wm-size"
                type="range"
                min={0.5}
                max={3}
                step={0.1}
                value={config.sizeScale}
                onChange={(e) => updateConfig({ sizeScale: Number(e.target.value) })}
                className="w-full accent-rausch"
              />
            </div>

            <fieldset>
              <legend className={LABEL_CLASS}>Mode</legend>
              <div className="flex gap-4 text-sm text-ink dark:text-dark-ink">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="wm-mode"
                    value="tiled"
                    checked={config.mode === 'tiled'}
                    onChange={() => updateConfig({ mode: 'tiled' })}
                  />
                  <span>Berulang (tiled)</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="wm-mode"
                    value="single"
                    checked={config.mode === 'single'}
                    onChange={() => updateConfig({ mode: 'single' })}
                  />
                  <span>Tunggal (single)</span>
                </label>
              </div>
            </fieldset>

            <fieldset disabled={config.mode !== 'single'} className="disabled:opacity-60">
              <legend className={LABEL_CLASS}>Posisi (mode tunggal)</legend>
              <div role="radiogroup" aria-label="Posisi watermark" className="grid grid-cols-3 gap-1.5">
                {ANCHORS.map((a) => {
                  const selected = config.anchor === a.value;
                  return (
                    <button
                      key={a.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={a.label}
                      title={a.label}
                      onClick={() => updateConfig({ anchor: a.value })}
                      className={`h-9 rounded-sm border text-xs font-semibold cursor-pointer disabled:cursor-not-allowed ${
                        selected
                          ? 'bg-rausch text-white border-transparent'
                          : 'bg-white dark:bg-dark-surface text-ink dark:text-dark-ink border-hairline dark:border-dark-border hover:border-ink dark:hover:border-dark-ink'
                      }`}
                    >
                      {a.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div>
              <label htmlFor="wm-rotation" className={LABEL_CLASS}>
                Rotasi ({Math.round(clampRotation(config.rotationDeg))}°)
              </label>
              <input
                id="wm-rotation"
                type="range"
                min={ROTATION_MIN_DEG}
                max={ROTATION_MAX_DEG}
                step={1}
                value={config.rotationDeg}
                onChange={(e) => updateConfig({ rotationDeg: clampRotation(Number(e.target.value)) })}
                className="w-full accent-rausch"
              />
            </div>

            <div>
              <label htmlFor="wm-opacity" className={LABEL_CLASS}>
                Opacity ({Math.round(clampOpacity(config.opacity) * 100)}%)
              </label>
              <input
                id="wm-opacity"
                type="range"
                min={Math.round(OPACITY_MIN * 100)}
                max={Math.round(OPACITY_MAX * 100)}
                step={1}
                value={Math.round(config.opacity * 100)}
                onChange={(e) => updateConfig({ opacity: clampOpacity(Number(e.target.value) / 100) })}
                className="w-full accent-rausch"
              />
              <p className="mt-2 flex items-start gap-1.5 text-xs text-muted dark:text-dark-muted">
                <Info size={13} className="shrink-0 mt-0.5" />
                <span>Hindari menutupi NIK, nama, dan foto wajah pemilik dokumen agar dokumen tetap terbaca.</span>
              </p>
            </div>

            <div className="pt-4 border-t border-hairline-soft dark:border-dark-hairline">
              <fieldset className="mb-3">
                <legend className={LABEL_CLASS}>Format keluaran</legend>
                <div className="flex gap-4 text-sm text-ink dark:text-dark-ink">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="wm-format"
                      value="png"
                      checked={format === 'png'}
                      onChange={() => setFormat('png')}
                    />
                    <span>PNG</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="wm-format"
                      value="jpeg"
                      checked={format === 'jpeg'}
                      onChange={() => setFormat('jpeg')}
                    />
                    <span>JPEG</span>
                  </label>
                </div>
              </fieldset>
              <button
                type="button"
                disabled={downloadDisabled}
                onClick={() => void onDownload()}
                className={`${PRIMARY_BUTTON} w-full`}
              >
                {exporting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                <span>{exporting ? 'Mengekspor...' : 'Download'}</span>
              </button>
              {exporting && (
                <p role="status" className="mt-2 text-xs text-muted dark:text-dark-muted">
                  Memproses gambar...
                </p>
              )}
              <button type="button" onClick={releaseAll} className={`${SECONDARY_BUTTON} w-full mt-3`}>
                <RotateCcw size={16} />
                <span>Reset</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </PageShell>
  );
};
