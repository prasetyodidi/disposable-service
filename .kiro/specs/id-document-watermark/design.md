
# Dokumen Desain

## Overview

Fitur ini menambahkan satu mini app mandiri **Watermark Dokumen** ke Disposable Service Workspace: pengguna mengunggah gambar dokumen sensitif (KTP, SIM, Kartu Keluarga, Paspor, NPWP), menyusun teks watermark dengan pratinjau langsung, lalu mengunduh hasilnya dalam format PNG atau JPEG. Berbeda dari seluruh mini app lain di Workspace ini (Pandoc, Metadata Scrubber, Secret Redactor, JWT Inspector, PDF to Markdown), fitur ini **tidak memiliki rute API dan tidak menyentuh server sama sekali untuk isi gambar**: seluruh pembacaan file, penggambaran ulang, dan ekspor berjalan di `HTMLCanvasElement` milik browser. Server Rust hanya menyajikan halaman statis `/watermark` dan mengirim header `Content-Security-Policy` (CSP) yang ketat pada semua halaman HTML.

Mini app memiliki:
- Satu halaman `/watermark` (`frontend/src/pages/watermark.astro` + `AppRouter` page `'watermark'`), memakai `PageShell` seperti halaman lain dan memerlukan `Authenticated_Session` seperti mini app lain.
- Satu komponen utama `WatermarkEditor.tsx` dan satu modul matematika murni `lib/watermarkLayout.ts` yang bebas dari DOM sehingga dapat diuji dengan property-based testing (`fast-check`, sudah menjadi dev dependency di `frontend/package.json`).
- Tautan Navbar ke-7 dan satu kartu baru pada `DashboardView`.
- Middleware header keamanan baru di `crates/server/src/main.rs` yang menambahkan `Content-Security-Policy`, `X-Content-Type-Options`, dan `Referrer-Policy` pada setiap respons HTML, berlaku untuk seluruh halaman yang ada (`/`, `/pandoc`, `/monitor`, `/scrubber`, `/redactor`, `/pdf-to-markdown`, `/login`, `/setup`) maupun halaman baru `/watermark`.

Cakupan Fase 1 mengikuti asumsi pada `requirements.md`: preset dokumen hanya mengisi teks bawaan, format keluaran PNG atau JPEG kualitas 0,92, batas 25 MB dan 40 megapiksel, opacity 5–80%, rotasi −90° sampai 90°. Di luar cakupan: penyimpanan riwayat watermark, dukungan PDF sebagai Source_Image, dan watermark berbasis gambar/logo.

### Keputusan Desain Utama

| Keputusan | Alasan |
|---|---|
| Matematika tata letak watermark (grid tile, posisi 9-anchor, pembatasan opacity/rotasi, nama berkas) ditulis sebagai fungsi murni tanpa DOM di `frontend/src/lib/watermarkLayout.ts`, dipanggil oleh komponen React yang menggambar ke Canvas. | Fungsi murni dengan input/output jelas cocok untuk `fast-check` (Req 10.6, 10.7); memisahkan logika yang diuji berat dari kode yang butuh DOM/Canvas nyata. |
| Deteksi format dari magic bytes (`frontend/src/lib/detectImageFormat.ts`) terpisah dari validasi MIME type (`validateWatermarkFile.ts`), mengikuti pola `validatePdfFile.ts` yang sudah ada. | Req 3.8 mewajibkan magic bytes dicocokkan terhadap MIME type yang diklaim; memisahkan fungsi membuat keduanya diuji sendiri-sendiri, mengikuti konvensi modul `lib/` yang sudah dipakai `pdf-to-markdown`. |
| Render ke Canvas, baca orientasi EXIF, dan ekspor `toBlob()` ditempatkan di hook `useWatermarkCanvas.ts` yang menerima `Watermark_Config` dan `Source_Image` sebagai argumen murni dan mengembalikan referensi canvas + fungsi `exportBlob()`. Hook ini TIDAK memanggil `fetch`. | Memisahkan efek samping DOM (Canvas API tidak tersedia murni di Node/jsdom untuk piksel nyata) dari logika tata letak yang bisa diuji properti. Memudahkan audit "0 network request" karena satu-satunya tempat yang menyentuh gambar tidak mengimpor modul jaringan apa pun. |
| EXIF orientation dibaca manual dari segmen APP1 JPEG (fungsi kecil `readExifOrientation(bytes): 1..8`) tanpa menambah dependensi npm baru. | `package.json` tidak memiliki pustaka EXIF; menambah dependensi baru untuk field tunggal (orientasi) tidak proporsional. Fungsi ini murni (menerima `Uint8Array`, mengembalikan angka) sehingga tetap bisa diuji dengan contoh-contoh baku. |
| Tombol Reset dan unmount dikelola lewat satu fungsi `releaseAll()` di dalam `WatermarkEditor` yang menyimpan semua `Object_URL` aktif dalam `useRef<Set<string>>` dan me-revoke semuanya, lalu dipanggil dari `onClick` Reset dan dari `useEffect` cleanup. | Req 5.1, 5.3, 5.4, 5.6 menuntut parity sumber revoke yang sama pada Reset, ganti file, unmount, dan selesai download; satu fungsi menghindari logika revoke yang bercabang dan lupa salah satu jalur. |
| Halaman `/watermark` tidak merender `<FloatingMonitor/>` dengan menambahkan page type baru `'watermark'` ke `PAGE_PATH`/`AppRouter` dan mengecualikannya secara eksplisit pada kondisi render `FloatingMonitor`, sama seperti `'monitor'` sudah dikecualikan. | Req 7.7. Pola pengecualian per-page sudah ada di `AppRouter.tsx` (`page !== 'monitor' && <FloatingMonitor />}`); mengikuti pola yang sama, kini `page !== 'monitor' && page !== 'watermark'`. |
| CSP, `X-Content-Type-Options`, dan `Referrer-Policy` dipasang lewat `axum::middleware::map_response` baru (`security_headers`) yang memeriksa `Content-Type` respons: header ditambahkan hanya jika `text/html`. Middleware dipasang di luar `fallback_service(serve_dir)` dan di luar `api_router`, membungkus kedua cabang `Router` pada `main.rs`. | Req 8.1, 8.4, 8.5, 8.6: CSP harus ada pada semua halaman HTML (termasuk yang disajikan via rewrite `spa_rewrite` ke `index.html`/`*.html`) tetapi TIDAK boleh mengubah status/isi aset non-HTML (`_astro/*.js`, `*.css`, `favicon.svg`) atau respons API JSON. Memeriksa `Content-Type` keluar (bukan path masuk) aman terhadap rewrite SPA karena diterapkan setelah `ServeDir`/`ServeFile` menentukan tipe konten sesungguhnya. |
| `script-src 'self'` tanpa `unsafe-inline`: skrip inline bawaan Astro (`<script is:inline>` tema gelap di `Layout.astro`, dan skrip hydration kecil yang disisipkan Astro `build.format = "file"`) diberi hash SHA-256 yang dihitung saat build frontend dan ditulis ke berkas `frontend/dist/csp-hashes.json`, dibaca oleh server sekali saat start dan disisipkan ke `script-src`. | Lihat riset di bawah: build `frontend/dist/*.html` saat ini memuat 3 elemen `<script>` inline tanpa atribut `src` per halaman (highlighted di "Temuan dari Pembacaan Kode"). Mengizinkan `unsafe-inline` melemahkan tujuan Req 8.2; hash per build adalah pendekatan CSP standar untuk skrip inline statis yang tidak berubah per-request. |
| `img-src 'self' blob: data:` dipertahankan satu CSP yang sama untuk SEMUA halaman (tidak ada CSP khusus `/watermark`), karena `blob:` dan `data:` sudah dibutuhkan halaman lain (`MetadataScrubber`/`PandocConverter` membuat Object URL dari respons `blob()` untuk `<a download>`, bukan `<img>`, tetapi direktif `img-src` yang longgar tidak menimbulkan risiko baru dan menyederhanakan satu middleware global). | Req 8.1 menuntut direktif `img-src 'self' blob: data:` persis; Req 8.4 menuntut CSP yang SAMA pada semua halaman HTML statis. Satu kebijakan global menghindari percabangan per-route yang rawan "halaman yang terlewat". |
| Modul layout watermark memakai sistem koordinat dan ukuran berupa **angka desimal (number)** dinormalisasi 0..1 relatif terhadap lebar/tinggi Render_Canvas (bukan piksel absolut), lalu dikonversi ke piksel saat menggambar. | Memudahkan uji properti lintas berbagai ukuran gambar (Req 10.6) tanpa duplikasi rumus skala; `fontScale`, `anchor margin`, dan `tile pitch` semuanya proporsional terhadap sisi terpendek sesuai Req 4.9. |
| Navbar ke-7 ditambahkan sebagai entri langsung pada array `NAV_LINKS` yang sudah ada (pola `{href,label,short}`), BUKAN sub-menu "Lainnya". Keputusan dicatat sebagai open decision (lihat bagian "Keputusan Terbuka") karena breakpoint `xl`/`2xl` pada Navbar perlu diverifikasi ulang dengan 7 tautan. | Permintaan eksplisit: jaga default tautan langsung, sebutkan opsi "Lainnya" sebagai alternatif yang bisa dipilih pengguna di kemudian hari tanpa mengubah kontrak test `Navbar.test.tsx` yang ada (mengandalkan `NAV_LINKS` array dan `getByRole('link', {name: ...})`). |

