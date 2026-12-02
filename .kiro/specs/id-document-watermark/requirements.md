# Requirements Document

## Introduction

Fitur ini menambahkan mini app mandiri "Watermark Dokumen" ke Disposable Service Workspace. Mini app membantu pengguna menempelkan watermark (misalnya "Hanya untuk pendaftaran bank X, 12 Mei 2025") pada gambar dokumen sensitif seperti KTP, SIM, Kartu Keluarga, Paspor, dan NPWP sebelum gambar dibagikan, mengikuti alur kerja alat "Watermark KTP": unggah gambar, atur watermark dengan pratinjau langsung, lalu unduh hasilnya.

Seluruh pemrosesan berjalan 100% di sisi klien (browser). Gambar dibaca ke memori lokal, digambar ulang pada HTML5 Canvas (sehingga EXIF, GPS, dan informasi perangkat tidak ikut terbawa), dan diekspor lewat `canvas.toBlob()`. Tidak ada request yang mengunggah gambar ke server, tidak ada penyimpanan gambar di `localStorage` atau `IndexedDB`, dan tidak ada pengiriman data ke layanan analytics atau pelacak galat pihak ketiga. Setelah halaman dimuat, pengeditan dan pengunduhan tetap berfungsi tanpa koneksi jaringan.

Server Rust tidak menerima atau memproses gambar. Peran server terbatas pada menyajikan halaman statis dan mengirim header HTTP `Content-Security-Policy` (CSP) yang ketat agar skrip eksternal tidak dapat membaca Canvas.

### Asumsi dan Nilai Bawaan

Asumsi berikut diambil dari permintaan awal dan dapat diubah oleh pengguna spec ini sebelum fase desain:

1. Fitur berada pada halaman terpisah `/watermark`, memerlukan login seperti micro-app lain, dengan tautan pada Navbar dan kartu pada DashboardView.
2. Opacity bawaan 30% (rentang 5% sampai 80%), mode bawaan tiled, rotasi bawaan −30° (rentang −90° sampai 90°).
3. Batas file 25 MB dan 40 megapiksel.
4. Format keluaran: PNG atau JPEG yang dipilih pengguna; format bawaan mengikuti format masukan (PNG dan WebP menghasilkan PNG, JPEG menghasilkan JPEG); kualitas JPEG 0,92.
5. Preset dokumen (KTP, SIM, Kartu Keluarga, Paspor, NPWP) hanya mengubah teks bawaan watermark, tidak mengubah parameter lain.
6. Koneksi SSE FloatingMonitor dan SSE burn dinonaktifkan pada halaman ini agar tidak ada koneksi jaringan berjalan selama pengeditan.
7. CSP dikirim sebagai header HTTP oleh server Rust dengan direktif pada Requirement 8. Skrip inline Astro dihindari atau diberi hash, tanpa `unsafe-inline` dan `unsafe-eval` pada `script-src`.
8. Pengujian end-to-end offline memakai Playwright dengan CDP `Network.emulateNetworkConditions` (offline).

## Glossary

