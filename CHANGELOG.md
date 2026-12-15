# Changelog — HMW PDF Studio

Seluruh perubahan penting pada proyek **HMW PDF Studio** (*by **HMW Studios***) didokumentasikan di file ini.

## [2.6.1] - 2026-12-15

### Ditambahkan & Ditingkatkan (Auto-OCR Latar Belakang Otomatis pada PDF Hasil Scan)
- **Auto-OCR Otomatis Tanpa Klik saat Membuka PDF Hasil Scan (`src/lib/smartSearch.ts`, `src/components/PdfTextLayer.tsx`, & `src/store/useDocumentStore.ts`)**:
  - Mendeteksi secara cerdas halaman PDF hasil *scan* gambar (`detectIsScannedImagePdfPage` — memeriksa operator gambar raster vs minimnya teks digital, sehingga halaman kosong A4 `Ctrl+N` tidak membuang CPU, sementara PDF *scan* termasuk yang ber-watermark scanner pendek tetap terdeteksi akurat).
  - Menjalankan antrean **Auto-OCR latar belakang berurutan (`scheduleBackgroundPageOcr`)** yang memprioritaskan halaman aktif lebih dulu begitu dokumen dibuka, sehingga **Zoom (`Meeting ID` + `Passcode`)**, **Google Meet / Teams**, **Jadwal Kalender `.ics`**, **Nomor WhatsApp**, **Tautan Web**, serta **Blok & Salin Teks (`Ctrl+C`)** langsung aktif sendiri tanpa perlu mengklik tombol OCR manual (dapat diatur lewat **`Simpan ▾ → Auto-OCR Halaman Scan`**).
  - Memindahkan indikator status pemindaian OCR dari pojok kiri bawah ke **pojok kiri atas halaman** agar langsung terlihat pada mode zoom bawaan (*Pas Lebar*).
- **Ketahanan OCR pada `Meeting ID` / `Passcode` & Penggabungan Judul `Hal + Agenda` (`src/lib/pdfDirectEditAndLinks.ts` & `src/lib/smartOfficeIntelligence.ts`)**:
  - Mentoleransi salah baca karakter OCR umum pada label dan angka Zoom (`Meeting lD` / `1D`, huruf `O` pada digit ID rapat, `Passc0de`) serta menggabungkan `Hal: Undangan Rapat` dengan baris `Agenda: ...` agar judul ekspor kalender `.ics` & Google Calendar lebih spesifik.

## [2.6.0] - 2026-12-14

### Ditambahkan (7 Fitur Office Intelligence & Produktivitas Dokumen 100% Offline)
1. **Deteksi Rapat Daring Lengkap (Zoom, Google Meet, Microsoft Teams) + Ekspor Kalender `.ics` & Google Calendar (`src/lib/smartOfficeIntelligence.ts` & `src/components/PdfLinksLayer.tsx`)**:
   - Selain Zoom, kini otomatis mengenali undangan **Google Meet** (`meet.google.com/xxx-yyyy-zzz`, termasuk tanpa `https://`) dan **Microsoft Teams** (`teams.microsoft.com/l/meetup-join/...` & `teams.live.com/meet/...`).
   - Mengekstrak otomatis **Perihal/Agenda**, **Tanggal Indonesia** (*mis. `14 Desember 2026`*), serta **Jam `WIB / WITA / WIT`** dari *Nota Dinas* untuk menyediakan tombol 1-klik **`Simpan .ics`** (Outlook / Windows Calendar) dan **`+ Google Cal`**.
2. **Pemindai QR Code Otomatis di Dalam Halaman PDF (`src/lib/pdfQrTools.ts` & `src/components/PdfLinksLayer.tsx`)**:
   - Memindai QR Code pada halaman PDF secara otomatis di latar belakang (termasuk QR TTE / *e-meterai* / BSrE berukuran kecil di sudut surat melalui pemindaian multi-kuadran HiDPI `jsqr`) tanpa perlu mengangkat kamera HP — langsung klik **`Buka QR`** atau **`Salin Isi QR`**.
3. **Aksi Pintar Nomor Telepon/WhatsApp, Nominal Rupiah Bersih & Nomor Rekening/VA (`src/lib/smartOfficeIntelligence.ts`)**:
   - Nomor HP Indonesia (`08xx` / `+62 8xx`) otomatis dilengkapi tombol **`Chat WA`** (`https://wa.me/628...`) & **`Salin Nomor`**.
   - Nominal uang (`Rp 2.950.000,-`) dan nomor rekening bank / *Virtual Account* (*BCA, Mandiri, BNI, BRI, BSI, No. Rek, VA*) dapat langsung disalin sebagai **angka murni bersih** (`2950000` / `1234567890`) siap tempel ke Excel atau *m-Banking*.
