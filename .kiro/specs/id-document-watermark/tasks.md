# Implementation Plan: Watermark Dokumen (id-document-watermark)

## Overview

Rencana ini mengimplementasikan mini app "Watermark Dokumen" di `/watermark`. Seluruh pemrosesan gambar berjalan di browser (Canvas). Server Rust hanya menyajikan halaman statis dan menambahkan header keamanan (CSP, `X-Content-Type-Options`, `Referrer-Policy`) pada respons HTML. Bahasa implementasi mengikuti design: TypeScript/React (Astro 5, Tailwind v4) untuk frontend, Rust (`disposable-server`) untuk middleware header, dan Playwright untuk pengujian end-to-end offline.

Urutan kerja: modul murni (`watermarkLayout.ts`, nama berkas, preset) -> deteksi/validasi file dan EXIF -> hook Canvas -> komponen `WatermarkEditor` -> halaman, AppRouter, Navbar, DashboardView, penonaktifan SSE -> checkpoint frontend -> skrip hash CSP dan middleware Rust `security_headers` -> verifikasi halaman lama di bawah CSP -> Playwright offline E2E dan job CI -> dokumentasi. Setiap langkah terhubung ke langkah sebelumnya, tanpa kode yatim.

Konvensi pengujian:
- Tes frontend memakai `vitest` (`npm test` = `vitest --run`), berdampingan dengan kode (`*.test.ts`, `*.test.tsx`), mengikuti pola `parsePdfOptions.test.ts` dan `MetadataScrubber.test.tsx`. Komponen React memakai `@vitest-environment jsdom`.
- Tes properti memakai `fast-check` (sudah ada di `devDependencies`), `numRuns: 100` atau lebih, dengan komentar tag tepat di atas `fc.assert`: `// Feature: id-document-watermark, Property N: <judul>`. Satu sub-task per properti, satu berkas per properti `frontend/src/lib/watermark/prop_NN.test.ts` agar sub-task tidak menulis ke berkas yang sama.
- Property 7 (round trip PNG) membutuhkan Canvas nyata sehingga dijalankan di Playwright (Chromium), bukan jsdom (lihat task 10.3).
- Tes Rust berada di dalam crate `disposable-server` (`#[cfg(test)]`) memakai `crates/server/src/test_support/http.rs` bila ada. Jika crate hanya berupa binary dan `crates/server/tests/` tidak dapat mengimpor modul, tempatkan tes sebagai modul `#[cfg(test)]` di `security_headers.rs` (penyimpangan dari lokasi `tests/security_headers.rs` pada design, murni teknis).
- Tes yang diwajibkan Requirement 8 dan 10 tidak diberi tanda `*`. Tes tambahan lain bersifat opsional (`*`).
- Frontend: seluruh perintah `npm`/`npx` dijalankan dari `frontend/`.

Catatan penyimpangan yang harus dipecahkan saat implementasi (bukan perubahan requirements):
- Design bagian Error Handling menyebut `WatermarkEditor` membuka `EventSource` sendiri untuk event `burn`, tetapi Requirement 7.8 dan Asumsi 6 melarang Watermark_Page membuka Burn_Events_Stream. Task 5.3 menyelesaikannya tanpa membuka SSE: `BurnButton` memancarkan `CustomEvent` lokal di `window` saat pengguna mengonfirmasi `POST /api/burn`, dan `WatermarkEditor` mendengarkan event itu untuk `releaseAll()`.
- `default-src 'self'` juga berlaku untuk `style-src` dan `font-src`. Task 8.3 mengaudit hasil build terhadap `<style>` inline, atribut `style=` pada HTML statis, dan font/gambar `data:`; temuan dilaporkan kepada pengguna sebelum direktif CSP Requirement 8.1 diubah.

## Tasks