### Riset dan Temuan dari Pembacaan Kode

**Header keamanan tidak ada sama sekali saat ini.** `grep` untuk `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`, dan `SetResponseHeader` di `crates/`, `.github/`, dan `deploy/` tidak menghasilkan kecocokan apa pun. Ini berarti Req 8 membangun middleware baru dari nol, bukan memperluas yang sudah ada.

**Struktur statis Astro.** `astro.config.mjs` memakai `output: 'static'` dan `build: { format: 'file' }`, menghasilkan `frontend/dist/{index,login,monitor,pandoc,pdf-to-markdown,redactor,scrubber,setup}.html` datar, dibungkus oleh `ServeDir`/`ServeFile` dan rewrite `spa_rewrite` di `main.rs` (lihat kutipan kode di `crates/server/src/main.rs`, fungsi `spa_rewrite`, yang menerjemahkan clean URL `/scrubber` menjadi file `scrubber.html`). Menambah `frontend/src/pages/watermark.astro` otomatis menghasilkan `frontend/dist/watermark.html` dan rewrite yang ada sudah menanganinya tanpa perubahan pada `main.rs` selain middleware header.

**Setiap halaman HTML yang di-build memuat tepat 3 elemen `<script>` tanpa atribut `src`:**
1. Skrip tema gelap di `Layout.astro` (`<script is:inline>...localStorage.getItem('disposable_theme')...</script>`), isinya identik di semua halaman.
2. Skrip bootstrap custom element `astro-island` (`(()=>{var e=async t=>{await(await t())()};(self.Astro||(self.Astro={})).only=e;...})()`), dihasilkan otomatis oleh Astro untuk `client:only="react"`, isinya identik di semua halaman.
3. Skrip hydrator `astro-island` utama (definisi `class y extends HTMLElement{...}`), juga dihasilkan otomatis, isinya identik di semua halaman.

Verifikasi lewat `grep -o '<script[^>]*>' dist/*.html | sort | uniq -c` menunjukkan tepat 3 kecocokan `<script>` (tanpa atribut apa pun, jadi semuanya inline) di masing-masing dari 8 halaman yang sudah di-build. Tidak ada `<script src=...>` eksternal apa pun; semua kode JS yang dimuat lewat `src` datang dari `astro-island` memuat modul lewat `import()` dinamis dari path relatif Workspace sendiri (`/_astro/*.js`), yang cocok dengan `script-src 'self'` tanpa perlu hash tambahan (modul yang dimuat lewat `<script type="module" src="/_astro/...">` juga perlu masuk `script-src 'self'`, yang sudah terpenuhi karena originnya sama).

Karena isi ketiga skrip inline ini **identik pada tiap halaman** dan berasal dari build yang sama (Astro + plugin React yang sama), ketiganya memiliki hash SHA-256 yang sama di semua halaman. Ini menyederhanakan Keputusan Desain di atas: cukup 2–3 nilai hash tetap per build, bukan satu per halaman.

**`img-src`/Object URL pada halaman lain.** `MetadataScrubber.tsx` dan `PandocConverter.tsx` memanggil `URL.createObjectURL(blob)` hanya untuk elemen `<a download>` tersembunyi (memicu unduhan), bukan untuk `<img src=...>`. `BurnOverlay.tsx` memakai `EventSource('/api/burn/events')`, yang berada di bawah `connect-src 'self'` (sama origin, aman). Tidak ada `<iframe>`, `<object>`, `srcDoc`, atau `dangerouslySetInnerHTML` di seluruh `frontend/src/components`. Ini menguatkan bahwa direktif CSP pada Req 8.1 (`object-src 'none'`, tanpa `frame-src` longgar) tidak memutus fungsi apa pun yang ada.

**Tidak ada perbedaan Lambda untuk header statis.** `deploy/Dockerfile.lambda` menjalankan binary `disposable-server` yang sama dengan image Docker biasa (`deploy/Dockerfile`), hanya beda variabel lingkungan (`PORT`, `PDF_MD_MAX_BYTES`, dll). Middleware header keamanan berada di kode Rust yang sama untuk kedua image, sehingga tidak perlu logika khusus Lambda.

**CI frontend saat ini.** `.github/workflows/ci.yml` job `frontend` menjalankan `npm ci`, `npx tsc --noEmit`, `npm test` (alias `vitest --run`), `npm run build`, tanpa Playwright maupun browser apa pun. Req 10.1–10.4 menuntut `Offline_E2E_Test` berbasis Playwright dengan CDP `Network.emulateNetworkConditions`; ini memerlukan dependensi baru (`@playwright/test`) dan langkah instalasi browser (`npx playwright install --with-deps chromium`) serta build + jalankan server backend+frontend sebelum menjalankan tes, karena E2E butuh server HTTP nyata (tidak seperti `vitest` yang memakai jsdom). Ini dirinci pada bagian "Pengujian End-to-End Offline" di bawah.

**`fast-check` sudah menjadi dev dependency** (`frontend/package.json`, versi `4.10.2`) dan sudah dipakai di `lib/parsePdfOptions.test.ts` dan `components/PdfToMarkdown.warnings.test.tsx`, jadi desain ini mengikuti pola yang sudah berjalan tanpa dependensi baru.

**Pola komponen mini app yang ada** (`MetadataScrubber.tsx`): `useRef<AbortController>` untuk membatalkan fetch pada unmount, `pickFirstFile()` dari `lib/pickFirstFile.ts` untuk menangani seleksi multi-file, `formatFileSize()` dari `lib/formatFileSize.ts`, tombol utama memakai `PRIMARY_BUTTON` dari `lib/ui.ts`, galat ditampilkan dalam `<div role="alert">`. Watermark_Editor mengikuti pola yang sama untuk Req 3.4 (`pickFirstFile`), Req 3.9 (`formatFileSize`), dan Req 9.5 (`role="alert"`), kecuali bahwa Watermark_Editor tidak memanggil `fetch` sama sekali.

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser (/watermark)"]
        Nav[Navbar: tautan ke-7 Watermark Dokumen]
        Page[WatermarkPage.astro → AppRouter page='watermark']
        WE[WatermarkEditor.tsx]
        Hook[useWatermarkCanvas.ts: decode EXIF, draw, toBlob]
        Lib[lib: watermarkLayout.ts, detectImageFormat.ts, validateWatermarkFile.ts, clamp.ts, watermarkFilename.ts]
        Canvas[(Render_Canvas)]
    end

    subgraph Server["disposable-server (axum)"]
        SecMW[security_headers middleware: CSP + nosniff + Referrer-Policy pada respons text/html]
        Rewrite[spa_rewrite: clean URL → *.html]
        ServeDir[ServeDir dist/]
        AuthChk[AppRouter: fetch /api/auth/status]
    end

    Page --> WE
    WE --> Lib
    WE --> Hook --> Canvas
    Nav --> Page
    WE -.satu kali saat mount.-> AuthChk
    AuthChk -.request jaringan HANYA sebelum pengeditan dimulai.-> SecMW
    SecMW --> Rewrite --> ServeDir

    classDef noNet fill:#e8f8ec,stroke:#2e7d32;
    class WE,Hook,Lib,Canvas noNet;