4. **Pembuat & Stempel QR Code 600 DPI Offline (`src/components/QrGeneratorModal.tsx`)**:
   - Buat QR Code resolusi cetak 600 DPI 100% offline (pilihan warna tinta, bingkai putih rapi, dan label keterangan bawah) untuk link Google Drive lampiran, WhatsApp, atau validasi surat, lalu tempelkan langsung ke halaman PDF.
5. **Alat Isi Cepat Formulir (`Isi Cepat ▾` — `src/lib/quickFillStamps.ts` & `src/components/FloatingEditDock.tsx`)**:
   - Tempel 1-klik **Tanda Centang (`✓`)**, **Tanda Silang (`✗`)**, **Titik Pilihan (`●`)**, serta **Tanggal Hari Ini** dalam format resmi Bahasa Indonesia.
6. **Editor Daftar Isi / Bookmark PDF Interaktif (`/Outlines`) & Ekstraktor Gambar Asli PDF (`src/components/SidebarThumbnails.tsx`, `src/lib/pdfExporter.ts`, & `src/components/ExtractImagesModal.tsx`)**:
   - Tambah, ubah nama, urutkan, dan hapus penanda bab pada tab **Daftar Isi** di panel kiri yang otomatis disimpan ke struktur `/Outlines` standar ISO PDF (terbaca di Adobe Acrobat, Edge, & Chrome).
   - Dialog baru **Ekstrak Gambar Asli PDF** untuk memindai dan menyimpan seluruh foto, logo, atau bagan tertanam pada resolusi piksel aslinya ke folder komputer.
7. **Pemulihan Sesi Tab Otomatis (*Auto-Restore Session* — `src/store/useDocumentStore.ts` & `src/App.tsx`)**:
   - Membuka kembali seluruh tab dokumen terakhir beserta posisi halaman aktif dan level *zoom* secara otomatis saat aplikasi dinyalakan kembali (dapat diaktifkan/dimatikan lewat menu **`Simpan ▾ → Pulihkan Sesi Tab Otomatis`**).

## [2.5.0] - 2026-12-14

### Ditambahkan (Deteksi Pintar Undangan Rapat Zoom: Link + Meeting ID + Passcode 1-Klik)
- **Pengenalan Otomatis Undangan Rapat Zoom (`src/lib/pdfDirectEditAndLinks.ts` & `src/components/PdfLinksLayer.tsx`)**:
  - Mengenali seluruh variasi tautan Zoom termasuk yang ditulis tanpa `https://` (`zoom.us/j/...`, `us06web.zoom.us/j/...`), **`Meeting ID` / `ID Rapat`** (9–11 digit, termasuk format tabel *Nota Dinas* 2 kolom terpisah), serta **`Passcode / Password / Kode Sandi`**.
  - **Otomatis Membuat Tautan Gabung Walau Surat Tanpa URL**: Jika *Nota Dinas* hanya mencantumkan angka `Meeting ID` dan `Passcode` tanpa link klik, aplikasi otomatis merangkai tautan `https://zoom.us/j/<MeetingID>` sehingga pengguna tetap bisa bergabung dalam 1 klik.
  - **Kartu Popover & Lencana `🎥 Zoom Meeting` di Halaman**: Dilengkapi tombol **`Gabung Zoom (+ Salin Passcode)`** (otomatis menyalin Passcode ke clipboard sebelum membuka aplikasi Zoom sehingga tinggal `Ctrl+V`), **`Salin ID`**, dan **`Salin Sandi`**, serta otomatis aktif pula pada PDF *scan* begitu OCR dijalankan.

## [2.4.1] - 2026-12-14

### Diperbaiki (Perbaikan Layout & Scroll Layar Sambutan saat Daftar Riwayat Panjang)
- **Perbaikan Terpotongnya Bagian Atas `WelcomeScreen` (`src/styles/global.css`)**:
  - Mengubah tata letak `.welcome-container` dan `.welcome-card` dari `align-items: center` horizontal menjadi `flex-direction: column` dengan `min-height: 0` dan `margin-top/bottom: auto`, sehingga bilah judul **HMW PDF Studio** dan area **Tarik & Lepas Dokumen PDF ke Sini** tidak pernah lagi tertutup/terpotong di bagian atas layar laptop (720p / 125%–150% DPI) ketika daftar **Riwayat Dokumen Terakhir** berisi banyak file, serta dapat digulir (*scroll*) secara penuh dari paling atas hingga paling bawah.

