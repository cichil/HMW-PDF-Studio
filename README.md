# HMW PDF Studio v2.6.0 — oleh HMW Studios

Aplikasi desktop Windows (**HMW PDF Studio**, bagian dari **HMW Studios**) berbasis **Electron + React 19 + TypeScript** dengan antarmuka **Soft Pastel & Ink `#15161b` Glassmorphism** yang ringkas dan modern (Header 1 Baris, *Floating Edit Dock*, Kapsul Navigasi Bawah, *Command Palette* `Ctrl+K`, dan Mode Baca Fokus) untuk membaca, mengedit, mengompresi, melindungi, membandingkan, dan mengonversi dokumen PDF secara **100% lokal (offline)**.

## Fitur Lengkap (Full Pro PDF Suite)

- **Antarmuka Soft Pastel Glassmorphism (Mode Terang & Mode Gelap)**: Kanvas `#fbfcff` *pastel radial mesh* (*peach, sky, mint*), permukaan kaca buram `.glass` & `.glass-deep` dengan tekstur `.grain`, serta kontrol kapsul `rounded-full` beraksen tinta `#15161b`.
- **Multi-Tab Dokumen, Auto-Restore Sesi & Riwayat (`Ctrl+H`)**: Buka banyak PDF sekaligus dalam tab terpisah (`Ctrl+O`), pulihkan tab & halaman terakhir otomatis saat aplikasi dibuka kembali (*Auto-Restore Session*), sematkan file favorit (Pin ⭐), serta akses **Timeline Riwayat Edit** interaktif.
- **Pembaca PDF HiDPI, Blok & Salin Teks (`Ctrl+C` / Klik Kanan), Cetak (`Ctrl+P`) & Pencarian Visual + OCR (`Ctrl+F`)**:
  - Blok & salin teks langsung di atas halaman PDF digital maupun halaman hasil *scan*/gambar (1-klik **Aktifkan Blok Teks OCR**), lengkap dengan *floating quick-action bar* (**Salin**, **Stabilo**, **Sensor**, **Ubah Teks**).
  - Menemukan & menyorot posisi kata baik pada **PDF digital** maupun **PDF hasil scan/gambar** (240 DPI Auto-Deskew OCR + *Fuzzy Match*).
- **Manajemen Halaman, Merge, Split, Visual Crop & Editor Daftar Isi (`/Outlines`)**:
  - Putar (`±90°`), hapus, duplikat, *drag-and-drop* urutan halaman & tampilan penuh **Kelola Grid Halaman (`Ctrl+G`)**.
  - **Gabung PDF (`Ctrl+M`)**, **Split & Ekstrak Halaman (`Ctrl+Shift+E`)**, **Potong Margin Halaman (*Visual Crop*)**, serta **Editor Daftar Isi (Bookmark PDF)** interaktif yang tersimpan ke struktur `/Outlines` standar ISO PDF.
- **Kompres & Optimasi Ukuran PDF**: 4 preset kompresi lokal (*Seimbang Upload Portal/Email*, *Kualitas Tinggi*, *Ekstra Kecil*, dan *Lossless Object Streams*).
- **Watermark & Nomor Halaman Otomatis**: Watermark teks maupun logo transparan (tengah atau pola ubin) serta penomoran halaman otomatis (`Halaman 1 dari N`), header/footer, tanggal otomatis, dan *skip cover*.
- **Ubah Teks PDF Langsung (*In-Place Edit*) & Office Intelligence (Rapat Daring, Kalender `.ics`, QR Scanner, WhatsApp & Angka Faktur)**:
  - Klik langsung kalimat/sel tabel PDF lewat alat **`Ubah Teks`** untuk mengganti tulisan asli PDF di tempat dengan pencocokan font, ukuran `pt`, dan warna kertas otomatis.
  - Mengenali seluruh hyperlink PDF, URL/email teks biasa, serta undangan **Zoom, Google Meet, & Microsoft Teams** lengkap dengan `Meeting ID`, `Passcode` (auto-salin saat gabung), dan ekspor jadwal *Nota Dinas* ke **Kalender `.ics` / Google Calendar**.
  - **Pemindai QR Code Otomatis di Dalam PDF** (langsung buka/salin QR TTE & lampiran tanpa HP) + **Pembuat Stempel QR Code 600 DPI Offline**, serta aksi 1-klik **Chat WhatsApp (`wa.me`)**, **Salin Angka Rupiah Bersih**, dan **Salin Nomor Rekening/VA**.