- [x] 1. Modul tata letak murni dan utilitas
  - [x] 1.1 Implementasikan `frontend/src/lib/watermarkLayout.ts`
    - Tipe `Anchor`, `WatermarkConfig`, `CanvasSize`, `SinglePlacement`, `TileCell`; konstanta `OPACITY_MIN=0.05`, `OPACITY_MAX=0.80`, `ROTATION_MIN_DEG=-90`, `ROTATION_MAX_DEG=90`, `MIN_MARGIN_RATIO=0.02`, `BASE_FONT_RATIO=0.045`; nilai bawaan `DEFAULT_CONFIG` (tiled, opacity 0,30, rotasi -30, anchor `center`, `sizeScale` 1,0)
    - `clamp(v, min, max)` generik, `clampOpacity`, `clampRotation`, `computeFontSizePx`, `computeSingleLayout` (9 anchor, margin ≥ 2% sisi terpendek, teks tetap di dalam kanvas), `computeTileLayout` (grid beraturan yang menutupi kanvas, termasuk sel setengah di luar tepi)
    - Tanpa DOM, tanpa `Date.now()`, tanpa impor Canvas; semua fungsi murni dan deterministik
    - _Requirements: 4.3, 4.4, 4.7, 4.8, 4.9, 4.14_

  - [x] 1.2 Tulis property test pembatasan rentang
    - **Property 1: Pembatasan rentang bersifat dalam-batas dan idempoten**
    - Berkas: `frontend/src/lib/watermark/prop_01.test.ts`, tag `// Feature: id-document-watermark, Property 1: ...`, minimal 100 kasus, nilai input termasuk `NaN` dikecualikan lewat `fc.float({ noNaN: true })`
    - **Validates: Requirements 4.4, 10.7**

  - [x] 1.3 Tulis property test posisi Single_Mode
    - **Property 2: Posisi Single_Mode selalu berada dalam batas kanvas dengan margin minimum**
    - Berkas: `frontend/src/lib/watermark/prop_02.test.ts`; generator kanvas 1..20000 piksel, 9 anchor, `sizeScale` 0,01..10, minimal 100 kasus
    - **Validates: Requirements 4.8, 10.6**

  - [x] 1.4 Tulis property test grid Tiled_Mode
    - **Property 3: Grid Tiled_Mode menutupi seluruh kanvas tanpa celah berlebih**
    - Berkas: `frontend/src/lib/watermark/prop_03.test.ts`; periksa jarak tepi ke sel terdekat ≤ satu pitch dan pitch konstan pada sumbu x dan y
    - **Validates: Requirements 4.7, 10.6**

  - [x] 1.5 Tulis property test ukuran font proporsional
    - **Property 4: Ukuran font proporsional terhadap sisi terpendek**
    - Berkas: `frontend/src/lib/watermark/prop_04.test.ts`; rasio sama lintas ukuran kanvas (toleransi pembulatan) dan monoton naik terhadap `sizeScale`
    - **Validates: Requirements 4.9**

  - [x] 1.6 Tulis property test determinisme layout
    - **Property 5: Determinisme layout murni**
    - Berkas: `frontend/src/lib/watermark/prop_05.test.ts`; dua panggilan `computeSingleLayout`/`computeTileLayout` dengan argumen sama menghasilkan hasil identik (`toEqual`)
    - **Validates: Requirements 4.14**

  - [x] 1.7 Implementasikan `watermarkFilename.ts` dan `documentPresets.ts`
    - `frontend/src/lib/watermarkFilename.ts`: `watermarkFilename(now: Date, format: 'png' | 'jpeg')` menghasilkan `watermarked-<yyyymmdd-HHMMSS>.<png|jpg>`; waktu diinjeksi lewat parameter, tidak menerima nama file asli
    - `frontend/src/lib/documentPresets.ts`: `DOCUMENT_PRESETS` (KTP, SIM, Kartu Keluarga, Paspor, NPWP, dengan `defaultText` bahasa Indonesia), `applyPreset(config, preset)` yang hanya mengganti `text`, dan `composeText(purpose, date)` yang menyusun `"<tujuan> – <tanggal>"`
    - _Requirements: 4.10, 4.12, 6.4_

  - [x] 1.8 Tulis property test nama berkas unduhan
    - **Property 8: Nama berkas unduhan mengikuti pola tetap dan tidak memuat nama file asli**
    - Berkas: `frontend/src/lib/watermark/prop_08.test.ts`; hasil cocok `^watermarked-\d{8}-\d{6}\.(png|jpg)$` untuk setiap `Date` valid dan format
    - **Validates: Requirements 6.4**

  - [x] 1.9 Tulis property test Document_Preset
    - **Property 10: Document_Preset hanya mengubah teks, tidak pernah parameter lain**
    - Berkas: `frontend/src/lib/watermark/prop_10.test.ts`; semua field selain `text` identik setelah `applyPreset`
    - **Validates: Requirements 4.10, 10.5**

  - [x] 1.10 Tulis unit test modul murni
    - `watermarkLayout.test.ts`: contoh konkret 9 anchor, `sizeScale` sangat kecil/besar, kanvas persegi dan sangat memanjang, nilai bawaan Requirement 4.3
    - `watermarkFilename.test.ts` dan `documentPresets.test.ts`: format tanggal pada `Date` tetap, kelima preset, `composeText`
    - _Requirements: 4.3, 4.4, 4.8, 4.10, 4.12, 6.4_