## [2.4.0] - 2026-12-14

### Ditambahkan (Ubah Teks PDF Langsung di Tempat & Pengenalan Hyperlink Otomatis)
- **Ubah Teks PDF Langsung (*Direct In-Place PDF Text Editing* — `DirectTextEditLayer.tsx`, `PdfTextLayer.tsx`, & `pdfDirectEditAndLinks.ts`)**:
  - Alat baru **`Ubah Teks`** di bilah `Edit PDF`, *Command Palette (`Ctrl+K`)*, serta tombol cepat 1-klik **`Ubah Teks`** saat memblok teks pada halaman PDF.
  - Klik langsung kalimat atau sel tabel pada PDF untuk langsung mengubah tulisannya di tempat: aplikasi otomatis mencocokkan jenis font (*Helvetica / Times Roman / Courier*), *Bold / Italic*, ukuran huruf (`pt`), serta mengambil sampel warna latar kertas & warna tinta langsung dari piksel kanvas halaman agar menyatu tanpa belang (dilengkapi tombol **Pulihkan Teks Asli** dan penyelarasan baseline presisi saat disimpan di `pdfExporter.ts`).
- **Pengenalan & Klik Link Otomatis (*Smart PDF Hyperlink & Auto-Link Layer* — `PdfLinksLayer.tsx` & `pdfExporter.ts`)**:
  - Mengenali secara otomatis **3 jenis tautan** begitu PDF dibuka: (1) Hyperlink resmi PDF eksternal (`https://`, `http://`, `mailto:`), (2) Tautan Daftar Isi / lompatan halaman internal dokumen, serta (3) **Auto-Detect teks URL & Email** (`https://...`, `www....`, `nama@domain.id`) meskipun ditulis sebagai teks biasa tanpa tag hyperlink.
  - Dilengkapi kartu pratinjau kaca mengambang (*hover preview pill*) anti-*phishing* dengan tombol **Buka** & **Salin Link**, pemblokiran protokol berbahaya (`javascript:`, `file:`, `ms-msdt:`), serta alat baru **Tambah Link Klik (URL / Halaman)** di menu *Sisipkan* yang mengekspor objek `/Annot /Subtype /Link` standar ISO PDF.

## [2.3.1] - 2026-12-12

### Diperkuat (Security Hardening — Sandbox OS, CSP Ketat, Electron Fuses & SHA-256 Auto-Updater)
- **Chromium OS Sandbox Penuh & Lockdown Navigasi/Izin (`electron/main.ts`)**:
  - Mengaktifkan `sandbox: true`, `webSecurity: true`, dan `allowRunningInsecureContent: false` pada jendela utama serta pratinjau cetak, mematikan DevTools pada build produksi (`app.isPackaged`), memblokir `will-navigate` / `will-attach-webview`, serta menolak seluruh permintaan izin perangkat keras/sensor (`setPermissionRequestHandler` → `false`).
  - Memperketat seluruh handler IPC dengan verifikasi pengirim tepercaya (`assertTrustedIpcSender`), otorisasi *path* penulisan PDF anti-penimpaan sembarang file, pencegahan *path traversal* saat ekspor multi-file, dan whitelist protokol eksternal (`https:` / `ms-windows-store:`).
- **Content-Security-Policy (CSP) Produksi Ketat (`vite.config.ts`)**:
  - Menghapus `'unsafe-inline'`, `'unsafe-eval'`, dan koneksi localhost dev dari `script-src`/`connect-src` pada `dist/index.html` produksi (`script-src 'self' 'wasm-unsafe-eval' blob:; object-src 'none'; base-uri 'self'; form-action 'none'`).
- **Verifikasi Integritas Kriptografi `SHA-256` & Anti-TOCTOU pada Auto-Updater (`electron/updateService.ts`, `src/lib/updateHelpers.ts` & `.github/workflows/release.yml`)**:
  - Menghitung & mencocokkan checksum `SHA-256` secara *streaming* terhadap digest GitHub Releases / `SHA256SUMS.txt` saat mengunduh pembaruan, serta memverifikasi ulang hash `SHA-256` tepat sebelum meluncurkan installer.