```

Catatan: `AppRouter` memanggil `GET /api/auth/status` sekali saat halaman dimuat (pola yang sama dengan semua halaman lain, lihat `AppRouter.tsx`). Req 1.3 membatasi "0 request jaringan" pada **tindakan pengeditan dan pengunduhan setelah pemuatan awal selesai** (pemilihan file, ubah config, Reset, Download) — bukan pemeriksaan auth saat mount, yang konsisten dengan Req 7.2. `Offline_E2E_Test` mengaktifkan mode offline SETELAH pemuatan awal selesai, sesuai Req 10.1/10.2.

### Alur Edit → Unduh (Sepenuhnya di Klien)

```mermaid
sequenceDiagram
    participant U as Pengguna
    participant WE as WatermarkEditor
    participant V as validateWatermarkFile + detectImageFormat
    participant H as useWatermarkCanvas
    participant C as Render_Canvas
    participant L as watermarkLayout (murni)

    U->>WE: pilih/jatuhkan file
    WE->>V: validasi MIME, ukuran, megapiksel, magic bytes
    V-->>WE: Source_Image diterima atau pesan galat
    WE->>H: loadImage(Source_Image)
    H->>H: readExifOrientation(bytes)
    H->>C: drawImage sesuai orientasi
    WE->>L: computeLayout(config, canvasSize)
    L-->>WE: posisi/ukuran teks (Single) atau grid (Tiled)
    WE->>C: gambar teks watermark (stroke + fill) sesuai layout
    U->>WE: ubah Watermark_Config (debounce tidak diperlukan; redraw sinkron < 200ms)
    WE->>L: computeLayout(config baru, canvasSize)
    L-->>WE: layout baru
    WE->>C: redraw
    U->>WE: klik Download
    WE->>H: exportBlob(format, quality)
    H->>C: canvas.toBlob(callback, mime, quality)
    C-->>H: Export_Blob atau null
    H-->>WE: Export_Blob
    WE->>WE: buat Object_URL, trigger <a download>, revoke dalam 1s
    U->>WE: klik Reset
    WE->>WE: releaseAll(): revoke semua Object_URL, canvas.width=canvas.height=0, kembalikan state awal
```

Tidak ada langkah dalam diagram ini yang memanggil `fetch`, `XMLHttpRequest`, `WebSocket`, atau `EventSource`. Satu-satunya I/O adalah `FileReader`/`createImageBitmap` (baca lokal) dan `canvas.toBlob` (komputasi lokal).

### Penempatan Kode

```
frontend/src/pages/watermark.astro                    (baru) sama pola dengan scrubber.astro/pdf-to-markdown.astro
frontend/src/components/AppRouter.tsx                  + page 'watermark', import WatermarkEditor, exclude FloatingMonitor
frontend/src/components/WatermarkEditor.tsx            (baru) komponen utama: upload, kontrol, preview, download, reset
frontend/src/components/Navbar.tsx                     + entri ke-7 pada NAV_LINKS
frontend/src/components/DashboardView.tsx              + satu kartu baru dengan href="/watermark"
frontend/src/hooks/useWatermarkCanvas.ts                (baru) decode EXIF orientation, draw, toBlob, revoke
frontend/src/lib/watermarkLayout.ts                     (baru) fungsi murni: computeSingleLayout, computeTileLayout, clampOpacity, clampRotation
frontend/src/lib/detectImageFormat.ts                   (baru) magic bytes → 'jpeg' | 'png' | 'webp' | null
frontend/src/lib/validateWatermarkFile.ts                (baru) MIME + ukuran + megapiksel + magic bytes
frontend/src/lib/watermarkFilename.ts                    (baru) pola watermarked-<yyyymmdd-HHMMSS>.<ext>
frontend/src/lib/documentPresets.ts                      (baru) daftar Document_Preset → teks bawaan
frontend/src/lib/readExifOrientation.ts                  (baru) baca APP1 EXIF orientation dari Uint8Array JPEG
crates/server/src/security_headers.rs                    (baru) middleware CSP/nosniff/Referrer-Policy + muat hash skrip inline
crates/server/src/main.rs                                 + pasang security_headers di kedua cabang Router, baca csp-hashes.json saat start
crates/server/tests/security_headers.rs                   (baru) tes header pada setiap rute HTML dan non-perubahan pada aset statis
frontend/scripts/compute-csp-hashes.mjs                   (baru) dijalankan setelah `astro build`, menulis dist/csp-hashes.json
frontend/package.json                                     script build: "astro build && node scripts/compute-csp-hashes.mjs"
frontend/tests/e2e/watermark-offline.spec.ts               (baru) Playwright: offline network, assert 0 request, verifikasi EXIF hilang, Object_URL=0
frontend/playwright.config.ts                              (baru)
.github/workflows/ci.yml                                   job frontend: + langkah Playwright (lihat bagian tersendiri)
README.md, AGENTS.md                                       + deskripsi mini app Watermark Dokumen
```

## Components and Interfaces

### `lib/watermarkLayout.ts` (murni, diuji properti)

```ts
export type Anchor =
  | 'top-left' | 'top-center' | 'top-right'
  | 'center-left' | 'center' | 'center-right'
  | 'bottom-left' | 'bottom-center' | 'bottom-right';

export interface WatermarkConfig {
  text: string;
  mode: 'single' | 'tiled';
  anchor: Anchor;        // dipakai hanya pada mode 'single'
  opacity: number;        // sebelum clamp; nilai efektif lewat clampOpacity
  rotationDeg: number;    // sebelum clamp; nilai efektif lewat clampRotation
  sizeScale: number;      // > 0, mengalikan ukuran font dasar
  colorHex: string;
}

export interface CanvasSize { width: number; height: number } // piksel, > 0

export interface SinglePlacement {
  /** Titik tengah teks, dalam piksel, dalam batas kanvas dengan margin. */
  x: number;
  y: number;
  fontSizePx: number;
}

export interface TileCell {
  x: number;
  y: number;
  fontSizePx: number;
}

export const OPACITY_MIN = 0.05;
export const OPACITY_MAX = 0.80;
export const ROTATION_MIN_DEG = -90;
export const ROTATION_MAX_DEG = 90;
/** Margin minimum Single_Mode: 2% sisi terpendek (Req 4.8). */
export const MIN_MARGIN_RATIO = 0.02;
/** Rasio ukuran font dasar relatif sisi terpendek (Req 4.9). */
export const BASE_FONT_RATIO = 0.045;

export function clampOpacity(value: number): number;
export function clampRotation(value: number): number;

/** Ukuran font proporsional terhadap sisi terpendek kanvas. */
export function computeFontSizePx(canvas: CanvasSize, sizeScale: number): number;

/** Posisi satu watermark pada Anchor_Position terpilih, margin >= 2% sisi terpendek. */
export function computeSingleLayout(canvas: CanvasSize, anchor: Anchor, sizeScale: number): SinglePlacement;

/**
 * Grid Tiled_Mode yang menutupi seluruh kanvas. Jarak antar sel (pitch) adalah
 * fungsi dari fontSizePx sehingga pola lebih padat pada kanvas kecil dan lebih
 * jarang pada kanvas besar, tetapi SELALU menutupi penuh termasuk tepi (sel
 * tambahan "setengah di luar" tetap disertakan supaya tidak ada celah > 1 sel).
 */