- **Workspace**: Instans server Disposable Service (crate `disposable-server`) beserta frontend statis yang disajikannya.
- **Watermark_Page**: Halaman frontend `/watermark`.
- **Watermark_Editor**: Komponen React pada Watermark_Page yang membaca gambar, menggambar pratinjau, dan mengekspor hasil.
- **Source_Image**: Gambar JPG, PNG, atau WebP yang dipilih pengguna dari perangkat lokal.
- **Render_Canvas**: Elemen HTML5 Canvas tempat Source_Image digambar ulang bersama watermark.
- **Watermark_Config**: Himpunan parameter watermark: teks, font, skala ukuran, warna, posisi, rotasi, opacity, dan mode (single atau tiled).
- **Watermark_Text**: Teks kustom watermark (misalnya tanggal dan tujuan penggunaan), panjang 1 sampai 200 karakter.
- **Tiled_Mode**: Mode yang mengulang Watermark_Text di seluruh permukaan gambar dalam pola grid sehingga sulit dihapus dengan crop.
- **Single_Mode**: Mode yang menempatkan satu Watermark_Text pada Anchor_Position terpilih.
- **Anchor_Position**: Salah satu dari 9 posisi: kiri-atas, tengah-atas, kanan-atas, kiri-tengah, tengah, kanan-tengah, kiri-bawah, tengah-bawah, kanan-bawah.
- **Document_Preset**: Pilihan jenis dokumen (KTP, SIM, Kartu Keluarga, Paspor, NPWP) yang mengisi teks bawaan Watermark_Text.
- **Object_URL**: URL `blob:` yang dibuat dengan `URL.createObjectURL` untuk Source_Image atau hasil ekspor.
- **Export_Blob**: Hasil `canvas.toBlob()` berupa berkas PNG atau JPEG.
- **Max_Upload_Bytes**: Batas ukuran Source_Image sebesar 26.214.400 byte (25 MB).
- **Max_Megapixels**: Batas resolusi Source_Image sebesar 40.000.000 piksel (lebar × tinggi).
- **Privacy_Notice**: Teks pesan privasi yang ditampilkan pada Watermark_Page di dekat area unggah.
- **CSP_Header**: Header HTTP `Content-Security-Policy` yang dikirim server Rust.
- **Authenticated_Session**: Sesi pengguna dengan JWT cookie `HttpOnly` yang valid.
- **Navbar**: Komponen `frontend/src/components/Navbar.tsx`.
- **DashboardView**: Komponen `frontend/src/components/DashboardView.tsx`.
- **FloatingMonitor**: Komponen `frontend/src/components/FloatingMonitor.tsx` yang membuka koneksi SSE telemetri host.
- **Burn_Events_Stream**: Koneksi SSE `GET /api/burn/events` yang dibuka oleh komponen BurnButton.
- **Offline_E2E_Test**: Pengujian end-to-end Playwright yang menjalankan alur pengeditan sampai unduhan dengan jaringan browser dalam mode offline.

## Requirements

### Requirement 1: Pemrosesan 100% di Sisi Klien

**User Story:** Sebagai pemilik dokumen sensitif, saya ingin gambar saya tidak pernah meninggalkan perangkat, sehingga data identitas saya tidak bocor.

#### Acceptance Criteria

1. THE Watermark_Editor SHALL membaca Source_Image, menggambar Render_Canvas, dan mengekspor Export_Blob seluruhnya di dalam browser pengguna.
2. WHILE pengguna memilih, mengedit, atau mengunduh gambar pada Watermark_Page, THE Watermark_Page SHALL mengirim 0 request jaringan yang memuat byte Source_Image, Render_Canvas, atau Export_Blob.
3. WHILE Watermark_Page terbuka setelah pemuatan awal selesai, THE Watermark_Editor SHALL mengirim 0 request jaringan dari tindakan pengeditan dan pengunduhan (pemilihan file, perubahan Watermark_Config, Reset, dan Download).
4. THE Workspace SHALL tidak menyediakan rute server yang menerima unggahan gambar untuk fitur watermark.
5. THE Watermark_Page SHALL tidak memuat skrip, font, gambar, atau stylesheet dari origin selain origin Workspace.
6. THE Watermark_Editor SHALL tidak menuliskan Source_Image, Render_Canvas, Export_Blob, nama file, atau Watermark_Text ke `localStorage`, `sessionStorage`, `IndexedDB`, Cache Storage, maupun cookie.
7. THE Watermark_Page SHALL tidak menyertakan SDK analytics atau pelacak galat pihak ketiga, dan THE Watermark_Editor SHALL tidak mengirim isi gambar, nama file, atau Watermark_Text ke layanan mana pun.
8. IF terjadi galat JavaScript pada Watermark_Editor, THEN THE Watermark_Editor SHALL menampilkan pesan galat lokal pada halaman tanpa mengirim galat, jejak tumpukan, atau data gambar ke layanan mana pun.

### Requirement 2: Pembersihan Metadata Lewat Redraw Canvas

**User Story:** Sebagai pengguna, saya ingin EXIF, lokasi GPS, dan info perangkat hilang dari hasil, sehingga tidak ada jejak pribadi pada gambar yang dibagikan.

#### Acceptance Criteria

