# Changelog — HMW PDF Studio

Seluruh perubahan penting pada proyek **HMW PDF Studio** (*by **HMW Studios***) didokumentasikan di file ini.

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