export function computeTileLayout(canvas: CanvasSize, sizeScale: number): TileCell[];

/** Pola nama berkas unduhan: watermarked-<yyyymmdd-HHMMSS>.<ext>, dari Date dan format keluaran. */
export function watermarkFilename(now: Date, format: 'png' | 'jpeg'): string;
```

Semua fungsi di atas menerima dan mengembalikan tipe data biasa (angka, string, array), tanpa Canvas, tanpa `window`, tanpa `Date.now()` implisit (waktu selalu diinjeksikan), sehingga `fast-check` dapat memanggilnya ribuan kali per detik di Node.

### `lib/detectImageFormat.ts`

```ts
export type DetectedFormat = 'jpeg' | 'png' | 'webp' | null;
/** Cocokkan magic bytes awal berkas; tidak membaca lebih dari 16 byte pertama. */
export function detectImageFormat(bytes: Uint8Array): DetectedFormat;
```
Mengikuti pola `validatePdfFile.ts` yang sudah memeriksa `%PDF-` di awal berkas.

### `lib/validateWatermarkFile.ts`

```ts
export interface WatermarkFileValidation {
  ok: boolean;
  /** Pesan dalam Bahasa Indonesia siap ditampilkan, hanya terisi saat ok=false. */
  errorMessage: string | null;
}

export const MAX_UPLOAD_BYTES = 26_214_400; // 25 MB
export const MAX_MEGAPIXELS = 40_000_000;

/**
 * Validasi MIME type + ukuran. TIDAK memeriksa megapiksel (butuh decode async,
 * lihat validateImageDimensions di bawah) dan TIDAK memeriksa magic bytes
 * (butuh baca byte, dipanggil terpisah dengan detectImageFormat setelah
 * membaca beberapa byte awal lewat FileReader/slice).
 */
export function validateWatermarkFileMeta(file: { type: string; size: number }): WatermarkFileValidation;

/** Dipanggil setelah decode untuk memeriksa Max_Megapixels (Req 3.7). */
export function validateImageDimensions(width: number, height: number): WatermarkFileValidation;
```

### `lib/readExifOrientation.ts`

```ts
/** Nilai EXIF Orientation standar (1..8); 1 jika tidak ditemukan atau bukan JPEG. */
export function readExifOrientation(bytes: Uint8Array): number;
```
Membaca segmen APP1 (`0xFFE1`) berisi `Exif\0\0` lalu tag `0x0112` dalam TIFF little/big-endian, tanpa dependensi npm. PNG dan WebP tidak memiliki EXIF orientation pada Fase 1 ini (Req 2.1 hanya menyebut "mengikuti orientasi EXIF"; untuk PNG/WebP fungsi selalu mengembalikan 1 = tegak default, perilaku ini dicatat sebagai batasan desain, bukan requirement, karena requirement tidak menuntut penanganan EXIF pada format non-JPEG).

### `lib/documentPresets.ts`

```ts
export interface DocumentPreset { id: string; label: string; defaultText: string }
export const DOCUMENT_PRESETS: readonly DocumentPreset[]; // KTP, SIM, Kartu Keluarga, Paspor, NPWP
```

### `hooks/useWatermarkCanvas.ts`

```ts
export interface UseWatermarkCanvasResult {
  canvasRef: React.RefObject<HTMLCanvasElement>;
  /** Memuat Source_Image ke kanvas, menerapkan rotasi EXIF. Melempar Error pada gagal decode (Req 2.5). */
  loadImage: (file: File) => Promise<{ width: number; height: number }>;
  /** Menggambar ulang watermark sesuai layout yang disediakan caller (lib/watermarkLayout.ts). */
  paintWatermark: (draw: (ctx: CanvasRenderingContext2D) => void) => void;
  /** canvas.toBlob terbungkus Promise; resolve(null) jika toBlob gagal. */
  exportBlob: (mime: 'image/png' | 'image/jpeg', quality?: number) => Promise<Blob | null>;
  /** Reset lebar/tinggi kanvas ke 0 (Req 5.1). */
  clearCanvas: () => void;
}
export function useWatermarkCanvas(): UseWatermarkCanvasResult;
```

Hook ini tidak mengimpor `lib/watermarkLayout.ts` secara langsung; `WatermarkEditor` memanggil `computeSingleLayout`/`computeTileLayout` untuk menghasilkan instruksi gambar, lalu menyerahkan fungsi `draw` ke `paintWatermark`. Pemisahan ini membuat `watermarkLayout.ts` sepenuhnya bebas dari Canvas API sehingga lolos di lingkungan uji `jsdom` tanpa polyfill Canvas.

### `components/WatermarkEditor.tsx`

Tanggung jawab: state `Watermark_Config`, validasi file, orkestrasi `useWatermarkCanvas`, kontrol UI (teks, font, skala, warna, anchor, rotasi, opacity, mode, preset, tanggal/tujuan), tombol Download/Reset, `Privacy_Notice`, region `role="alert"`, pelacakan `Object_URL` aktif dalam `useRef<Set<string>>` untuk `releaseAll()`.

```ts
interface WatermarkEditorState {
  sourceFile: File | null;
  sourceDims: { width: number; height: number } | null;
  config: WatermarkConfig;
  purpose: string;   // kolom "tujuan penggunaan" (Req 4.12)
  dateText: string;  // kolom "tanggal" (Req 4.12)
  textManuallyEdited: boolean; // guard konfirmasi preset (Req 4.11)
  status: 'empty' | 'ready' | 'exporting' | 'error';
  errorMessage: string | null;
  notice: string | null; // mis. "hanya file pertama diterima"
}
```

Tidak ada pemanggilan `fetch`, `XMLHttpRequest`, `WebSocket`, atau `EventSource` di seluruh berkas ini maupun seluruh modul yang diimpornya (dapat diverifikasi lewat `grep -n "fetch(\|XMLHttpRequest\|EventSource\|WebSocket" frontend/src/components/WatermarkEditor.tsx frontend/src/hooks/useWatermarkCanvas.ts frontend/src/lib/watermark*.ts` menghasilkan nol baris; ini menjadi langkah tes unit Req 10.5).

### `components/Navbar.tsx` — Keputusan Terbuka: Tautan Langsung vs "Lainnya"

Default yang diikuti desain ini (dapat diubah pengguna sebelum implementasi):

```ts
const NAV_LINKS = [
  { href: '/', label: 'Dashboard', short: 'Dashboard' },
  { href: '/pandoc', label: 'Pandoc PDF', short: 'Pandoc' },
  { href: '/monitor', label: 'Host Monitor', short: 'Monitor' },
  { href: '/scrubber', label: 'Metadata Scrubber', short: 'Scrubber' },
  { href: '/redactor', label: 'Secret Redactor', short: 'Redactor' },
  { href: '/pdf-to-markdown', label: 'PDF to Markdown', short: 'PDF → MD' },
  { href: '/watermark', label: 'Watermark Dokumen', short: 'Watermark' }, // BARU
] as const;
```

Tidak ada perubahan struktural pada `Navbar.tsx` selain menambah satu baris ke array; rendering desktop (`hidden lg:flex`) dan mobile (`lg:hidden` + `#mobile-nav`) tetap memetakan `NAV_LINKS` secara otomatis (lihat kode `NAV_LINKS.map(...)` yang sudah ada dua kali di `Navbar.tsx`, masing-masing untuk desktop dan mobile). Req 7.5 menuntut tidak ada teks terpotong atau scrollbar horizontal pada viewport ≥1024px dengan 7 tautan; breakpoint `2xl:hidden`/`hidden 2xl:inline` yang sudah ada (menampilkan `short` di bawah `2xl`, `label` penuh di `2xl` ke atas) kemungkinan sudah cukup karena `short: 'Watermark'` singkat, tetapi lebar aktual pada breakpoint `lg`–`xl` dengan 7 item perlu diverifikasi manual/visual saat implementasi (bukan sesuatu yang bisa dibuktikan lewat properti).

