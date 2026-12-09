# Changelog — HMW PDF Studio

Seluruh perubahan penting pada proyek **HMW PDF Studio** (*by **HMW Studios***) didokumentasikan di file ini.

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
