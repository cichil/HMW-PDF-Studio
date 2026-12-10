# Privacy Policy — HMW PDF Studio

**Last updated:** December 2026  
**Project:** HMW PDF Studio (`https://github.com/cichil/HMW-PDF-Studio`)  
**Maintainer:** Hermawan Wiryana (HMW Studios)

## 1. Local & Offline Processing (Zero Document Collection)
**HMW PDF Studio** processes all PDF documents, annotations, passwords/encryption, redactions, comparisons, conversions (Word `.docx`, Excel `.xlsx`, images), and Optical Character Recognition (OCR via local Tesseract data) **100% locally on the user's device**.

- No PDF files, page contents, extracted text, passwords, signatures, or personal data are ever uploaded, transmitted, or shared with HMW Studios or any third-party server.
- No analytics, tracking pixels, crash telemetry, or user profiling services are embedded in the application.

## 2. Network Activity Disclosure (GitHub Releases Update Check)
This program will not transfer any personal or document information to other networked systems. The **only** network requests performed by the application are:
1. **Update Check:** Querying the public GitHub Releases API (`https://api.github.com/repos/cichil/HMW-PDF-Studio/releases`) to check whether a newer version of **HMW PDF Studio** is available.
2. **User-Initiated Update Download:** Downloading the official release installer/executable from GitHub (`https://github.com` / `*.githubusercontent.com`) **only when explicitly triggered by the user** clicking the download button.

Standard HTTP request metadata (such as IP address and User-Agent header) sent during update checks/downloads is handled directly by GitHub in accordance with the [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement). If the device is offline, the application continues to operate normally without network access.

## 3. Local Storage on User Device
To provide convenience features, the application stores the following preferences solely on the user's local machine (`%APPDATA%` / local storage):
- List of recently opened local file paths (clearable at any time inside the app).
- UI theme preference (Light / Dark) and skipped update version preference.
- User-drawn signature templates saved locally by the user (removable at any time).

---

## Ringkasan Bahasa Indonesia
**HMW PDF Studio** memproses seluruh dokumen PDF, OCR, enkripsi password, dan konversi **100% secara lokal (offline)** di komputer pengguna tanpa mengunggah isi dokumen atau telemetri apa pun ke server luar. Satu-satunya koneksi jaringan hanyalah pengecekan versi rilis terbaru ke API publik **GitHub Releases** (`github.com/cichil/HMW-PDF-Studio/releases`) serta pengunduhan pembaruan apabila diminta langsung oleh pengguna.
