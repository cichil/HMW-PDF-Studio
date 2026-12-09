# HMW PDF Studio — oleh HMW Studios

Aplikasi desktop Windows (**HMW PDF Studio**, bagian dari **HMW Studios**) berbasis **Electron + React + TypeScript** untuk membaca, memutar, mengedit, mengisi formulir, menghapus halaman, memisahkan (*split*), dan menggabungkan (*merge*) dokumen PDF secara **100% lokal (offline)**.

## Fitur Utama

- **Multi-Tab Dokumen & Riwayat (`Ctrl+H`)**: Buka beberapa file PDF sekaligus dalam tab terpisah (`Ctrl+O`), berpindah cepat antar tab (`Ctrl+Tab`), serta buka **Riwayat Dokumen** kapan saja (mendukung hingga 50 file terakhir, pencarian nama/folder, sematkan favorit/Pin ⭐, buka lokasi di Explorer, dan **Timeline Riwayat Edit** interaktif per dokumen).
- **Pembaca PDF & Pencarian Visual + OCR Gambar (`Ctrl+F`)**: Render tajam HiDPI (`pdfjs-dist`), *lazy loading*, Zoom (`35%`–`350%`, *Pas Lebar*, *Pas Satu Halaman*), serta **Pencarian Canggih** yang mampu menemukan dan menyorot posisi kata secara langsung baik pada **PDF teks digital** maupun **PDF murni berbentuk gambar/scan** (via OCR offline otomatis + mode *Toleran Scan / Fuzzy*, `Aa`, dan *Kata Utuh*).
- **Manajemen Halaman**:
  - **Rotate**: Putar halaman terpilih atau seluruh halaman (`-90°` / `+90°`).
  - **Hapus & Duplikat Halaman**: Hapus satu atau banyak halaman (`Ctrl+Klik` / `Shift+Klik`), dilengkapi **Undo / Redo (`Ctrl+Z` / `Ctrl+Y`)**.
  - **Drag & Drop Urutan Halaman**: Geser urutan halaman di sidebar kiri maupun tampilan **Kelola Grid Halaman (`Ctrl+G`)**.
  - **Merge (Gabung PDF)**: Gabungkan beberapa file PDF ke awal, akhir, atau setelah halaman aktif (`Ctrl+M` atau *drag-and-drop* file PDF ke jendela aplikasi).
  - **Split & Ekstrak Halaman**: Ekstrak halaman terpilih, rentang halaman kustom (mis. `1-3, 5, 8-10`), atau pecah PDF setiap *N* halaman ke satu folder (`Ctrl+Shift+E`).
- **Edit & Anotasi**:
  - **Tambah Teks**: Ketik teks baru multi-baris dengan pilihan font, ukuran, warna, tebal/miring, dan warna latar.
  - **Whiteout**: Kotak penutup untuk menutup teks/elemen lama sebelum ditimpa teks baru.
  - **Highlight (Stabilo)**: Penyorot warna semi-transparan.
  - **Coretan Bebas (Draw)**: Menggambar garis bebas vektor di atas halaman.
  - **Gambar & Tanda Tangan**: Sisipkan gambar (`PNG`/`JPG`/`WebP`) atau buat tanda tangan transparan dari **Pad Tanda Tangan** (gambar manual atau ketik kaligrafi).
- **Isi Formulir PDF (AcroForm)**: Mengisi kolom teks, kotak centang (*checkbox*), tombol radio, dan *dropdown* langsung di atas halaman, dengan pilihan simpan tetap interaktif atau *Flatten Form*.
- **Proteksi & Buka Password PDF (AES-256)**: Buka dokumen PDF yang terkunci password, tambahkan enkripsi password baru (**AES-256** / **AES-128** beserta pembatasan hak cetak, salin teks, dan edit), atau hapus password dari PDF terkunci (`Ctrl+Shift+P`).
- **Konversi PDF ke Microsoft Word (`.docx`) + OCR Offline**: Mengubah PDF digital maupun hasil *scan*/foto menjadi dokumen Word `.docx` yang dapat diedit, lengkap dengan pengenalan karakter optik (**Tesseract OCR**) Bahasa Indonesia & Inggris secara **100% offline** (`Ctrl+Shift+W`).

## Menjalankan & Memaketkan Aplikasi

```bash
# Mode pengembangan (membuka jendela aplikasi desktop Electron)
npm run dev

# Menjalankan pemeriksaan tipe & pengujian otomatis
npm run typecheck
npm test

# Membangun bundle produksi
npm run build

# Memaketkan menjadi file .exe portable Windows (tersimpan di folder release/)
npm run package:win
```