- [x] 2. Deteksi, validasi file, dan orientasi EXIF
  - [x] 2.1 Implementasikan `frontend/src/lib/detectImageFormat.ts`
    - `detectImageFormat(bytes: Uint8Array): 'jpeg' | 'png' | 'webp' | null` dari magic bytes (`FFD8FF`, `89504E470D0A1A0A`, `RIFF....WEBP`); hanya membaca 16 byte pertama, aman untuk input kosong atau pendek
    - _Requirements: 3.8_

  - [x] 2.2 Tulis property test deteksi format
    - **Property 6: Deteksi format dari magic bytes konsisten dengan ekstensi standar**
    - Berkas: `frontend/src/lib/watermark/prop_06.test.ts`; header valid + byte acak dikenali, deret acak 0..64 byte tanpa magic bytes menghasilkan `null`, minimal 100 kasus
    - **Validates: Requirements 3.8, 10.8**

  - [x] 2.3 Implementasikan `frontend/src/lib/validateWatermarkFile.ts`
    - `MAX_UPLOAD_BYTES = 26_214_400`, `MAX_MEGAPIXELS = 40_000_000`
    - `validateWatermarkFileMeta({type, size})` (MIME `image/jpeg|png|webp`, ukuran 1..25 MB), `validateImageDimensions(w, h)`, dan `validateMagicBytes(declaredMime, bytes)` yang membandingkan MIME dengan `detectImageFormat`; pesan galat Bahasa Indonesia yang menyebut format didukung, batas 25 MB, dan batas 40 megapiksel; mengikuti pola `validatePdfFile.ts`
    - _Requirements: 3.3, 3.5, 3.6, 3.7, 3.8_

  - [x] 2.4 Tulis property test validasi ukuran dan resolusi
    - **Property 9: Validasi ukuran dan resolusi berbanding lurus dengan ambang batas**
    - Berkas: `frontend/src/lib/watermark/prop_09.test.ts`
    - **Validates: Requirements 3.6, 3.7**

  - [x] 2.5 Implementasikan `frontend/src/lib/readExifOrientation.ts`
    - `readExifOrientation(bytes: Uint8Array): number` membaca segmen APP1 `Exif\0\0`, tag `0x0112`, TIFF little/big-endian; mengembalikan 1 bila tidak ada EXIF, bukan JPEG, atau data terpotong/korup (tanpa melempar); tanpa dependensi npm baru
    - Tambah helper `orientationTransform(orientation, w, h)` murni yang mengembalikan matriks dan dimensi kanvas untuk 8 nilai orientasi
    - _Requirements: 2.1_

  - [x] 2.6 Tulis unit test deteksi, validasi, dan EXIF
    - `detectImageFormat.test.ts`: contoh ketiga format, input kosong, input lebih pendek dari magic bytes
    - `validateWatermarkFile.test.ts`: batas, batas-1, batas+1 untuk 25 MB dan 40 MP; MIME tidak didukung; ukuran 0; MIME cocok tetapi magic bytes tidak cocok
    - `readExifOrientation.test.ts`: fixture JPEG kecil buatan manual untuk masing-masing 8 orientasi, JPEG tanpa EXIF, non-JPEG, segmen terpotong; `orientationTransform` untuk 8 nilai
    - _Requirements: 2.1, 3.5, 3.6, 3.7, 3.8_

- [x] 3. Hook Canvas
  - [x] 3.1 Implementasikan `frontend/src/hooks/useWatermarkCanvas.ts`
    - `canvasRef`, `loadImage(file)` (baca bytes, `createImageBitmap` atau `Image` via Object_URL yang langsung di-revoke, periksa megapiksel SEBELUM `drawImage`, terapkan `orientationTransform`, lempar `Error` bila gagal decode), `paintWatermark(draw)`, `exportBlob(mime, quality)` (JPEG: isi latar putih di bawah piksel transparan, kualitas 0,92; mengembalikan `null` bila `toBlob` gagal), `clearCanvas()` (lebar dan tinggi 0)
    - Fungsi `drawWatermarkText(ctx, cfg, canvasSize)` di berkas pendamping `frontend/src/lib/drawWatermark.ts` yang memanggil `computeSingleLayout`/`computeTileLayout`, memakai `clampOpacity`/`clampRotation`, dan menggambar stroke kontras tipis lalu fill (Requirement 4.13)
    - Tidak mengimpor `fetch`, `XMLHttpRequest`, `EventSource`, atau `WebSocket`
    - _Requirements: 1.1, 2.1, 2.2, 2.4, 3.7, 4.13, 6.1, 6.3_

  - [x] 3.2 Tulis unit test hook dan `drawWatermark`
    - Mock Canvas 2D (spy pada `ctx`) memverifikasi: urutan stroke lalu fill, `globalAlpha` sama dengan opacity setelah clamp, rotasi dalam radian, jumlah pemanggilan teks sesuai jumlah sel grid; `exportBlob` mengembalikan `null` saat `toBlob` memanggil callback `null`; gambar > 40 MP ditolak sebelum `drawImage`
    - _Requirements: 3.7, 4.13, 6.7_

