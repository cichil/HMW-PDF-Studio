# Panduan Publikasi HMW PDF Studio ke Microsoft Store (Gratis)

Dengan menerbitkan **HMW PDF Studio** ke **Microsoft Store**, Microsoft akan **menandatangani aplikasi (*code-sign*) secara otomatis dan gratis**, sehingga **100% lolos Windows 11 Smart App Control & SmartScreen** di semua komputer pengguna.

---

## Langkah 1 — Daftar Akun Developer Individual Gratis (\$0)
1. Buka https://storedeveloper.microsoft.com dan masuk dengan akun Microsoft Anda.
2. Pilih pendaftaran **Individual Developer** (gratis \$0, cukup verifikasi KTP/SIM/Paspor + *selfie*).
3. Setelah masuk ke **Partner Center (Apps and games)**, klik **New product → MSIX or PWA app**, lalu pesan nama aplikasi: **`HMW PDF Studio`**.

---

## Langkah 2 — Salin Identitas Resmi dari Partner Center ke `microsoft-store.json`
1. Di halaman aplikasi Anda di Partner Center, buka menu kiri: **Product management → Product identity**.
2. Anda akan melihat 3 baris nilai resmi dari Microsoft. Salin ketiganya ke dalam file [microsoft-store.json](microsoft-store.json):

```json
{
  "identityName": "12345YourPrefix.HMWPDFStudio",
  "publisher": "CN=XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX",
  "publisherDisplayName": "Nama Publisher Anda di Partner Center",
  "displayName": "HMW PDF Studio"
}
```

> **Penting:** Ketiga nilai (`identityName`, `publisher`, dan `publisherDisplayName`) harus **sama persis karakter-per-karakternya** dengan yang tertera di halaman *Product identity* Partner Center agar file `.appx` langsung diterima saat diunggah.

---

## Langkah 3 — Bangun Paket `.appx` Siap Unggah
Jalankan perintah berikut di terminal proyek `d:\Projects\PDFReader`:

```bash
npm run package:store
```

Hasil paket siap unggah akan tersedia di:
- `release/HMW-PDF-Studio-<versi>-Store.appx`

*(Opsional untuk GitHub Actions: Anda juga dapat menyimpan `MS_STORE_IDENTITY_NAME`, `MS_STORE_PUBLISHER`, dan `MS_STORE_PUBLISHER_DISPLAY_NAME` pada menu **Settings → Secrets and variables → Actions → Variables** di repositori GitHub agar setiap rilis otomatis membangun paket Store dengan identitas resmi Anda).*

---

## Langkah 4 — Unggah Paket & Isi Halaman Store
1. Di Partner Center, buat **New submission**.
2. Buka bagian **Packages**, lalu seret (*drag-and-drop*) file `release/HMW-PDF-Studio-<versi>-Store.appx`.
   - Centang target perangkat: **Windows 10/11 Desktop**.
3. Pada bagian **Properties**:
   - **Category**: *Productivity*
   - **Privacy policy URL**: `https://github.com/cichil/HMW-PDF-Studio/blob/main/PRIVACY.md`
   - Karena aplikasi Electron menggunakan kapabilitas `runFullTrust`, di kotak catatan sertifikasi (*Notes for certification*) isi kalimat singkat berikut:
     > *"HMW PDF Studio is a desktop PDF reader, editor, and offline OCR document converter built with Electron (`runFullTrust`) that reads and saves local `.pdf`, `.docx`, and `.xlsx` files chosen by the user."*
4. Pada bagian **Store listings**, unggah tangkapan layar aplikasi dan deskripsi singkat, lalu klik **Submit to the Store**.
5. Proses peninjauan Microsoft Store biasanya memakan waktu **24–72 jam**. Begitu disetujui, aplikasi Anda memperoleh link resmi Microsoft Store dan dapat di-install di semua laptop Windows 11 tanpa blokir Smart App Control!