**Alternatif yang tersedia jika tautan langsung ternyata memakan tempat:** mengelompokkan tautan yang lebih jarang dipakai (`Redactor`, `Watermark Dokumen`, atau keduanya) di bawah satu dropdown "Lainnya" pada breakpoint sedang, dengan tautan tetap langsung pada mobile `#mobile-nav` dan pada breakpoint lebar. Ini TIDAK diimplementasikan pada desain ini karena instruksi menjaga default tautan langsung; dicatat di bagian "Keputusan Terbuka" di akhir dokumen.

### `components/DashboardView.tsx`

Tambahan satu kartu dengan struktur identik kartu Metadata Scrubber/PDF to Markdown yang sudah ada (ikon `lucide-react`, badge, judul, deskripsi, tombol `<a href="/watermark">`), memenuhi Req 7.6 ("tepat satu kartu atau tautan... memuat teks 'Watermark Dokumen'").

### `crates/server/src/security_headers.rs` (baru)

```rust
pub struct CspConfig {
    /// Nilai lengkap header Content-Security-Policy, dirangkai sekali saat start
    /// dari direktif tetap Req 8.1 + hash skrip inline yang dibaca dari
    /// frontend/dist/csp-hashes.json (atau STATIC_DIR yang sesuai).
    pub header_value: HeaderValue,
}

impl CspConfig {
    /// Membaca <static_dir>/csp-hashes.json (daftar string "sha256-...").
    /// Jika berkas tidak ada (mis. dist belum dibuild), direktif script-src
    /// tetap 'self' tanpa hash tambahan -- skrip inline akan diblokir browser,
    /// yang konsisten dengan Req 8.2 (tidak ada unsafe-inline) dan memberi
    /// sinyal jelas saat build frontend belum menyertakan langkah hash.
    pub fn from_static_dir(dir: &Path) -> Self { /* ... */ }
}

/// Middleware map_response: menambahkan CSP + X-Content-Type-Options + Referrer-Policy
/// HANYA pada respons dengan Content-Type text/html (termasuk text/html; charset=utf-8).
/// Respons lain (JSON API, _astro/*.js, *.css, favicon.svg, SSE) dilewatkan tanpa ubahan.
pub async fn security_headers(
    State(csp): State<Arc<CspConfig>>,
    req: Request<Body>,
    next: Next,
) -> Response { /* ... */ }
```

Direktif tetap (Req 8.1, 8.2, 8.6):
```
default-src 'self'; script-src 'self' <hash-1> <hash-2> <hash-3>; connect-src 'self';
img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none';
form-action 'self'
```
ditambah header terpisah `X-Content-Type-Options: nosniff` dan `Referrer-Policy: no-referrer`. Tidak ada `report-uri`/`report-to` (Req 8.7).

Pemasangan di `main.rs`: middleware dibungkus di level `Router` TERLUAR pada kedua cabang (`static_dir.exists()` dan fallback tanpa frontend), setelah `TraceLayer`, sehingga berlaku juga untuk respons `fallback service`/`ServeFile::new(index_file)` dan untuk pesan teks fallback ("Disposable Service Workspace API is running..." dikirim sebagai `text/plain`, bukan `text/html`, sehingga middleware tidak menambah header padanya — konsisten karena bukan "halaman HTML" sesungguhnya).

### `frontend/scripts/compute-csp-hashes.mjs` (baru, Node, tanpa dependensi npm baru)

Dijalankan setelah `astro build`: membaca satu berkas HTML hasil build (isi skrip inline identik di semua halaman per temuan riset di atas), mengekstrak isi tiap elemen `<script>` tanpa atribut `src`, menghitung SHA-256 base64 (`crypto.createHash('sha256')` dari modul inti Node, tanpa dependensi baru), menulis array `["sha256-...", ...]` ke `dist/csp-hashes.json`. Jika suatu hari isi skrip berbeda antar halaman (misalnya Astro menyisipkan data per halaman ke dalam skrip inline), skrip ini diperluas untuk mengumpulkan hash dari SEMUA halaman `dist/*.html`, bukan satu saja; desain awal memakai satu halaman sampel karena temuan riset menunjukkan isi identik saat ini.

## Data Models

Seluruh "data model" fitur ini berada di sisi klien dan tidak persisten (tidak ada skema database, tidak ada DTO baru di `crates/common`). Representasi:

```ts
// frontend/src/lib/watermarkLayout.ts (lihat signature lengkap di atas)
type Anchor = 'top-left' | 'top-center' | 'top-right'
            | 'center-left' | 'center' | 'center-right'
            | 'bottom-left' | 'bottom-center' | 'bottom-right';

interface WatermarkConfig {
  text: string;        // 0..200 karakter tervalidasi di WatermarkEditor, bukan di lib murni
  mode: 'single' | 'tiled';
  anchor: Anchor;
  opacity: number;      // nilai mentah; nilai efektif = clampOpacity(opacity)
  rotationDeg: number;  // nilai mentah; nilai efektif = clampRotation(rotationDeg)
  sizeScale: number;    // > 0
  colorHex: string;     // '#rrggbb', satu-satunya nilai warna heksadesimal literal yang diizinkan (Req 7.10)
}
```