1. WHEN Source_Image berhasil dibaca, THE Watermark_Editor SHALL menggambar piksel Source_Image ke Render_Canvas dengan mengikuti orientasi EXIF sehingga gambar tampil tegak seperti di galeri perangkat.
2. THE Watermark_Editor SHALL mengekspor Export_Blob dari piksel Render_Canvas saja, sehingga Export_Blob tidak memuat segmen EXIF, GPS, XMP, IPTC, thumbnail, maupun profil ICC dari Source_Image.
3. WHEN Export_Blob JPEG atau PNG dari gambar uji yang memuat EXIF dan GPS diperiksa, THE Watermark_Editor SHALL menghasilkan berkas tanpa tag EXIF, GPS, dan nama perangkat.
4. WHEN Export_Blob dibuat dari Source_Image dan Watermark_Config tanpa watermark pada area gambar, THE Watermark_Editor SHALL menghasilkan dimensi piksel sama dengan dimensi Source_Image setelah orientasi EXIF diterapkan.
5. IF browser tidak dapat mendekode Source_Image ke Render_Canvas, THEN THE Watermark_Editor SHALL menampilkan pesan galat yang menyatakan bahwa gambar tidak dapat dibaca, dan SHALL tidak mengaktifkan tombol Download.

### Requirement 3: Unggah dan Validasi Gambar

**User Story:** Sebagai pengguna, saya ingin memilih gambar lewat drag-and-drop atau tombol, sehingga mengunggah gambar mudah dilakukan.

#### Acceptance Criteria

1. THE Watermark_Page SHALL menyediakan area drag-and-drop dan tombol "Pilih gambar" yang membuka dialog pemilihan file lokal.
2. THE Watermark_Page SHALL menampilkan Privacy_Notice pada jarak tidak lebih dari satu blok tampilan dari area unggah sebelum pengguna memilih file, dengan isi yang menyatakan bahwa gambar diproses hanya di browser, tidak diunggah ke server, dan metadata dihapus.
3. WHEN pengguna menjatuhkan atau memilih satu file dengan tipe MIME `image/jpeg`, `image/png`, atau `image/webp` dan ukuran 1 byte sampai Max_Upload_Bytes dan resolusi tidak lebih dari Max_Megapixels, THE Watermark_Editor SHALL menerima file tersebut sebagai Source_Image dan menampilkan pratinjau dalam 2 detik.
4. WHEN pengguna memilih lebih dari satu file sekaligus, THE Watermark_Editor SHALL menerima hanya file pertama dan menampilkan pemberitahuan bahwa file lainnya diabaikan.
5. IF tipe file bukan JPEG, PNG, atau WebP, THEN THE Watermark_Editor SHALL menolak file, menampilkan pesan galat yang menyebut format yang didukung, dan mempertahankan keadaan sebelumnya.
6. IF ukuran file melebihi Max_Upload_Bytes atau berukuran 0 byte, THEN THE Watermark_Editor SHALL menolak file dan menampilkan pesan galat yang menyebut batas 25 MB.
7. IF resolusi gambar melebihi Max_Megapixels, THEN THE Watermark_Editor SHALL menolak file sebelum menggambar ke Render_Canvas dan menampilkan pesan galat yang menyebut batas 40 megapiksel.
8. WHEN file diterima, THE Watermark_Editor SHALL menentukan format dari isi file (magic bytes JPEG, PNG, atau WebP) dan SHALL menolak file yang tipe MIME-nya cocok tetapi magic bytes-nya tidak cocok.
9. WHEN Source_Image diterima, THE Watermark_Page SHALL menampilkan ukuran file dengan `formatFileSize` dan dimensi piksel gambar.

### Requirement 4: Kontrol Watermark dan Pratinjau Real-Time

**User Story:** Sebagai pengguna, saya ingin mengatur tampilan watermark dengan pratinjau langsung, sehingga hasil sesuai kebutuhan tanpa menutupi data penting.

#### Acceptance Criteria