- [x] 4. Komponen `WatermarkEditor`
  - [x] 4.1 Bangun `frontend/src/components/WatermarkEditor.tsx`: unggah, kontrol, pratinjau
    - Area drag-and-drop dan tombol "Pilih gambar" (fokus keyboard, Enter/Spasi memicu dialog), `pickFirstFile` dengan notice non-blocking bila lebih dari satu file, validasi berlapis (meta, magic bytes, dimensi), `Privacy_Notice` di dalam satu blok dari area unggah, ukuran file lewat `formatFileSize` dan dimensi piksel, keterangan file terpilih (satu-satunya tempat nama file tampil)
    - Kontrol berlabel: teks (maks 200 karakter dengan sisa karakter), font, skala, warna (`input type=color`), 9 anchor, rotasi dan opacity (rentang clamp), mode tiled/single, Document_Preset dengan dialog konfirmasi bila teks sudah diedit manual, kolom tujuan dan tanggal; saran tidak menutupi NIK/nama/foto di dekat kontrol opacity dan posisi
    - Pratinjau `canvas` dengan `aria-label`, redraw sinkron saat config berubah, galat lewat `role="alert"`, teks kosong menonaktifkan Download dan menampilkan galat pada kontrol teks
    - Gaya memakai token Tailwind v4 dan `PRIMARY_BUTTON` dari `lib/ui.ts`, tanpa warna heksadesimal literal selain warna pilihan pengguna; tanpa `fetch`/`XMLHttpRequest`/`EventSource`/`WebSocket`, tanpa `localStorage`/`sessionStorage`/`IndexedDB`
    - _Requirements: 1.6, 1.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.9, 4.1, 4.2, 4.5, 4.6, 4.10, 4.11, 4.12, 7.10, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6_

  - [x] 4.2 Tambah ekspor, unduhan, Reset, dan `releaseAll()` di `WatermarkEditor.tsx`
    - Pilihan format PNG/JPEG (bawaan mengikuti masukan: PNG/WebP -> PNG, JPEG -> JPEG), tombol Download nonaktif tanpa gambar, dengan teks tidak valid, atau saat ekspor berjalan (indikator proses), unduhan via `<a download>` bernama `watermarkFilename(new Date(), fmt)` tanpa tab baru
    - Galat `toBlob` `null`/gagal: `role="alert"` menyarankan gambar lebih kecil, tombol aktif lagi dalam 1 detik
    - `releaseAll()` tunggal: me-revoke seluruh Object_URL di `useRef<Set<string>>`, melepas referensi `File`/`Blob`, `clearCanvas()`, mengembalikan config ke bawaan, mengosongkan teks dan keterangan file; dipanggil dari Reset, dari ganti file (sebelum gambar baru), dari `useEffect` cleanup (unmount), dan revoke Object_URL unduhan dalam 1 detik
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.9_

  - [x] 4.3 Tulis unit test `WatermarkEditor`
    - Berkas `frontend/src/components/WatermarkEditor.test.tsx` (`@vitest-environment jsdom`, pola `MetadataScrubber.test.tsx`), satu tes per butir Requirement 10.5: file valid diterima, tipe tidak didukung ditolak, > 25 MB ditolak, > 40 MP ditolak, hanya file pertama diterima dengan notice, teks kosong menonaktifkan Download, batas opacity dan rotasi, preset mengisi teks tanpa mengubah parameter lain (+ konfirmasi saat teks manual), `revokeObjectURL` dipanggil pada Reset dan unmount dan jumlah `createObjectURL` = `revokeObjectURL`, spy pada `fetch`, `XMLHttpRequest`, `EventSource`, `WebSocket` tidak terpanggil selama alur pilih -> ubah -> unduh -> Reset
    - Tes statis: baca sumber `WatermarkEditor.tsx`, `useWatermarkCanvas.ts`, `drawWatermark.ts`, dan `lib/watermark*.ts` lalu pastikan tidak memuat `fetch(`, `XMLHttpRequest`, `EventSource`, `WebSocket`, `localStorage`, `sessionStorage`, `indexedDB`
    - Tes galat ekspor: `toBlob` -> `null` menampilkan `role="alert"` dan mengaktifkan ulang Download (fake timers, 1 detik)
    - _Requirements: 1.2, 1.3, 1.6, 4.4, 5.1, 5.4, 6.7, 9.5, 10.5_