Nilai bawaan (Req 4.3, requirements Asumsi #2): `mode: 'tiled'`, `opacity: 0.30`, `rotationDeg: -30`, `anchor: 'center'`, `sizeScale: 1.0`.

Server tidak menyimpan representasi apa pun dari fitur ini di `AppState`; tidak ada rute, tidak ada `EphemeralDownload`, tidak ada entri Burn Workspace tambahan selain pembersihan memori tab milik browser sendiri (Req 7.9 ditangani sepenuhnya di `WatermarkEditor` lewat event listener pada SSE burn yang SUDAH ada di `BurnOverlay`, lihat bagian Error Handling).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Prework Acceptance Criteria Testing

Prework lengkap disimpan lewat tool `prework` (lihat panggilan tool pada sesi ini) untuk Requirement 1–10. Ringkasan klasifikasi:
- **PROPERTY**: tata letak Single_Mode dalam batas kanvas (4.8, 10.6), tata letak Tiled_Mode menutupi kanvas (4.7, 10.6), pembatasan opacity/rotasi dan idempotensinya (4.4, 10.7), determinisme redraw (4.14), deteksi magic bytes (3.8, 10.8), round-trip PNG (6.8), ukuran font proporsional (4.9), nama berkas unduhan (6.4), validasi ukuran/megapiksel (3.6, 3.7), preset tidak mengubah parameter lain (4.10, 10.5 sebagian).
- **EXAMPLE/EDGE_CASE**: penolakan tipe file tidak didukung (3.5), penolakan 0 byte (3.6), hanya file pertama diterima (3.4), Watermark_Text kosong menonaktifkan Download (4.5), konfirmasi sebelum menimpa teks manual (4.11), nama file tidak ditampilkan kecuali keterangan (9.6).
- **INTEGRATION/SMOKE** (bukan PBT, diuji Rust/Playwright): seluruh Requirement 7 (Navbar/DashboardView/isolasi jaringan), seluruh Requirement 8 (header CSP), seluruh Requirement 10.1–10.4 (Offline_E2E_Test), Requirement 9 (aksesibilitas/privacy notice — perilaku UI, bukan properti universal).
- **Tidak dapat diuji otomatis**: kejelasan visual (9.1 sebagian — isi teks Privacy_Notice diuji sebagai contoh, bukan "kejelasan"), estetika.

### Refleksi Redundansi

- Properti "redraw dua kali menghasilkan piksel identik" (4.14) dan properti "layout murni deterministik" (computeSingleLayout/computeTileLayout mengembalikan nilai sama untuk input sama) **digabung menjadi satu properti determinisme pada layout murni**, karena piksel kanvas identik bergantung sepenuhnya pada layout yang identik plus Source_Image yang sama; menguji determinisme pada fungsi murni jauh lebih murah dan sama nilainya dengan menguji piksel kanvas penuh (yang butuh lingkungan Canvas nyata, bukan properti cocok untuk `jsdom`).
- Properti "margin Single_Mode ≥ 2% sisi terpendek" dan properti "posisi Single_Mode dalam batas kanvas" **digabung menjadi satu properti** karena margin minimum adalah bentuk khusus dari "dalam batas", bukan pemeriksaan independen.
- Properti "clamp opacity dalam rentang" dan "clamp rotasi dalam rentang" **digabung menjadi satu properti pembatasan rentang generik** yang dipakai untuk kedua nilai (parameter fungsi clamp sama bentuknya: `clamp(value, min, max)`), karena keduanya menguji perilaku matematis identik meski pada domain berbeda.
- Properti "preset mengisi teks tanpa mengubah parameter lain" (4.10) tidak digabung dengan properti lain karena memvalidasi invarian berbeda (isolasi efek samping, bukan tata letak atau rentang nilai).

### Property 1: Pembatasan rentang bersifat dalam-batas dan idempoten

*For any* nilai numerik `v` dan rentang `[min, max]` dengan `min <= max`, `clamp(v, min, max)` menghasilkan nilai di dalam `[min, max]` inklusif, dan menerapkan `clamp` dua kali (`clamp(clamp(v, min, max), min, max)`) menghasilkan nilai yang sama dengan menerapkannya satu kali.

**Validates: Requirements 4.4, 10.7**

### Property 2: Posisi Single_Mode selalu berada dalam batas kanvas dengan margin minimum

*For any* ukuran kanvas valid (lebar dan tinggi > 0) dan *for any* `Anchor_Position` dari kesembilan pilihan dan *for any* `sizeScale` positif, `computeSingleLayout` mengembalikan posisi teks yang berjarak tidak kurang dari `MIN_MARGIN_RATIO` dikali sisi terpendek kanvas dari tepi kanvas pada sisi yang relevan dengan anchor tersebut, dan tidak melebihi batas kanvas pada sisi mana pun.

**Validates: Requirements 4.8**

### Property 3: Grid Tiled_Mode menutupi seluruh kanvas tanpa celah berlebih

*For any* ukuran kanvas valid dan *for any* `sizeScale` positif, `computeTileLayout` menghasilkan sel-sel grid yang: (a) jumlahnya cukup sehingga jarak dari tepi kanvas manapun ke sel terdekat tidak lebih dari satu jarak-antar-sel (pitch), dan (b) jarak antar sel yang berurutan pada sumbu x maupun y adalah konstan (grid beraturan).

**Validates: Requirements 4.7, 10.6**

### Property 4: Ukuran font proporsional terhadap sisi terpendek

*For any* dua ukuran kanvas `A` dan `B` dengan `sizeScale` sama, rasio `computeFontSizePx(A, scale) / min(A.width, A.height)` sama dengan rasio `computeFontSizePx(B, scale) / min(B.width, B.height)` (dalam toleransi pembulatan piksel), dan *for any* kanvas tetap, `computeFontSizePx` naik secara monoton terhadap `sizeScale`.

**Validates: Requirements 4.9**

### Property 5: Determinisme layout murni

*For any* `WatermarkConfig` valid dan ukuran kanvas yang sama, memanggil `computeSingleLayout`/`computeTileLayout` dua kali dengan argumen identik menghasilkan hasil yang identik secara struktural (nilai x, y, fontSizePx, dan jumlah sel sama persis).

**Validates: Requirements 4.14**

### Property 6: Deteksi format dari magic bytes konsisten dengan ekstensi standar

*For any* berkas JPEG, PNG, atau WebP valid yang dibentuk dari header magic bytes standarnya (`FFD8FF`, `89504E47...`, `RIFF....WEBP`) diikuti byte acak, `detectImageFormat` mengembalikan format yang sesuai; dan *for any* deret byte acak sepanjang 0 sampai 64 byte yang TIDAK diawali salah satu dari ketiga magic bytes tersebut, `detectImageFormat` mengembalikan `null`.

**Validates: Requirements 3.8, 10.8**

### Property 7: Round-trip ekspor PNG mempertahankan piksel

*For any* kanvas kecil yang diisi pola piksel acak (lebar dan tinggi dibatasi kecil untuk kecepatan uji, misalnya 2–32 piksel), mengekspor lewat `canvas.toBlob('image/png')` lalu mendekodenya kembali ke `ImageData` menghasilkan nilai piksel RGBA yang identik dengan piksel sumber.

**Validates: Requirements 6.8**

### Property 8: Nama berkas unduhan mengikuti pola tetap dan tidak memuat nama file asli

*For any* nilai `Date` valid dan *for any* format keluaran (`'png'` atau `'jpeg'`) dan *for any* nama file asli (string apa pun, termasuk yang memuat karakter nama berkas watermark), `watermarkFilename` menghasilkan string yang cocok dengan pola `watermarked-\d{8}-\d{6}\.(png|jpg)` dan TIDAK memuat substring nama file asli apa pun yang diberikan sebagai input lain ke fungsi tersebut (karena fungsi tidak menerima nama file asli sebagai parameter sama sekali).

**Validates: Requirements 6.4**

### Property 9: Validasi ukuran dan resolusi berbanding lurus dengan ambang batas

*For any* ukuran berkas `size` dalam byte, `validateWatermarkFileMeta` menyatakan tidak valid jika dan hanya jika `size <= 0` atau `size > MAX_UPLOAD_BYTES`; dan *for any* lebar dan tinggi gambar positif, `validateImageDimensions` menyatakan tidak valid jika dan hanya jika `lebar * tinggi > MAX_MEGAPIXELS`.

**Validates: Requirements 3.6, 3.7**

### Property 10: Document_Preset hanya mengubah teks, tidak pernah parameter lain

*For any* `WatermarkConfig` valid dan *for any* `Document_Preset` dari lima pilihan, menerapkan preset tersebut (fungsi `applyPreset(config, preset): WatermarkConfig`) menghasilkan konfigurasi baru yang: field `text` berubah menjadi `preset.defaultText`, dan SEMUA field lain (`mode`, `anchor`, `opacity`, `rotationDeg`, `sizeScale`, `colorHex`) identik dengan nilai sebelum preset diterapkan.

**Validates: Requirements 4.10, 10.5**

## Error Handling

| Kondisi | Penanganan | Requirement |
|---|---|---|
| File bukan JPEG/PNG/WebP (MIME tidak cocok) | Tolak sebelum baca isi; `role="alert"` menyebut format yang didukung; state sebelumnya dipertahankan | 3.5 |
| MIME cocok tapi magic bytes tidak cocok | Tolak dengan pesan galat yang sama seperti format tidak didukung (tidak membedakan "menyamar" dari "salah format" pada level pesan, demi kesederhanaan UX; keduanya kasus "tidak dapat diverifikasi sebagai format didukung") | 3.8 |
| Ukuran file 0 byte atau > 25 MB | Tolak dengan pesan menyebut batas 25 MB | 3.6 |
| Resolusi > 40 megapiksel | Tolak SEBELUM `drawImage` dipanggil (periksa `naturalWidth`/`naturalHeight` dari `createImageBitmap`/`Image` sebelum menggambar ke kanvas) dengan pesan menyebut batas 40 megapiksel | 3.7 |
| Lebih dari satu file dipilih | Terima file pertama (`pickFirstFile`), tampilkan notice non-blocking, BUKAN `role="alert"` (bukan galat) | 3.4 |
| Browser gagal decode gambar (`Image.onerror` / `createImageBitmap` reject) | `role="alert"`: "gambar tidak dapat dibaca"; tombol Download tetap nonaktif | 2.5 |
| Watermark_Text kosong/hanya spasi | Tidak menggambar watermark; galat pada kontrol teks (bukan `role="alert"` global, cukup `aria-describedby` pada input, karena ini kondisi terus-menerus bukan peristiwa sesaat); Download nonaktif | 4.5 |
| Watermark_Text > 200 karakter | Input dibatasi (`maxLength` atau pemotongan terkendali) + counter sisa karakter | 4.6 |
| Preset dipilih setelah teks diedit manual | Dialog konfirmasi (`window.confirm` atau komponen dialog ringan sesuai pola `BurnConfirmDialog`) sebelum menimpa | 4.11 |
| `canvas.toBlob()` mengembalikan `null` atau melempar | `role="alert"`: sarankan gambar lebih kecil; Download diaktifkan ulang dalam 1 detik lewat `setTimeout` | 6.7 |
| Burn Workspace dipicu saat halaman terbuka | `WatermarkEditor` mendaftarkan listener pada event `burn` yang sama dengan `BurnOverlay` (SSE `/api/burn/events`) ATAU, karena `BurnOverlay` sudah menjadi bagian `FloatingMonitor`/`Navbar`'s `BurnButton` yang TETAP dirender di halaman ini (hanya `FloatingMonitor` telemetri yang dikecualikan, bukan `BurnButton`), `WatermarkEditor` memanggil `releaseAll()` dari callback `onReport` yang diteruskan naik, atau lebih sederhana: `WatermarkEditor` memasang listener `EventSource` miliknya sendiri hanya untuk event `burn` guna memicu `releaseAll()` secara independen dari `BurnOverlay`. Desain memilih opsi kedua agar `WatermarkEditor` tidak bergantung pada prop-drilling dari `Navbar`. | 7.9 |
| Error JavaScript tak terduga (exception React) | Pesan galat lokal pada halaman; TIDAK ada pengiriman ke layanan luar (tidak ada error boundary yang memanggil Sentry dkk, karena memang tidak ada SDK semacam itu di proyek ini) | 1.8 |
| `STATIC_DIR`/`dist/csp-hashes.json` tidak ada saat server start | `CspConfig::from_static_dir` tidak gagal (tidak menghentikan proses); `script-src` tetap `'self'` tanpa hash tambahan; dicatat lewat `tracing::warn!` | — (ketahanan operasional, bukan acceptance criteria langsung) |
| Respons bukan `text/html` melewati `security_headers` | Middleware memeriksa `Content-Type` header RESPONS (bukan request path) sebelum menambah header; tidak ada perubahan pada status atau body | 8.5 |

## Testing Strategy

**Pendekatan Ganda**: unit test untuk contoh spesifik, edge case, dan error (fungsi validasi, deteksi format, galat decode); property test untuk invarian universal pada fungsi murni tata letak dan pembatasan nilai; integration/smoke test untuk header HTTP, Navbar/DashboardView, dan isolasi jaringan penuh ujung-ke-ujung.

### Unit Test (Vitest, pola sama dengan `*.test.ts`/`*.test.tsx` yang ada)

- `watermarkLayout.test.ts`: contoh konkret untuk setiap 9 `Anchor_Position`, kasus `sizeScale` sangat kecil/besar, kanvas persegi vs memanjang ekstrem.
- `detectImageFormat.test.ts`: contoh baku ketiga format, deretan byte kosong, deretan byte terlalu pendek (< panjang magic bytes).
- `validateWatermarkFile.test.ts`: tepat di ambang 25 MB dan 40 MP (batas, batas−1, batas+1), MIME tidak didukung, ukuran 0.
- `readExifOrientation.test.ts`: contoh JPEG dengan masing-masing dari 8 nilai orientasi (fixture kecil dibuat manual), JPEG tanpa EXIF (kembali ke 1), bukan JPEG (kembali ke 1).
- `documentPresets.test.ts`: `applyPreset` untuk kelima preset, kasus guard konfirmasi saat `textManuallyEdited=true`.
- `watermarkFilename.test.ts`: format tanggal pada zona waktu tetap (fungsi menerima `Date` sebagai parameter, bukan `new Date()` internal, agar test deterministik).
- `WatermarkEditor.test.tsx` (`@vitest-environment jsdom`, meniru pola `MetadataScrubber.test.tsx`): pemilihan file valid, penolakan tipe tidak didukung, penolakan >25MB, lebih dari satu file → notice, Watermark_Text kosong → Download disabled, batas opacity/rotasi pada slider, preset mengisi teks, `revokeObjectURL` dipanggil saat Reset dan `unmount` (spy global `URL.revokeObjectURL`), DAN sebuah test yang men-spy `global.fetch`/`XMLHttpRequest`/`EventSource` constructor untuk memastikan tidak terpanggil sepanjang alur edit→download (Req 10.5), kecuali listener `EventSource` burn yang didaftarkan sekali saat mount (dicatat sebagai pengecualian terdokumentasi dalam test itu sendiri, bukan pelanggaran Req 1.3 yang berbicara soal "tindakan pengeditan dan pengunduhan").
- `Navbar.test.tsx` (perluasan test yang ada, pola identik test PDF to Markdown yang sudah ada): tautan desktop, `aria-current`, menu mobile, untuk `/watermark`.
- `DashboardView.test.tsx`: tepat satu kartu/tautan `/watermark` dengan teks "Watermark Dokumen".

### Property Test (Vitest + `fast-check`, minimum 100 iterasi, tag merujuk properti desain)

Setiap tes memakai komentar tag dengan format **Feature: id-document-watermark, Property N: <judul>** tepat di atas `fc.assert`, mengikuti pola `PdfToMarkdown.warnings.test.tsx`/`parsePdfOptions.test.ts` yang sudah memakai `fast-check` versi `4.10.2` (sudah ada di `devDependencies`, tidak perlu menambah dependensi).

```ts
// Feature: id-document-watermark, Property 1: Pembatasan rentang bersifat dalam-batas dan idempoten
fc.assert(
  fc.property(fc.float(), fc.tuple(fc.float(), fc.float()).filter(([a,b]) => a <= b), ([v, [min, max]]) => {
    const once = clamp(v, min, max);
    expect(once).toBeGreaterThanOrEqual(min);
    expect(once).toBeLessThanOrEqual(max);
    expect(clamp(once, min, max)).toBe(once);
  }),
  { numRuns: 100 },
);
```

Properti 2–10 diimplementasikan sama: generator `fc.record` untuk `CanvasSize`/`WatermarkConfig` dengan batas realistis (lebar/tinggi 1..20000, `sizeScale` 0.01..10), masing-masing satu `fc.assert` per properti desain, `numRuns: 100` minimum. Properti 7 (round-trip PNG) memakai kanvas kecil (2–32px) dan lingkungan `jsdom` dengan `canvas` **tidak** didukung penuh untuk decode piksel nyata; karena itu Properti 7 dijalankan sebagai test Playwright (browser nyata) bukan Vitest/jsdom — dicatat eksplisit pada bagian berikut.

**Catatan lingkungan untuk Property 7:** `jsdom` tidak mengimplementasikan `HTMLCanvasElement` dengan rendering piksel nyata tanpa polyfill pihak ketiga (`node-canvas`, yang tidak ada di `package.json` dan tidak akan ditambahkan hanya untuk satu properti). Property 7 karena itu ditulis sebagai bagian dari `watermark-offline.spec.ts` (Playwright, lingkungan Chromium nyata) memakai `fc`-style manual loop (menghasilkan N kombinasi piksel acak dengan RNG seed tetap dari Node sebelum navigasi, bukan `fc.assert` penuh di dalam halaman) demi tetap "properti" tanpa butuh `fast-check` berjalan di konteks halaman browser Playwright. Ini didokumentasikan sebagai penyesuaian teknis Req 6.8, bukan penyimpangan dari tuntutan properti itu sendiri — intinya tetap "untuk banyak piksel acak, round-trip identik", hanya mekanisme generate-nya dipindah ke sisi Node yang mengontrol Playwright.

### Integration / Smoke Test (Rust, `cargo test --workspace`)

- `crates/server/tests/security_headers.rs`: untuk setiap rute HTML statis yang ada (`/`, `/pandoc`, `/monitor`, `/scrubber`, `/redactor`, `/pdf-to-markdown`, `/login`, `/setup`, `/watermark`), assert respons memuat `Content-Security-Policy` dengan seluruh direktif Req 8.1 dan TIDAK memuat `unsafe-eval`; untuk aset non-HTML (`/favicon.svg`, satu berkas di bawah `/_astro/`), assert status dan `Content-Type` TIDAK berubah dibanding sebelum perubahan (snapshot nilai yang sudah ada sebagai baseline) dan `Content-Security-Policy` TIDAK ditambahkan pada aset tersebut (karena direktif ini hanya relevan untuk dokumen HTML; menambahkannya pada JS/CSS tidak salah secara spek HTTP tapi di luar cakupan Req 8.1 yang eksplisit menyebut "respons halaman HTML").
- Smoke test terpisah (bukan PBT) untuk memverifikasi header `X-Content-Type-Options: nosniff` dan `Referrer-Policy: no-referrer` hadir bersama CSP pada respons HTML (Req 8.6).
- Test hasil build frontend (dijalankan sebagai bagian `npm test`/`vitest`, BUKAN `cargo test`, karena memeriksa `dist/*.html` hasil build Node): `cspHashes.test.ts` memverifikasi setiap `<script>` inline pada `dist/watermark.html` (dan representatif halaman lain) memiliki hash yang tercantum dalam `dist/csp-hashes.json`, memenuhi Req 8.9. Test ini butuh `npm run build` dijalankan lebih dulu di CI (sudah menjadi langkah terakhir job `frontend` yang ada; urutan dipindah atau ditambah langkah test setelah build — lihat bagian CI).

### Pengujian End-to-End Offline (Playwright, baru)

`frontend/tests/e2e/watermark-offline.spec.ts`:
1. Mulai server backend (`cargo run -p disposable-server` dengan `STATIC_DIR` menunjuk ke `frontend/dist` hasil build) dan jalankan Playwright terhadap `http://localhost:8080` (atau port fallback), ATAU jalankan Playwright terhadap `astro preview` (static-only, cukup untuk halaman ini karena tidak ada panggilan API sama sekali dalam alur yang diuji selain auth check awal) — desain memilih **backend Rust asli** karena Req 10.2/10.4 juga perlu memverifikasi perilaku auth redirect (Req 7.2) yang membutuhkan server nyata, bukan hanya file statis.
2. Login terprogram: `POST /api/auth/setup` atau `/api/auth/login` lewat `request.post()` Playwright untuk mendapatkan cookie sesi sebelum `page.goto('/watermark')`, menghindari pengisian form UI berulang di setiap test.
3. `page.goto('/watermark')`, tunggu `WatermarkEditor` siap (elemen area unggah terlihat).
4. Daftarkan listener `page.on('request', ...)` yang menambah penghitung, LALU aktifkan mode offline lewat CDP: `const client = await context.newCDPSession(page); await client.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });`.
5. Reset penghitung request ke 0 tepat setelah mode offline aktif (memenuhi Req 10.2 "jumlah request sejak mode offline diaktifkan").
6. Set file input dengan fixture JPEG yang memuat tag EXIF dan GPS (fixture baru `frontend/tests/e2e/fixtures/exif-gps-sample.jpg`, dibuat sekali dan disimpan di repo, ukuran kecil <100KB).
7. Ubah beberapa kontrol `Watermark_Config` (opacity, teks, mode).
8. Klik Download, tangkap unduhan lewat `page.waitForEvent('download')`, simpan ke path sementara.
9. Klik Reset.
10. Assert: penghitung request == 0; berkas unduhan ada dan ukurannya > 0; EXIF/GPS pada berkas unduhan dibaca ulang di sisi Node (library ringan atau parser manual yang sama dengan `readExifOrientation.ts`, diperluas untuk membaca tag GPS) dan harus kosong; `localStorage`/`sessionStorage`/`IndexedDB`/cookie lewat `page.evaluate` tidak memuat data gambar atau nama file; jumlah `Object_URL` aktif == 0 (diverifikasi lewat spy `URL.createObjectURL`/`revokeObjectURL` yang diinjeksi lewat `page.addInitScript` SEBELUM navigasi, mencatat ke `window.__objectUrlCount`).

**Playwright pada CI**: `.github/workflows/ci.yml` job `frontend` mendapat langkah baru setelah `npm run build`:
```yaml
      - name: Install Playwright browsers
        run: npx playwright install --with-deps chromium
      - name: Build backend for E2E
        working-directory: .
        run: cargo build --release -p disposable-server
      - name: Run offline E2E
        run: npx playwright test
```
`playwright.config.ts` menjalankan `webServer` yang memulai binary backend yang sudah dibuild dengan `STATIC_DIR=../frontend/dist`, menunggu `http://localhost:8080/api/auth/status` merespons sebelum test dimulai (pola `url`+`reuseExistingServer` bawaan Playwright). Karena job `frontend` saat ini TIDAK memiliki toolchain Rust, langkah `cargo build` menambah waktu CI; alternatif yang dicatat sebagai keputusan terbuka: memindahkan E2E ke job baru `e2e` yang bergantung pada `backend` dan `frontend` (dengan `needs: [backend, frontend]`) dan mengunduh artifact binary + dist dari kedua job, demi menghindari instalasi toolchain Rust ganda. Desain ini merekomendasikan job terpisah `e2e` untuk kejelasan dan agar gagalnya E2E tidak memblokir sinyal cepat `tsc`/`vitest`/`build`, tetapi menyerahkan pilihan akhir sebagai bagian implementasi tugas (task), bukan keputusan arsitektur yang mengubah properti korektnes.

## Keputusan Terbuka (Belum Dijawab Pengguna)

Sesuai instruksi, ketiga hal berikut TETAP memakai nilai default yang sudah tertulis di `requirements.md`, dan desain ini mencatatnya sebagai keputusan yang masih bisa diubah pengguna sebelum atau selama implementasi:

1. **Autentikasi `/watermark`**: default MEMERLUKAN `Authenticated_Session` sama seperti mini app lain (Req 7.2). Alternatif yang tidak dipilih: halaman publik tanpa login (akan mengubah Req 7.2 dan menghapus kebutuhan langkah login terprogram pada E2E test).
2. **Cakupan CSP**: default SATU kebijakan CSP yang identik untuk SEMUA halaman HTML (Req 8.1, 8.4), diimplementasikan lewat satu middleware global, bukan kebijakan khusus per halaman. Telah diverifikasi kompatibel dengan `/scrubber`, `/pdf-to-markdown`, dan halaman Pandoc (tidak ada `<iframe>`/`srcDoc`/skrip eksternal/CDN font yang akan diblokir). Risiko tersisa: jika di masa depan ada halaman yang memuat skrip inline dengan isi BERBEDA dari tiga skrip baku saat ini, hash pada `csp-hashes.json` harus diperluas (lihat catatan pada `compute-csp-hashes.mjs`).
3. **Penempatan Navbar**: default TAUTAN LANGSUNG sebagai entri ke-7 pada `NAV_LINKS` (lihat bagian Components). Alternatif "Lainnya" (dropdown pengelompokan) tetap tersedia sebagai pilihan desain lanjutan jika verifikasi visual menunjukkan 7 tautan langsung terlalu padat pada breakpoint `lg`–`xl`, tanpa mengubah properti korektnes atau kontrak test yang sudah ada untuk 6 tautan sebelumnya.

Pengguna dapat meminta perubahan pada ketiga poin ini kapan saja sebelum fase Tasks dimulai; tidak ada bagian lain dari desain ini yang bergantung secara struktural pada salah satu pilihan di atas selain detail implementasi yang disebutkan.