1. THE Watermark_Editor SHALL menyediakan kontrol untuk Watermark_Text, pilihan font, skala ukuran, warna, Anchor_Position (9 posisi), rotasi, opacity, dan pilihan mode Tiled_Mode atau Single_Mode.
2. WHEN pengguna mengubah salah satu nilai Watermark_Config, THE Watermark_Editor SHALL menggambar ulang pratinjau dalam 200 ms pada gambar berukuran sampai 12 megapiksel.
3. THE Watermark_Editor SHALL memakai nilai bawaan Tiled_Mode, opacity 30%, rotasi −30°, dan Anchor_Position tengah.
4. THE Watermark_Editor SHALL membatasi opacity pada rentang 5% sampai 80% dan rotasi pada rentang −90° sampai 90°.
5. IF Watermark_Text kosong atau hanya berisi spasi, THEN THE Watermark_Editor SHALL tidak menggambar watermark, menampilkan pesan galat pada kontrol teks, dan menonaktifkan tombol Download.
6. IF Watermark_Text melebihi 200 karakter, THEN THE Watermark_Editor SHALL menolak masukan tambahan dan menampilkan jumlah karakter yang tersisa.
7. WHERE Tiled_Mode dipilih, THE Watermark_Editor SHALL mengulang Watermark_Text dalam pola grid yang menutupi seluruh Render_Canvas, dengan rotasi dan opacity sesuai Watermark_Config.
8. WHERE Single_Mode dipilih, THE Watermark_Editor SHALL menempatkan satu Watermark_Text pada Anchor_Position terpilih dengan margin tidak kurang dari 2% sisi terpendek gambar dari tepi.
9. THE Watermark_Editor SHALL menentukan ukuran font watermark secara proporsional terhadap sisi terpendek Render_Canvas dikalikan skala ukuran, sehingga tampilan relatif sama pada gambar beresolusi berbeda.
10. THE Watermark_Editor SHALL menyediakan Document_Preset KTP, SIM, Kartu Keluarga, Paspor, dan NPWP, dan WHEN pengguna memilih Document_Preset, THE Watermark_Editor SHALL mengisi Watermark_Text dengan teks bawaan preset tersebut tanpa mengubah parameter Watermark_Config lain.
11. WHEN pengguna sudah mengedit Watermark_Text secara manual lalu memilih Document_Preset, THE Watermark_Editor SHALL meminta konfirmasi sebelum menimpa teks tersebut.
12. THE Watermark_Editor SHALL menyediakan kolom isian untuk tanggal dan tujuan penggunaan yang menyusun Watermark_Text dalam bentuk "<tujuan> – <tanggal>", dan THE Watermark_Editor SHALL tetap mengizinkan pengguna mengedit Watermark_Text bebas.
13. THE Watermark_Editor SHALL menggambar teks watermark dengan stroke kontras tipis di sekeliling huruf sehingga watermark tetap terbaca pada latar terang maupun gelap.
14. FOR ALL Watermark_Config yang valid dan Source_Image yang sama, THE Watermark_Editor SHALL menghasilkan piksel Render_Canvas yang identik pada dua penggambaran berturut-turut (determinisme).

### Requirement 5: Reset dan Pembersihan Memori

**User Story:** Sebagai pengguna, saya ingin tombol Reset yang benar-benar membersihkan gambar dari memori, sehingga tidak ada sisa dokumen di tab.

#### Acceptance Criteria

1. WHEN pengguna menekan tombol Reset, THE Watermark_Editor SHALL memanggil `URL.revokeObjectURL()` untuk setiap Object_URL yang masih aktif, melepas referensi Source_Image dan Export_Blob, mengosongkan Render_Canvas (lebar dan tinggi diset 0), dan mengembalikan Watermark_Page ke keadaan awal tanpa gambar.
2. WHEN pengguna menekan tombol Reset, THE Watermark_Editor SHALL mengembalikan Watermark_Config ke nilai bawaan Requirement 4 kriteria 3 dan mengosongkan Watermark_Text.
3. WHEN pengguna memilih Source_Image baru saat Source_Image lain sedang aktif, THE Watermark_Editor SHALL me-revoke Object_URL milik gambar sebelumnya sebelum menampilkan gambar baru.
4. WHEN Watermark_Editor di-unmount atau pengguna meninggalkan Watermark_Page, THE Watermark_Editor SHALL melakukan pembersihan yang sama dengan kriteria 1.
5. WHEN Export_Blob selesai diunduh, THE Watermark_Editor SHALL me-revoke Object_URL unduhan dalam 1 detik.
6. THE Watermark_Editor SHALL membuat jumlah Object_URL aktif sama dengan 0 setelah Reset, sehingga pengujian dapat memverifikasi bahwa setiap `createObjectURL` memiliki pasangan `revokeObjectURL`.