- **Kunci *Electron Fuses* Anti-Penyalahgunaan Binary (`package.json`)**:
  - Mematikan `runAsNode` (`ELECTRON_RUN_AS_NODE`), `enableNodeOptionsEnvironmentVariable` (`NODE_OPTIONS`), dan `enableNodeCliInspectArguments` (`--inspect`), serta mengaktifkan `enableCookieEncryption`, `enableEmbeddedAsarIntegrityValidation`, dan `onlyLoadAppFromAsar`.

## [2.3.0] - 2026-12-12

### Dioptimalkan (Pemangkasan Ukuran Installer, Disk Footprint & Startup Cold-Boot — Opsi A)
- **Pemangkasan Runtime Electron & Kompresi Solid Maksimum (`package.json` & `scripts/afterPack.cjs`)**:
  - Memangkas 53 berkas bahasa Chromium `locales/*.pak` yang tidak terpakai (menyisakan `id.pak` & `en-US.pak` saja, hemat ~`47.1 MB` di disk) serta kompiler shader WebGPU 3D `dxcompiler.dll` yang tidak digunakan pembaca PDF 2D (hemat ~`24.6 MB` di disk).
  - Mengaktifkan kompresi solid 7-Zip LZMA2 Ultra (`compression: "maximum"` + `nsis.differentialPackage: false`) sehingga ukuran `Setup.exe`, `Portable.exe`, dan `Store.appx` jauh lebih ramping.
- **Deduplikasi Aset `app.asar` & Optimalisasi Ikon UI (`src/lib/pdfLoader.ts` & `src/assets/hmw-icon.png`)**:
  - Menghapus duplikasi bundel `pdf.worker.min.mjs` (`-1.24 MB`), merampingkan ikon UI `hmw-icon.png` ke `128x128` HiDPI (`163 KB` → `19.5 KB`), serta meniadakan penyalinan ganda folder `resources/` di dalam `app.asar`.
- **Code-Splitting Vite 8 & Lazy-Loading 15 Modal (`src/App.tsx` & `vite.config.ts`)**:
  - Memecah ke-15 modal fitur serta pustaka ekspor berat (`@cantoo/pdf-lib`, `docx`, `xlsx`, dan *fallback* browser `tesseract.js`) menggunakan `React.lazy` dan dynamic `import()`, memangkas ukuran bundel JS *startup* utama (`index.js`) dari `1,892.45 KB` menjadi `160.70 KB` (**-91.5%**) untuk waktu *cold-boot* lebih instan.

## [2.2.3] - 2026-12-10

### Diperbarui (Identitas Resmi Partner Center Microsoft Store)
- Memasukkan identitas resmi Microsoft Partner Center **HMW Studios** (`HMWStudios.HMWPDFStudio`, `CN=CBA98690-EA0B-47EC-9B22-2B3F48894DFC`, `HMW Studios`) ke konfigurasi `AppX` sehingga berkas `HMW-PDF-Studio-2.2.3-Store.appx` siap langsung diunggah ke Microsoft Partner Center.

## [2.2.2] - 2026-12-10

### Ditambahkan (Dukungan Paket Resmi Microsoft Store AppX / MSIX)
- **Konfigurasi Paket Microsoft Store (`package.json`, `microsoft-store.json`, & `scripts/package-store.mjs`)**:
  - Target `npm run package:store` menghasilkan paket resmi `HMW-PDF-Studio-*-Store.appx` lengkap dengan 7 aset visual tile bermerek HMW PDF Studio di `resources/appx/`, dukungan bahasa `id-ID` & `en-US`, serta asosiasi otomatis file `.pdf` pada `AppxManifest.xml`.
  - **Kepatuhan Kebijakan Sertifikasi Microsoft Store 10.2.5 (`process.windowsStore`)**: Saat berjalan di dalam kontainer Microsoft Store, aplikasi otomatis menyerahkan mekanisme pembaruan ke Microsoft Store tanpa mengunduh `.exe` eksternal.
  - Panduan langkah demi langkah publikasi gratis ke Partner Center di [MICROSOFT_STORE_GUIDE.md](MICROSOFT_STORE_GUIDE.md).

## [2.2.1] - 2026-12-09