- **Alat Edit, Isi Cepat Formulir (`✓ / ✗ / ● / Tanggal`), Stempel Bisnis, *Sticky Notes* & AcroForm**:
  - Tambah Teks, Whiteout, Highlight, Coretan Bebas, **Kotak**, **Lingkaran**, **Panah Penunjuk**, **Catatan Komentar (*Sticky Note*)**, Gambar, **Pad Tanda Tangan**, menu **Isi Cepat Formulir** (*Centang `✓`, Silang `✗`, Titik `●`, Tanggal Hari Ini*), serta **8 Stempel Bisnis Instan** (**LUNAS**, **DISETUJUI**, **DITERIMA**, **RAHASIA**, **DRAFT**, **REVISI**, **URGENT**, **SALINAN RESMI**).
  - Pengisian **AcroForm** interaktif dengan opsi *Flatten Form*, ditambah **Ekstrak Semua Gambar Asli dari PDF** resolusi penuh.
- **Sensor Permanen (*True Redaction*), Pembersih Metadata & Enkripsi AES-256**:
  - Alat **Sensor** yang membakar piksel & memusnahkan teks sensitif secara permanen saat disimpan, penghapus metadata tersembunyi (*Sanitize*), serta kunci/buka password **AES-256 (`Ctrl+Shift+P`)**.
- **Studio Konversi Offline & Searchable OCR PDF 300 DPI**:
  - **PDF ke Microsoft Word (`.docx`)** (`Ctrl+Shift+W`) — OCR HD 300 DPI + *Auto-Deskew* + *Shadow Removal* + Rekonstruksi Tabel 2D & Pratinjau Salin Teks.
  - **PDF ke Microsoft Excel (`.xlsx`)** — Ekstraksi tabel digital maupun scan OCR menjadi angka Excel siap `SUM`.
  - **Gambar (`JPG / PNG / WebP`) ke PDF** & **PDF ke Gambar HD (150 / 300 DPI & ZIP)**.
  - **Searchable OCR PDF** — Menyuntikkan lapisan teks OCR tak terlihat agar PDF hasil scan bisa langsung diblok & *copy-paste*.
- **Bandingkan 2 Dokumen PDF (*Split-Screen Compare* `Ctrl+Shift+C`)**: Perbandingan halaman berdampingan dengan *scroll* tersinkronisasi, sorotan piksel merah-koral pada area berubah, dan selisih baris teks.

## Menjalankan & Memaketkan Aplikasi

```bash
npm run dev          # Mode pengembangan Electron
npm run typecheck    # Pemeriksaan tipe TypeScript
npm test             # Menjalankan 37 pengujian otomatis (Vitest)
npm run build        # Membangun bundle produksi
npm run package:win    # Memaketkan Windows Setup Installer (.exe) + Portable (.exe) di folder release/
npm run package:store  # Memaketkan paket Microsoft Store (.appx / MSIX) siap unggah ke Partner Center
```

## Download / Unduh Rilis Resmi (Windows x64)

Seluruh paket installer resmi dibangun secara otomatis melalui **GitHub Actions** dari kode sumber publik di repositori ini:
- **Halaman Unduhan Terbaru (Setup Installer & Portable `.exe`)**: https://github.com/cichil/HMW-PDF-Studio/releases

## Build Transparency & Distribution

- **Microsoft Store (Signed Official Release):** Distributed and automatically signed for Windows 10/11 via **Microsoft Store** under publisher **HMW Studios** (`HMWStudios.HMWPDFStudio`).
- **GitHub Releases (Reproducible CI/CD):** All standalone Setup and Portable binaries are built reproducibly via [GitHub Actions](.github/workflows/release.yml) directly from tagged commits by [Hermawan Wiryana (`@cichil`)](https://github.com/cichil).

## Privacy Policy & License

- **Privacy Policy:** [PRIVACY.md](PRIVACY.md) — HMW PDF Studio processes all PDFs and OCR **100% locally offline** and does not collect telemetry or user documents. Only public GitHub Releases are queried to check for application updates.
- **License:** Open-source under the OSI-approved [MIT License](LICENSE).