### Requirement 6: Ekspor dan Unduhan

**User Story:** Sebagai pengguna, saya ingin mengunduh gambar ber-watermark dalam format yang saya pilih, sehingga siap dikirim.

#### Acceptance Criteria

1. WHEN pengguna menekan tombol Download, THE Watermark_Editor SHALL mengekspor Render_Canvas lewat `canvas.toBlob()` dalam resolusi asli Source_Image dan memulai unduhan berkas.
2. THE Watermark_Editor SHALL menyediakan pilihan format keluaran PNG atau JPEG, dengan nilai bawaan PNG untuk masukan PNG dan WebP dan JPEG untuk masukan JPEG.
3. WHERE format JPEG dipilih, THE Watermark_Editor SHALL mengekspor dengan kualitas 0,92 dan mengisi latar putih di bawah piksel transparan.
4. THE Watermark_Editor SHALL menamai berkas unduhan dengan pola `watermarked-<yyyymmdd-HHMMSS>.<ekstensi>` tanpa memakai nama file asli.
5. WHILE belum ada Source_Image atau Watermark_Text tidak valid, THE Watermark_Editor SHALL menonaktifkan tombol Download.
6. WHILE ekspor berjalan, THE Watermark_Editor SHALL menonaktifkan tombol Download dan menampilkan indikator proses.
7. IF `canvas.toBlob()` mengembalikan `null` atau gagal (misalnya kehabisan memori), THEN THE Watermark_Editor SHALL menampilkan pesan galat yang menyarankan gambar lebih kecil dan mengaktifkan kembali tombol Download dalam 1 detik.
8. FOR ALL Export_Blob PNG, mendekode Export_Blob lalu membandingkan piksel dengan Render_Canvas SHALL menghasilkan piksel identik (round trip).
9. THE Watermark_Editor SHALL mengunduh berkas tanpa membuka tab atau jendela baru dan tanpa mengirim Export_Blob ke server.

### Requirement 7: Akses, Navigasi, dan Isolasi Jaringan Halaman

**User Story:** Sebagai pengguna, saya ingin menemukan fitur ini dari navigasi yang ada dan memastikan halaman tidak membuka koneksi tak perlu, sehingga alur offline aman.

#### Acceptance Criteria

1. THE Workspace SHALL menyediakan halaman `/watermark` yang memakai PageShell sebagai kerangka halaman.
2. IF pengguna tanpa Authenticated_Session membuka Watermark_Page, THEN THE Watermark_Page SHALL mengarahkan pengguna ke halaman login dalam 1 detik, tanpa menampilkan Watermark_Editor.
3. THE Navbar SHALL menampilkan tepat satu tautan "Watermark Dokumen" dengan `href` `/watermark` pada tampilan desktop dan pada menu "Menu" mobile, dan tautan lain SHALL tetap ada tanpa perubahan tujuan.
4. WHILE path halaman saat ini adalah `/watermark`, THE Navbar SHALL menandai tautan tersebut dengan `aria-current="page"` dan SHALL tidak menetapkan `aria-current` pada tautan lain.
5. WHILE lebar viewport 1024 piksel atau lebih, THE Navbar SHALL menampilkan seluruh tautan, tombol Burn, dan kontrol akun dalam satu baris tanpa teks terpotong dan tanpa bilah gulir horizontal, dengan label singkat atau `aria-label` yang memuat "Watermark Dokumen" bila ruang tidak cukup.
6. THE DashboardView SHALL menampilkan tepat satu kartu atau tautan dengan `href` `/watermark` yang memuat teks "Watermark Dokumen".
7. WHILE Watermark_Page terbuka, THE Watermark_Page SHALL tidak merender FloatingMonitor, sehingga koneksi SSE telemetri host tidak dibuka.
8. WHILE Watermark_Page terbuka, THE Watermark_Page SHALL tidak membuka Burn_Events_Stream, dan tombol Burn tetap tersedia serta memicu `POST /api/burn` hanya saat pengguna mengonfirmasi.
9. IF pengguna memicu Burn Workspace saat Watermark_Page terbuka, THEN THE Watermark_Editor SHALL membersihkan memori sesuai Requirement 5 kriteria 1 sebelum atau bersamaan dengan menampilkan layar audit.
10. THE Watermark_Page SHALL memakai token desain Tailwind v4 dari `frontend/src/styles/global.css` dan gaya `PRIMARY_BUTTON` dari `frontend/src/lib/ui.ts`, tanpa nilai warna heksadesimal yang ditulis langsung pada komponen, kecuali nilai warna watermark yang dipilih pengguna.