### Ditambahkan (Windows Setup Installer NSIS + Asosiasi File `.pdf`)
- **Windows Setup Installer Resmi (`HMW-PDF-Studio-2.2.1-Setup.exe` — NSIS)**:
  - Wizard instalasi Windows standar (*Pilih folder instalasi*, *Shortcut* Desktop & Start Menu berikon HMW PDF, Uninstaller di *Add/Remove Programs*, serta menjaga riwayat & TTD tersimpan saat *uninstall*/*upgrade*).
  - **Asosiasi File `.pdf` + *Single-Instance Tab Opening***: File `.pdf` dapat dibuka langsung ke **HMW PDF Studio** dari Windows Explorer (*Open with* / *double-click*) dan otomatis terbuka di tab baru pada jendela yang sudah berjalan.
- **Auto-Updater Cerdas (`Setup` vs `Portable`) & GitHub Release Ganda**:
  - Otomatis mengunduh `Setup.exe` bila pengguna menjalankan versi terinstal, atau `Portable.exe` bila menjalankan versi portable, serta GitHub Actions kini melampirkan kedua paket `.exe` sekaligus pada setiap rilis.

## [2.2.0] - 2026-12-09

### Ditambahkan (Notifikasi Pembaruan Otomatis & Update 1-Klik)
- **Pemeriksa & Pemasang Update GitHub Releases (`electron/updateService.ts` & `src/lib/updateHelpers.ts`)**:
  - Memeriksa rilis terbaru secara otomatis di latar belakang saat aplikasi dibuka (tetap hening & normal jika offline) serta manual kapan saja lewat menu **Bantuan → Periksa Pembaruan...**, tombol versi di *Header*, Layar Sambutan, atau **Command Palette (`Ctrl+K`)**.
  - Mengunduh paket **Portable `.exe`** resmi secara *streaming* dengan indikator progres real-time (`%`, MB, kecepatan MB/dtk, tombol Batalkan), validasi host HTTPS GitHub resmi, pengecekan ukuran, dan verifikasi *magic header* PE Windows (`MZ`).
  - **Pasang & Mulai Ulang Otomatis**: Pada mode Portable `.exe`, mengganti file lama secara otomatis setelah aplikasi menutup lalu langsung membuka versi terbaru (menjaga *shortcut* jika file dinamai khusus).
- **Notifikasi Update Mengambang & Dialog Pusat Pembaruan (`UpdateModal.tsx`)**:
  - Kartu notifikasi kaca non-intrusif di pojok kanan bawah plus lencana **`↑ vX.Y.Z`** di *header* bila versi baru tersedia, opsi **Lewati versi ini**, catatan rilis (*Release Notes*) langsung dari GitHub, serta peringatan otomatis jika ada PDF yang belum disimpan.

## [2.1.0] - 2026-12-09

### Diubah & Ditingkatkan (Penyederhanaan UI/UX Opsi A + Ikon Pembeda PDF)
- **Ikon Aplikasi Baru HMW PDF Studio (`resources/icon.ico` & `src/assets/hmw-icon.png`)**:
  - Mempertahankan identitas visual `<H>` **HMW Studios**, dilengkapi lencana pita merah **`PDF`** kontras tinggi di bagian bawah (multi-resolusi `16px–512px`) agar langsung dapat dibedakan dari **New Aptana** di Windows Taskbar & Desktop.
- **Header 1 Baris Bersih & Popover Alat Pro (`TopToolbar.tsx`)**:
  - Meringkas *toolbar* dari 3 baris (~35 tombol) menjadi **1 baris kaca rapi**: **Buka**, **Simpan ▾** (*Simpan Sebagai, Cetak, Riwayat*), **`Edit PDF`**, **`Alat Pro ▾`** (mega-popover 3 kolom berkategori dengan deskripsi 1 baris), **`Cari Fitur (Ctrl+K)`**, **Cari Teks (`Ctrl+F`)**, **Mode Fokus**, **Tema**, dan **Properti**.
- **Bilah Edit Kontekstual (`FloatingEditDock.tsx`)**:
  - Hanya muncul saat pengguna mengklik **`Edit PDF`** dengan alat terkelompok (*Pilih, Geser, Teks, Stabilo, Catatan, Bentuk & Coret ▾, Tutup & Sensor ▾, Sisipkan ▾*) dan tombol **`Selesai`** untuk kembali ke tampilan baca lega.
- **Kapsul Navigasi & Zoom Melayang di Bawah (`FloatingBottomDock.tsx`)**:
  - Memindahkan navigasi halaman (`< 1 / N >`), Zoom (`- 100% +`), *Pas Lebar/Halaman*, *Putar ±90°*, dan *Grid* ke kapsul kaca melayang di bagian bawah kanvas.
- **Command Palette (`CommandPaletteModal.tsx` — `Ctrl+K`), Auto-Hide Properti & Mode Baca Fokus (`Ctrl+Shift+F`)**:
  - Pencarian cepat seluruh 25+ fitur lewat papan ketik (`Ctrl+K`), panel kanan *Properti* otomatis tersembunyi saat membaca (muncul otomatis saat memilih alat edit/anotasi), serta **Mode Baca Fokus** untuk memaksimalkan ruang baca hingga 95% layar.

## [2.0.1] - 2026-12-09

### Ditambahkan & Diperbaiki
- **Blok & Salin Teks Langsung di Halaman PDF (`PdfTextLayer.tsx` & `textSelectionUtils.ts`)**:
  - Menambahkan lapisan seleksi teks interaktif berbasis `pdfjs-dist` v6 `TextLayer` (mendukung rotasi halaman `0° / 90° / 180° / 270°`, spasi kata, dan multi-baris) sehingga teks PDF dapat langsung diblok dengan kursor dan disalin (`Ctrl+C`).
  - **Blok Teks OCR pada PDF Gambar / Scan**: Untuk halaman hasil *scan*/gambar tanpa teks digital, tersedia tombol 1-klik **Aktifkan Blok Teks OCR** di sudut halaman yang merender lapisan kata OCR agar teks pada gambar bisa langsung diblok & disalin.
  - **Floating Selection Quick-Action Toolbar**: Saat teks diblok, muncul kapsul *glassmorphism* mengambang untuk 1-klik **Salin**, **Stabilo** (*Highlight* teks terpilih), atau **Sensor** (*True Redaction* teks terpilih).
  - **Menu Klik-Kanan Native & Perbaikan Pointer-Events**: Menambahkan menu klik-kanan Bahasa Indonesia (**Salin Teks (`Ctrl+C`)**, **Pilih Semua**) di Electron serta memastikan lapisan formulir (`FormFieldsLayer`) tidak menghalangi seleksi teks halaman.

## [2.0.0] - 2026-12-09

### Ditambahkan (Rilis Besar — Full Pro PDF Suite)
1. **Kompres & Optimasi Ukuran PDF (`CompressPdfModal.tsx` & `pdfCompressor.ts`)**:
   - 4 tingkat kompresi lokal (*Seimbang Upload Portal/Email 132 DPI*, *Kualitas Tinggi 180 DPI*, *Ekstra Kecil 96 DPI*, serta *Lossless Object Streams*) dengan perbandingan ukuran sebelum/sesudah & persentase penghematan.
2. **Watermark & Nomor Halaman Otomatis (`WatermarkPageNumModal.tsx` & `pdfWatermarkAndNumbers.ts`)**:
   - Watermark teks maupun logo gambar transparan (diagonal, mendatar, atau berulang pola ubin) dengan pratinjau langsung di layar.
   - Penomoran halaman otomatis (`Halaman 1 dari N`, `1 / N`, `- 1 -`), header/footer kustom, tanggal otomatis, dan opsi lewati sampul (*skip cover*).
3. **Studio Konversi Ekstra (`ConvertSuiteModal.tsx` & `pdfConverters.ts`)**:
   - **PDF ke Microsoft Excel (`.xlsx`)**: Ekstraksi tabel faktur/laporan & pasangan formulir (baik PDF digital maupun *scan* OCR 300 DPI) menjadi kolom angka Excel siap `SUM`.
   - **Gambar (`JPG / PNG / WebP`) ke PDF**: Penggabungan banyak gambar sekaligus menjadi dokumen PDF A4 Potret, A4 Lanskap, atau ukuran asli gambar.
   - **PDF ke Gambar HD (`PNG / JPG` 150 & 300 DPI)**: Ekspor halaman PDF langsung ke folder Windows atau arsip `.zip`.
4. **Searchable OCR PDF (`searchablePdf.ts`)**:
   - Menyuntikkan lapisan teks OCR 300 DPI tak terlihat ke dalam PDF hasil *scan* sehingga teks pada gambar dapat langsung diblok, disalin (`Ctrl+C`), dan dicari instan di pembaca PDF mana pun.
5. **Potong Margin Halaman (*Visual Crop* — `CropPageModal.tsx`) & Cetak Langsung (`Ctrl+P`)**:
   - Pemotongan margin halaman interaktif dengan pratinjau langsung, dukungan rotasi halaman, dan jendela pratinjau cetak Windows terintegrasi.
6. **Pustaka Stempel Bisnis Instan (`StampModal.tsx`), Bentuk Vektor (`Kotak`, `Lingkaran`, `Panah`) & *Sticky Notes***:
   - 8 stempel resmi siap pakai (**LUNAS**, **DISETUJUI**, **DITERIMA**, **RAHASIA**, **DRAFT**, **REVISI**, **URGENT**, **SALINAN RESMI**) lengkap dengan stempel tanggal otomatis, bentuk geometri vektor murni, dan komentar *Sticky Note*.
7. **Sensor Permanen (*True Redaction*) & Pembersih Metadata (`Sanitize`)**:
   - Alat **Sensor** yang membakar piksel & memusnahkan lapisan teks rahasia secara permanen saat disimpan, ditambah penghapus metadata tersembunyi (*Author*, *Creator*, *Producer*, *Timestamps*).
8. **Bandingkan 2 Dokumen PDF (*Split-Screen Compare* — `ComparePdfModal.tsx` & `pdfCompare.ts`)**:
   - Perbandingan 2 dokumen PDF berdampingan (`Ctrl+Shift+C`) dengan *scroll* tersinkronisasi, sorotan merah-koral pada piksel yang berubah, serta daftar baris teks yang ditambah/dihapus.

## [1.3.0] - 2026-12-09

### Diubah & Ditingkatkan
- **Soft Pastel & Ink `#15161b` Glassmorphism Design System**:
  - Kanvas `#fbfcff` dengan 4 lapisan pendaran radial pastel (*peach* `#ffd8c2`, *sky* `#cfe3ff`, *mint* `#d3f5e3`) dan varian `.mesh-band` pada panel utama.
  - Permukaan kaca ganda `.glass` (`rgba(255,255,255,0.55)` + `blur(22px) saturate(140%)`) & `.glass-deep` (`rgba(255,255,255,0.42)` + `blur(28px) saturate(150%)`) berbingkai putih terang 1px, dilengkapi tekstur fotografi `.grain` (`mix-blend-mode: overlay`, `opacity: 0.18`) serta bayangan lembut berwarna `.shadow-soft` & `.shadow-float`.
  - Aksen kontras tunggal tinta gelap `#15161b` pada tombol kapsul utama (`.btn-dark`), alat aktif, lencana logo persegi, dan satu kartu Bento utama (*Buka Dokumen PDF*), dipadukan dengan chip ikon pastel dan sudut ekstra membulat (`rounded-full` pada seluruh tombol/tab/navigasi serta `rounded-[26px–38px]` pada panel/modal).

## [1.2.0] - 2026-12-09

### Diubah & Ditingkatkan
- **Desain Antarmuka Glassmorphism (*Frosted Crystal Glass*)**:
  - Sistem tema **Glassmorphism** penuh untuk **Mode Terang (*Frosted Pearl & Sapphire Glass* — Default)** dan **Mode Gelap (*Smoked Obsidian & Electric Sapphire Glass*)** dengan latar *ambient aurora orbs* halus.
  - Efek kaca buram (`backdrop-filter: blur() saturate()`) beserta kilau tepi spekular (*inner glass rim*) pada bar multi-tab kapsul, toolbar melayang, panel thumbnail & panel properti bundar melayang, kotak pencarian *popover*, layar sambutan (*Welcome Screen*), notifikasi *toast*, serta seluruh dialog modal.
  - Kertas dokumen PDF tetap putih tajam (*opaque*) agar keterbacaan teks & kontras dokumen 100% terjaga.

## [1.1.0] - 2026-12-09

### Ditingkatkan
- **Kualitas OCR HD 300 DPI & Pra-Pemrosesan Gambar Scan (`ocrImagePreprocess.ts`)**:
  - Peningkatan resolusi render OCR otomatis ke **300 DPI penuh** (termasuk deteksi otomatis PDF scanner berukuran piksel mentah) dengan parameter engine `user_defined_dpi` dan `preserve_interword_spaces`.
  - **Auto-Deskew Otomatis (`±6°`)**: Mendeteksi kemiringan halaman hasil scan/foto dan meluruskannya secara otomatis sebelum dipindai Tesseract (serta memetakan ulang kotak sorotan pencarian visual `Ctrl+F`).
  - **Pembersihan Bayangan & Kertas Kuning/Abu-abu Berbasis *Integral Image***: Meratakan bayangan kamera, lipatan, serta bingkai tepi hitam scanner menjadi putih bersih sekaligus menajamkan tepi huruf (*Unsharp Mask* & mode khusus **Pemulihan Scan Buram / Fotokopi Gelap**).
- **Rekonstruksi Tata Letak 2D & Tabel Microsoft Word (`wordLayoutBuilder.ts` & `pdfToWord.ts`)**:
  - Menyusun ulang dokumen `.docx` dari koordinat kotak kata 2D (baik hasil TSV Tesseract OCR maupun lapisan PDF digital).
  - Deteksi otomatis **Tabel Data Bergaris (`<w:tbl>`)**, **Kolom Formulir `Label : Nilai` Tanpa Garis**, **Kop Surat / Judul Rata Tengah**, **Teks Rata Kanan / Justify**, ukuran huruf proporsional, serta pelestarian tanda hubung kata ulang bahasa Indonesia (`undang-undang`, `masing-masing`).
  - Pemfilteran noise simbol tepi scan & perbaikan karakter pipa di dalam kata (`pe|ayanan` → `pelayanan`, `|ndonesia` → `Indonesia`).
- **Panel Pratinjau & Salin Teks OCR Langsung (`ExportWordOcrModal.tsx`)**:
  - Uji hasil OCR halaman aktif lengkap dengan pratinjau citra 300 DPI bersih, lencana persentase keyakinan akurasi, sudut pelurusan miring, dan tombol **Salin Teks** instan.

## [1.0.0] - 2026-12-09

### Ditambahkan
- **Multi-Tab Dokumen PDF**: Membuka banyak file PDF sekaligus dalam tab terpisah (`Ctrl+O`, *drag-and-drop*), berpindah antar tab (`Ctrl+Tab`), membuat tab A4 kosong (`Ctrl+N`), dan menutup tab (`Ctrl+W`) dengan isolasi penuh pada state edit serta riwayat Undo/Redo.
- **Pembaca PDF & Pencarian Canggih + OCR Gambar (`Ctrl+F`)**:
  - Render halaman tajam HiDPI (`pdfjs-dist` v6) dengan *lazy loading*, mode *Pas Lebar*, *Pas Satu Halaman*, Mode Baca Malam, dan **Tema Terang (Default) / Tema Gelap**.
  - Pencarian kata dan frasa yang otomatis memindai halaman PDF berbentuk **gambar / hasil scan** menggunakan **Tesseract OCR Offline (`ind+eng`)**, menyorot kotak posisi kata langsung di atas gambar halaman, menyimpan cache indeks OCR di memori, serta mendukung mode **Toleran Scan (*Fuzzy Match*)**, `Aa`, dan `Kata Utuh`.
- **Manajemen Halaman Lengkap**:
  - **Rotate** (`-90°` / `+90°` per halaman, multi-halaman, atau seluruh halaman).
  - **Hapus & Duplikat Halaman** dengan dukungan **Undo / Redo** hingga 40 langkah.
  - **Drag & Drop Urutan Halaman** melalui sidebar kiri maupun tampilan layar penuh **Kelola Grid Halaman (`Ctrl+G`)**.
  - **Merge (Gabung PDF)** ke awal, akhir, atau setelah halaman aktif (`Ctrl+M`).
  - **Split & Ekstrak Halaman** berdasarkan pilihan halaman, rentang kustom (`1-3, 5, 8-10`), atau pecah otomatis setiap *N* halaman (`Ctrl+Shift+E`).
- **Alat Edit, Anotasi & Formulir Interaktif (AcroForm)**:
  - **Tambah Teks**, **Whiteout**, **Highlight (Stabilo)**, **Coretan Bebas (Freehand)**, **Sisipkan Gambar**, dan **Pad Tanda Tangan** (gambar manual atau ketik kaligrafi dengan pustaka tanda tangan tersimpan).
  - Pengisian kolom **AcroForm** (`Text`, `Textarea`, `Checkbox`, `Radio`, `Dropdown`) dengan pilihan tetap interaktif atau *Flatten Form*.
- **Proteksi & Buka Password PDF (AES-256)**:
  - Membuka dokumen PDF terenkripsi dengan dialog input password interaktif.
  - Mengunci dokumen PDF menggunakan enkripsi **AES-256** / **AES-128** beserta pembatasan hak cetak, salin teks, dan modifikasi, atau menghapus password dari PDF terkunci (`Ctrl+Shift+P`).
- **Konversi PDF ke Microsoft Word (`.docx`) + OCR Offline**:
  - Mengubah PDF digital maupun hasil *scan*/foto menjadi dokumen `.docx` secara **100% offline** (`Ctrl+Shift+W`).
- **Riwayat Dokumen & Timeline Riwayat Edit (`Ctrl+H`)**:
  - Menyimpan hingga 50 riwayat file terakhir lengkap dengan pencarian, **Sematkan Favorit (Pin ⭐)**, buka lokasi di Windows Explorer, serta timeline langkah edit interaktif.