- [x] 5. Halaman, routing, dan wiring navigasi
  - [x] 5.1 Tambah halaman `/watermark` dan page `'watermark'` di `AppRouter`
    - Buat `frontend/src/pages/watermark.astro` mengikuti `scrubber.astro` (PageShell, `client:only="react"`)
    - Di `frontend/src/components/AppRouter.tsx`: tambah page `'watermark'` ke `PAGE_PATH`, render `WatermarkEditor`, ubah kondisi menjadi `page !== 'monitor' && page !== 'watermark' && <FloatingMonitor />`; tanpa sesi terautentikasi, arahkan ke login dalam 1 detik tanpa merender editor (pola halaman lain)
    - _Requirements: 7.1, 7.2, 7.7_

  - [x] 5.2 Tambah tautan Navbar dan kartu DashboardView
    - `Navbar.tsx`: tambah `{ href: '/watermark', label: 'Watermark Dokumen', short: 'Watermark' }` sebagai entri ke-7 `NAV_LINKS` (tautan langsung, keputusan terbuka #3), `aria-current="page"` hanya pada tautan aktif, desktop dan menu mobile; periksa `aria-label` memuat "Watermark Dokumen" bila `short` dipakai
    - `DashboardView.tsx`: satu kartu dengan `href="/watermark"` dan teks "Watermark Dokumen" mengikuti struktur kartu Scrubber/PDF to Markdown
    - _Requirements: 7.3, 7.4, 7.5, 7.6_

  - [x] 5.3 Nonaktifkan SSE burn di `/watermark` dan sambungkan pembersihan saat Burn
    - Baca `BurnButton` (dan `BurnOverlay`) lalu hindari membuka `GET /api/burn/events` saat `page === 'watermark'` (prop atau cek path), tombol Burn tetap memicu `POST /api/burn` hanya setelah konfirmasi
    - Sebelum `POST /api/burn`, `BurnButton` memancarkan `window.dispatchEvent(new CustomEvent('workspace:burn-start'))`; `WatermarkEditor` mendengarkan event itu dan memanggil `releaseAll()` (pasang dan lepas di `useEffect`); layar audit tampil setelahnya. Jika tanpa SSE layar audit tidak dapat memperoleh laporan, ambil laporan dari respons `POST /api/burn` (laporkan ke pengguna bila perilaku BurnOverlay harus berubah)
    - _Requirements: 7.8, 7.9_

  - [x] 5.4 Tulis tes Navbar, DashboardView, AppRouter, dan SSE
    - Perluas `Navbar.test.tsx` (tautan desktop, `aria-current="page"` hanya pada `/watermark`, tautan menu "Menu" mobile, 6 tautan lama tidak berubah) dan `DashboardView.test.tsx` (tepat satu `href="/watermark"` dengan teks "Watermark Dokumen")
    - Tes `AppRouter`: `FloatingMonitor` tidak dirender pada page `'watermark'` dan `EventSource` tidak dibuat; tes burn: event `workspace:burn-start` memicu `releaseAll()` (Object_URL ter-revoke dan canvas 0x0)
    - _Requirements: 7.3, 7.4, 7.6, 7.7, 7.8, 7.9, 10.9_

- [x] 6. Checkpoint - frontend
  - Dari `frontend/`: jalankan `npx tsc --noEmit`, `npm test`, dan `npm run build`; pastikan `dist/watermark.html` terbentuk dan seluruhnya hijau
  - Ensure all tests pass, ask the user if questions arise.

- [x] 7. Skrip hash CSP pada build frontend
  - [x] 7.1 Buat `frontend/scripts/compute-csp-hashes.mjs` dan ubah script build
    - Node inti saja (`node:fs`, `node:crypto`): baca SEMUA `dist/*.html`, ekstrak isi setiap `<script>` tanpa atribut `src`, hitung `sha256-<base64>`, hilangkan duplikat, tulis array terurut ke `dist/csp-hashes.json`; keluar non-nol bila `dist/` tidak ada
    - `frontend/package.json`: `"build": "astro build && node scripts/compute-csp-hashes.mjs"`
    - _Requirements: 8.3_

  - [x] 7.2 Tulis tes hasil build `cspHashes.test.ts`
    - Jalankan fungsi ekstraksi/hash yang diekspor dari skrip (ekspor `computeHashes(distDir)` dan jalankan `main()` hanya bila dipanggil langsung) terhadap HTML fixture: hash cocok `crypto` referensi, skrip dengan `src` diabaikan, duplikat dihapus
    - Jika `dist/` ada: setiap `<script>` inline pada `dist/watermark.html` dan semua `dist/*.html` memiliki hash yang tercantum di `dist/csp-hashes.json`; jika `dist/` tidak ada, tes ini di-skip dengan pesan jelas
    - _Requirements: 8.3, 8.9_

- [x] 8. Middleware Rust `security_headers`
  - [x] 8.1 Implementasikan `crates/server/src/security_headers.rs` dan pasang di `main.rs`
    - `CspConfig::from_static_dir(&Path)` membaca `<static_dir>/csp-hashes.json` dan merangkai `default-src 'self'; script-src 'self' <hash...>; connect-src 'self'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`; tidak ada `unsafe-eval`, tidak ada `unsafe-inline`, tidak ada `report-uri`/`report-to`; berkas hilang atau JSON rusak tidak menghentikan server (`tracing::warn!` tanpa isi), `script-src 'self'` saja; hash yang tidak berbentuk `sha256-<base64>` dibuang
    - `security_headers` (`axum::middleware::from_fn_with_state`/`map_response`): tambahkan `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` HANYA bila `Content-Type` respons `text/html`; status, body, dan header lain tidak berubah; respons JSON API, SSE, `_astro/*`, `*.css`, `favicon.svg`, dan `text/plain` fallback dilewatkan
    - `main.rs`: daftarkan `mod security_headers;`, pasang layer pada kedua cabang `Router` terluar (ada dan tidak adanya `static_dir`); jangan menyentuh `spa_rewrite`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7_

  - [x] 8.2 Tulis tes Rust `security_headers` (jalur sukses dan gagal)
    - Sukses: untuk setiap rute HTML `/`, `/pandoc`, `/monitor`, `/scrubber`, `/redactor`, `/pdf-to-markdown`, `/login`, `/setup`, `/watermark` (dengan `STATIC_DIR` sementara berisi `*.html` dan `csp-hashes.json` buatan tes) respons memuat setiap direktif Requirement 8.1, memuat hash dari JSON, tidak memuat `unsafe-eval` maupun `unsafe-inline`, plus `X-Content-Type-Options: nosniff` dan `Referrer-Policy: no-referrer`; CSP identik di semua halaman
    - Gagal/tepi: aset non-HTML (`favicon.svg`, `_astro/app.js`, `*.css`) mempertahankan status dan `Content-Type` yang sama dengan tanpa middleware dan tidak memperoleh CSP; respons JSON `/api/auth/status` tanpa CSP; `csp-hashes.json` hilang -> server tetap menyajikan halaman dengan `script-src 'self'`; JSON rusak atau entri tidak valid -> entri dibuang tanpa panic; path tidak ada tetap 404 dan tidak merusak header; `text/html; charset=utf-8` terdeteksi
    - Pastikan `cargo test --workspace` menjalankan tes ini
    - _Requirements: 8.1, 8.2, 8.4, 8.5, 8.6, 8.8_

  - [x] 8.3 Verifikasi halaman lama tetap berfungsi di bawah CSP
    - Tes vitest `frontend/src/lib/cspCompat.test.ts` (di-skip bila `dist/` tidak ada) memindai SEMUA `dist/*.html`: tidak ada `<script src>` ke origin lain, tidak ada atribut event handler inline (`onclick=` dll) maupun `javascript:` URL, tidak ada `<link>`/`<img>`/`@import` ke origin lain, tidak ada `<iframe>`/`<object>`/`<embed>`; setiap skrip inline memiliki hash di `csp-hashes.json`
    - Pindai `frontend/src/components/**/*.tsx` dan `dist/` untuk `<style>` inline, atribut `style=` pada HTML statis, `dangerouslySetInnerHTML`, `eval`, `new Function`, font/gambar `data:` yang bergantung pada `default-src`; tulis temuan sebagai tes dengan daftar pengecualian eksplisit, dan jika ada yang melanggar CSP Requirement 8.1, hentikan dan laporkan kepada pengguna (jangan memperlonggar direktif tanpa persetujuan)
    - Bukti dalam browser nyata ada di task 10.4
    - _Requirements: 8.4, 8.5, 8.7_

- [x] 9. Checkpoint - backend dan frontend
  - Jalankan `cargo test --workspace` dari root repositori (tes poppler tanpa alat akan SKIP, itu normal)
  - Dari `frontend/`: `npx tsc --noEmit`, `npm test`, `npm run build`, lalu periksa `dist/csp-hashes.json` terbentuk
  - Ensure all tests pass, ask the user if questions arise.

- [x] 10. Pengujian end-to-end offline (Playwright)
  - [x] 10.1 Siapkan Playwright, fixture EXIF/GPS, dan konfigurasi
    - Tambah `@playwright/test` (versi dipin) ke `devDependencies` dan script `"test:e2e": "playwright test"` di `frontend/package.json`; pastikan `npm test` (vitest) tidak mengambil `frontend/tests/e2e/**` (exclude di konfigurasi vitest) dan `npx tsc --noEmit` tetap hijau
    - `frontend/playwright.config.ts`: `testDir: tests/e2e`, proyek Chromium, `webServer` menjalankan binary `disposable-server` yang sudah dibuild dengan `STATIC_DIR=frontend/dist`, `PORT` bebas (mis. 8099), menunggu `/api/auth/status`, `reuseExistingServer: !process.env.CI`
    - Skrip `frontend/tests/e2e/fixtures/make-exif-fixture.mjs` yang menghasilkan `exif-gps-sample.jpg` (< 100 KB, JPEG sah dengan APP1 EXIF berisi Make/Model, Orientation 6, dan GPS IFD) dan commit hasilnya; helper `frontend/tests/e2e/helpers.ts` untuk login terprogram (`/api/auth/setup` lalu `/api/auth/login` lewat `request`), parser EXIF/GPS sederhana untuk berkas hasil, dan injeksi `addInitScript` yang menghitung `createObjectURL`/`revokeObjectURL` ke `window.__objectUrls`
    - Tambah `frontend/test-results/` dan `frontend/playwright-report/` ke `.gitignore` bila belum ada
    - _Requirements: 10.1, 10.3_

  - [x] 10.2 Tulis `frontend/tests/e2e/watermark-offline.spec.ts`
    - Alur: login -> `goto('/watermark')` -> tunggu area unggah -> daftarkan `page.on('request')` -> aktifkan offline lewat CDP `Network.emulateNetworkConditions` -> reset penghitung ke 0 -> unggah `exif-gps-sample.jpg` -> ubah teks, opacity, mode -> klik Download (`waitForEvent('download')`) -> klik Reset
    - Assert: jumlah request sejak offline = 0 (nol dari pengeditan sampai unduhan, termasuk saat Reset); berkas unduhan tersimpan, > 0 byte, bernama `watermarked-YYYYMMDD-HHMMSS.jpg`; berkas tanpa tag EXIF/GPS/Make/Model; dimensi sesuai gambar setelah orientasi EXIF; setelah Reset `window.__objectUrls` aktif = 0, `localStorage`, `sessionStorage`, `indexedDB.databases()`, Cache Storage, dan cookie non-sesi tidak memuat data gambar atau nama file; tidak ada koneksi `EventSource` aktif (tidak ada request ke `/api/apps/monitor/stream` dan `/api/burn/events`)
    - Tes tambahan jalur gagal: tanpa sesi, `/watermark` mengarahkan ke login dalam 1 detik dan editor tidak tampil
    - _Requirements: 1.2, 1.3, 2.2, 2.3, 5.6, 7.2, 7.7, 7.8, 10.1, 10.2, 10.3, 10.4_

  - [x] 10.3 Tulis `frontend/tests/e2e/watermark-roundtrip.spec.ts`
    - **Property 7: Round-trip ekspor PNG mempertahankan piksel**
    - Tag `// Feature: id-document-watermark, Property 7: ...`; RNG dengan seed tetap dari Node membangkitkan minimal 100 pola piksel RGBA acak (2..32 piksel per sisi), dikirim ke halaman lewat `page.evaluate`, digambar ke canvas, diekspor `toBlob('image/png')`, didekode kembali ke `ImageData`, lalu dibandingkan identik; gunakan canvas tanpa premultiplied alpha artefak (alpha 255 atau perhatikan pembulatan premultiplied dan jelaskan di komentar)
    - **Validates: Requirements 6.8**

  - [x] 10.4 Tulis `frontend/tests/e2e/csp-pages.spec.ts`
    - Untuk setiap halaman (`/`, `/pandoc`, `/monitor`, `/scrubber`, `/redactor`, `/pdf-to-markdown`, `/watermark`, dan `/login` tanpa sesi) muat halaman dengan sesi valid, kumpulkan event `securitypolicyviolation` (`addInitScript`) dan pesan konsol galat bertuliskan "Content Security Policy"; assert 0 pelanggaran, komponen React ter-hydrate (elemen khas halaman tampil), dan header respons dokumen memuat CSP, `nosniff`, `Referrer-Policy`
    - Pemeriksaan jalur gagal: injeksi skrip inline tanpa hash lewat `page.evaluate`/`addScriptTag({content})` harus diblokir (pelanggaran terekam), membuktikan CSP aktif
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.7_

  - [x] 10.5 Tambah job CI `e2e` di `.github/workflows/ci.yml`
    - Job baru `e2e` (`ubuntu-latest`, amd64) dengan `needs: [backend, frontend]` hanya bila artifact diunggah, atau mandiri dengan langkah: checkout, setup Node dan Rust (toolchain dan cache sesuai job yang ada), `cargo build --release -p disposable-server`, di `frontend/`: `npm ci`, `npm run build`, `npx playwright install --with-deps chromium`, `npx playwright test`; unggah `frontend/playwright-report/` sebagai artifact saat gagal
    - Pertahankan trigger `workflow_dispatch` dan `workflow_call` dan struktur job `backend` dan `frontend` yang ada; perbarui `publish-image.yml` agar gating `build-and-push` menunggu `ci` yang kini memuat job `e2e` (periksa; `ci` sebagai satu job pemanggil sudah mencakup semua job di dalamnya); perbarui catatan nama pemeriksaan wajib (`ci / e2e`) di dokumentasi pada task 12.2
    - _Requirements: 10.1, 10.2, 10.10_

- [x] 11. Checkpoint - E2E offline harus lulus
  - Jalankan `npm run build` di `frontend/`, `cargo build --release -p disposable-server` di root, lalu `npx playwright install chromium` (sekali) dan `npx playwright test` di `frontend/`; `watermark-offline.spec.ts` dan `csp-pages.spec.ts` harus lulus dengan 0 request jaringan selama pengeditan sampai unduhan
  - Jangan lanjut ke dokumentasi dan checkpoint akhir sebelum E2E hijau; jika gagal, perbaiki akar masalah (bukan melonggarkan assert) dan jalankan ulang
  - Ensure all tests pass, ask the user if questions arise.

- [x] 12. Dokumentasi
  - [x] 12.1 Perbarui `README.md`
    - Bagian mini app Watermark Dokumen: alur, jaminan pemrosesan sisi klien (0 upload, metadata dihapus lewat redraw Canvas, tanpa penyimpanan), batas 25 MB dan 40 megapiksel, format keluaran dan kualitas JPEG 0,92, CSP dan header terkait beserta direktifnya, cara menjalankan Offline_E2E_Test (`npm run build`, `cargo build --release -p disposable-server`, `npx playwright install chromium`, `npx playwright test` di `frontend/`), catatan bahwa `npm run build` kini menulis `dist/csp-hashes.json`
    - _Requirements: 10.11_

  - [x] 12.2 Perbarui `AGENTS.md`
    - Tambahkan: ringkasan mini app (halaman `/watermark`, tanpa rute API, kode di `WatermarkEditor.tsx`, `useWatermarkCanvas.ts`, `lib/watermarkLayout.ts`), modul `crates/server/src/security_headers.rs` dan `csp-hashes.json`, aturan privasi (tidak ada `fetch`/storage di modul watermark), daftar perintah verifikasi (`cargo test --workspace`, `npx tsc --noEmit`, `npm test`, `npm run build`, `npx playwright test`), job CI `e2e` dan nama pemeriksaan wajib `ci / e2e`, serta aturan bahwa skrip inline baru harus lolos `compute-csp-hashes.mjs`
    - Perbarui daftar tata letak direktori dan tabel perintah di bagian CI
    - _Requirements: 10.11_

- [x] 13. Checkpoint akhir
  - Jalankan `cargo test --workspace` di root; di `frontend/`: `npx tsc --noEmit`, `npm test`, `npm run build`, dan konfirmasi `npx playwright test` tetap hijau (E2E sudah lulus pada checkpoint 11)
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tugas bertanda `*` bersifat opsional dan dapat dilewati untuk MVP lebih cepat; tes yang diwajibkan Requirement 8 dan 10 tidak diberi tanda `*`.
- Setiap tugas mereferensikan butir requirement spesifik untuk ketertelusuran.
- Checkpoint 6 dan 9 menjaga validasi bertahap; checkpoint 11 mewajibkan E2E offline lulus sebelum dokumentasi dan checkpoint akhir.
- Tes properti memvalidasi properti korektnes universal (Property 1 sampai 6, 8, 9, 10 dengan `fast-check`; Property 7 di Playwright); tes unit memvalidasi contoh dan kasus tepi.
- Keputusan terbuka pada design (autentikasi `/watermark`, CSP global tunggal, tautan Navbar langsung) memakai nilai default; ubah hanya atas arahan pengguna.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.7", "2.1", "2.3", "2.5", "7.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "1.4", "1.5", "1.6", "1.8", "1.9", "1.10", "2.2", "2.4", "2.6", "3.1", "7.2", "8.1"] },
    { "id": 2, "tasks": ["3.2", "4.1", "8.2", "8.3"] },
    { "id": 3, "tasks": ["4.2"] },
    { "id": 4, "tasks": ["4.3", "5.1"] },
    { "id": 5, "tasks": ["5.2"] },
    { "id": 6, "tasks": ["5.3"] },
    { "id": 7, "tasks": ["5.4"] },
    { "id": 8, "tasks": ["6"] },
    { "id": 9, "tasks": ["9"] },
    { "id": 10, "tasks": ["10.1"] },
    { "id": 11, "tasks": ["10.2", "10.3", "10.4"] },
    { "id": 12, "tasks": ["10.5"] },
    { "id": 13, "tasks": ["11"] },
    { "id": 14, "tasks": ["12.1", "12.2"] },
    { "id": 15, "tasks": ["13"] }
  ]
}
```