### Requirement 8: Content Security Policy

**User Story:** Sebagai operator, saya ingin CSP ketat pada halaman, sehingga skrip eksternal tidak dapat membaca isi canvas.

#### Acceptance Criteria

1. THE Workspace SHALL mengirim CSP_Header pada respons halaman HTML `/watermark` dengan direktif: `default-src 'self'`, `script-src 'self'`, `connect-src 'self'`, `img-src 'self' blob: data:`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`, dan `form-action 'self'`.
2. THE CSP_Header SHALL tidak memuat `unsafe-eval` dan tidak memuat `unsafe-inline` pada `script-src`.
3. WHERE halaman memuat skrip inline hasil build Astro, THE Workspace SHALL mengizinkannya dengan hash `sha256-` dalam `script-src` atau THE Watermark_Page SHALL tidak memuat skrip inline tersebut.
4. THE Workspace SHALL mengirim CSP_Header yang sama pada seluruh halaman HTML statis yang disajikan, sehingga navigasi dari halaman lain ke Watermark_Page tidak melewati halaman tanpa CSP.
5. WHEN halaman statis atau aset non-HTML disajikan, THE Workspace SHALL mempertahankan perilaku penyajian yang ada (tipe konten, kompresi, dan fallback) tanpa menambah kegagalan pada halaman lain akibat CSP_Header.
6. THE Workspace SHALL mengirim header `X-Content-Type-Options: nosniff` dan `Referrer-Policy: no-referrer` bersama CSP_Header pada respons halaman HTML.
7. IF CSP_Header memblokir sumber daya pada halaman mana pun, THEN THE Workspace SHALL menampilkan pelanggaran pada konsol browser tanpa mengirim laporan pelanggaran ke pihak ketiga (tanpa direktif `report-uri` atau `report-to` ke origin luar).
8. THE Workspace SHALL menyertakan pengujian Rust yang memverifikasi bahwa respons halaman HTML memuat setiap direktif pada kriteria 1 dan tidak memuat `unsafe-eval`, serta pengujian bahwa respons aset non-HTML tetap berstatus sama seperti sebelum perubahan.
9. THE Workspace SHALL menyertakan pengujian pada hasil build frontend yang memverifikasi bahwa setiap skrip inline pada `dist/watermark/index.html` memiliki hash yang tercantum pada CSP_Header atau bahwa halaman tidak memuat skrip inline.

### Requirement 9: Privacy Notice dan Aksesibilitas

**User Story:** Sebagai pengguna, saya ingin penjelasan privasi yang jelas dan antarmuka yang dapat dipakai dengan keyboard, sehingga saya percaya dan dapat memakai fitur ini dengan nyaman.

#### Acceptance Criteria

1. THE Privacy_Notice SHALL menyatakan bahwa gambar tidak diunggah ke server, metadata (EXIF, GPS, info perangkat) dihapus, gambar tidak disimpan, dan fitur dapat dipakai offline setelah halaman dimuat.
2. THE Watermark_Page SHALL menampilkan saran bahwa watermark sebaiknya tidak menutupi NIK, nama, dan foto wajah pemilik dokumen, dan SHALL menampilkan saran tersebut di dekat kontrol opacity dan posisi.
3. THE Watermark_Editor SHALL dapat dioperasikan penuh dengan keyboard (area unggah fokus lewat Tab dan memicu dialog dengan Enter atau Spasi, seluruh kontrol dapat difokuskan).
4. THE Watermark_Editor SHALL memberi setiap kontrol label teks yang terhubung secara programatik dan memberi Render_Canvas atribut `aria-label` yang menyatakan bahwa itu adalah pratinjau gambar ber-watermark.
5. THE Watermark_Editor SHALL mengumumkan galat validasi melalui region `role="alert"`.
6. THE Watermark_Editor SHALL tidak menampilkan Source_Image dengan nama file asli pada antarmuka kecuali pada keterangan file terpilih, dan SHALL menghapus keterangan tersebut saat Reset.

### Requirement 10: Pengujian Otomatis dan Verifikasi Offline

**User Story:** Sebagai maintainer, saya ingin pengujian yang membuktikan tidak ada lalu lintas jaringan dan tidak ada kebocoran metadata, sehingga klaim privasi dapat diverifikasi.

#### Acceptance Criteria

1. THE Workspace SHALL menyertakan Offline_E2E_Test yang memuat Watermark_Page dengan sesi terautentikasi, lalu mengaktifkan mode offline lewat CDP `Network.emulateNetworkConditions`, dan menjalankan alur: pilih gambar uji, ubah Watermark_Config, klik Download, klik Reset.
2. WHILE mode offline aktif pada Offline_E2E_Test, THE Offline_E2E_Test SHALL merekam seluruh request jaringan dan memverifikasi bahwa jumlah request sejak mode offline diaktifkan sampai Reset selesai adalah 0, dan bahwa berkas hasil unduhan berhasil tersimpan.
3. THE Offline_E2E_Test SHALL memverifikasi pada berkas hasil unduhan bahwa tidak ada tag EXIF atau GPS, dengan gambar uji masukan yang memuat tag EXIF dan koordinat GPS.
4. THE Offline_E2E_Test SHALL memverifikasi bahwa setelah Reset, jumlah Object_URL aktif adalah 0 dan `localStorage`, `sessionStorage`, `IndexedDB`, serta cookie tidak memuat data gambar atau nama file.
5. THE Workspace SHALL menyertakan pengujian vitest untuk Watermark_Editor yang memverifikasi, dalam pengujian terpisah: penerimaan file valid, penolakan tipe tidak didukung, penolakan file lebih dari 25 MB, penolakan resolusi lebih dari 40 megapiksel, hanya file pertama yang diterima saat banyak file dipilih, Watermark_Text kosong menonaktifkan Download, batas rentang opacity dan rotasi, pengaturan teks oleh Document_Preset tanpa mengubah parameter lain, panggilan `revokeObjectURL` saat Reset dan unmount, dan tidak adanya panggilan `fetch` maupun `XMLHttpRequest` selama alur pengeditan dan unduhan.
6. THE Workspace SHALL menyertakan pengujian berbasis properti dengan paling sedikit 100 kasus acak per eksekusi untuk fungsi penghitung tata letak watermark: FOR ALL ukuran gambar dan Watermark_Config yang valid, posisi setiap teks Single_Mode SHALL berada dalam batas gambar dengan margin sesuai Requirement 4 kriteria 8, dan grid Tiled_Mode SHALL menutupi seluruh gambar tanpa celah lebih besar dari satu sel grid.
7. THE Workspace SHALL menyertakan pengujian berbasis properti dengan paling sedikit 100 kasus acak per eksekusi untuk pembatasan nilai: FOR ALL nilai opacity dan rotasi masukan, hasil pembatasan SHALL berada dalam rentang yang diizinkan dan menerapkan pembatasan dua kali SHALL menghasilkan nilai sama dengan satu kali (idempotensi).
8. THE Workspace SHALL menyertakan pengujian untuk fungsi pendeteksi format dari magic bytes yang memverifikasi bahwa JPEG, PNG, dan WebP valid dikenali, dan deret byte acak sepanjang 0 sampai 64 byte yang tidak diawali magic bytes tersebut ditolak.
9. THE Workspace SHALL menyertakan pengujian Navbar dan DashboardView dengan vitest yang memverifikasi tautan "Watermark Dokumen" ke `/watermark` pada tampilan desktop, `aria-current="page"` saat `/watermark` aktif, tautan pada menu "Menu" mobile, dan kartu pada DashboardView.
10. IF salah satu pengujian pada requirement ini gagal, THEN THE Workspace SHALL membuat `cargo test --workspace`, `vitest --run`, atau perintah Playwright berakhir dengan kode keluar bukan nol dan menampilkan nama pengujian yang gagal.
11. THE Workspace SHALL memperbarui `README.md` dan `AGENTS.md` dengan deskripsi mini app Watermark Dokumen, batas 25 MB dan 40 megapiksel, jaminan pemrosesan sisi klien, CSP_Header, dan cara menjalankan Offline_E2E_Test.
