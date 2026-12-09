import React, { useRef, useState } from 'react';
import {
  FileSpreadsheet,
  FolderPlus,
  Image as ImageIcon,
  ImagePlus,
  ScanSearch,
  Trash2,
  X,
} from 'lucide-react';
import { useDocumentStore, type ConvertSuiteTab } from '@/store/useDocumentStore';
import {
  bundleFilesIntoZip,
  convertImagesToPdfBytes,
  convertVirtualPagesToExcelXlsx,
  exportPdfPagesToHdImages,
  type ImageToPdfPageLayout,
  type InputImageForPdf,
} from '@/lib/pdfConverters';
import { buildSearchableOcrPdf } from '@/lib/searchablePdf';
import { loadPdfSourceFromBytes } from '@/lib/pdfLoader';

function triggerBrowserDownload(bytes: Uint8Array, fileName: string, mime: string) {
  const blob = new Blob([bytes.slice()], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const ConvertSuiteModal: React.FC = () => {
  const open = useDocumentStore((s) => s.convertSuiteModalOpen);
  const setOpen = useDocumentStore((s) => s.setConvertSuiteModalOpen);
  const activeTab = useDocumentStore((s) => s.convertSuiteTab);
  const openConvertSuiteModal = useDocumentStore((s) => s.openConvertSuiteModal);

  const pages = useDocumentStore((s) => s.pages);
  const sources = useDocumentStore((s) => s.sources);
  const selectedPageIds = useDocumentStore((s) => s.selectedPageIds);
  const documentName = useDocumentStore((s) => s.documentName);
  const flattenFormsOnSave = useDocumentStore((s) => s.flattenFormsOnSave);
  const securityConfig = useDocumentStore((s) => s.securityConfig);
  const watermarkConfig = useDocumentStore((s) => s.watermarkConfig);
  const pageNumberConfig = useDocumentStore((s) => s.pageNumberConfig);
  const openDocumentsInTabs = useDocumentStore((s) => s.openDocumentsInTabs);
  const showToast = useDocumentStore((s) => s.showToast);

  // Excel Options
  const [excelMode, setExcelMode] = useState<'auto' | 'ocr-all' | 'digital-only'>('auto');
  const [ocrLang, setOcrLang] = useState<'ind+eng' | 'ind' | 'eng'>('ind+eng');
  const [sheetMode, setSheetMode] = useState<'combined' | 'per-page'>('combined');

  // Images -> PDF Options
  const [pickedImages, setPickedImages] = useState<InputImageForPdf[]>([]);
  const [imgPageLayout, setImgPageLayout] = useState<ImageToPdfPageLayout>('a4-portrait');
  const browserImgInputRef = useRef<HTMLInputElement | null>(null);

  // PDF -> Images HD Options
  const [exportImgFormat, setExportImgFormat] = useState<'png' | 'jpeg'>('png');
  const [exportImgDpi, setExportImgDpi] = useState<150 | 300>(300);
  const [exportScope, setExportScope] = useState<'all' | 'selected'>('all');

  // Searchable PDF Options
  const [searchableMode, setSearchableMode] = useState<'auto' | 'force-all'>('auto');
  const [replaceCleanedImg, setReplaceCleanedImg] = useState(false);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ percent: number; label: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  if (!open) return null;

  const hasPdfOpen = pages.length > 0;
  const effectiveTab: ConvertSuiteTab = !hasPdfOpen ? 'img2pdf' : activeTab;
  const baseName = documentName.replace(/\.pdf$/i, '') || 'Dokumen';

  const handleClose = () => {
    if (busy) {
      abortRef.current?.abort();
      setBusy(false);
      setProgress(null);
      return;
    }
    setOpen(false);
  };

  const handlePickImages = async () => {
    if (window.electronAPI) {
      const imgs = await window.electronAPI.openMultiImagesDialog();
      if (imgs.length > 0) {
        setPickedImages((prev) => [
          ...prev,
          ...imgs.map((i) => ({
            fileName: i.fileName,
            dataUrl: i.dataUrl,
            mimeType: i.mimeType,
          })),
        ]);
      }
    } else {
      browserImgInputRef.current?.click();
    }
  };

  const handleRunExcel = async () => {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    try {
      const targetPages =
        exportScope === 'selected' && selectedPageIds.length > 0
          ? pages.filter((p) => selectedPageIds.includes(p.id))
          : pages;

      const { xlsxBytes, tablesCount, ocrPagesCount } = await convertVirtualPagesToExcelXlsx({
        pages: targetPages,
        mode: excelMode,
        lang: ocrLang,
        sheetMode,
        signal: ctrl.signal,
        onProgress: (p) => setProgress({ percent: p.percent, label: p.label }),
      });

      const outName = `${baseName}.xlsx`;
      if (window.electronAPI) {
        const res = await window.electronAPI.saveXlsxFile({
          bytes: xlsxBytes,
          defaultPath: outName,
        });
        if (!res.saved) return;
        showToast(
          `Disimpan ke ${res.fileName} (${tablesCount} tabel, ${ocrPagesCount} hal OCR).`,
          'success'
        );
      } else {
        triggerBrowserDownload(
          xlsxBytes,
          outName,
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        showToast(`Mengunduh ${outName} (${tablesCount} tabel).`, 'success');
      }
      setOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengonversi PDF ke Excel.';
      showToast(msg, msg.includes('dibatalkan') ? 'info' : 'error');
    } finally {
      setBusy(false);
      setProgress(null);
      abortRef.current = null;
    }
  };

  const handleRunImg2Pdf = async () => {
    if (pickedImages.length === 0) {
      showToast('Pilih minimal 1 gambar terlebih dahulu.', 'error');
      return;
    }
    setBusy(true);
    setProgress({ percent: 35, label: `Menyusun ${pickedImages.length} gambar menjadi PDF...` });
    try {
      const pdfBytes = await convertImagesToPdfBytes({
        images: pickedImages,
        pageLayout: imgPageLayout,
      });
      const outName =
        pickedImages.length === 1
          ? `${pickedImages[0].fileName.replace(/\.[^.]+$/, '')}.pdf`
          : `Gabungan-${pickedImages.length}-Gambar.pdf`;
      const loaded = await loadPdfSourceFromBytes({
        fileName: outName,
        bytes: pdfBytes,
      });
      openDocumentsInTabs([loaded]);
      showToast(
        `Berhasil membuat ${outName} (${pickedImages.length} halaman) di tab baru!`,
        'success'
      );
      setPickedImages([]);
      setOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat PDF dari gambar.', 'error');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const handleRunPdf2Img = async () => {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    try {
      const targetPages =
        exportScope === 'selected' && selectedPageIds.length > 0
          ? pages.filter((p) => selectedPageIds.includes(p.id))
          : pages;

      const files = await exportPdfPagesToHdImages({
        pages: targetPages,
        sources,
        format: exportImgFormat,
        dpi: exportImgDpi,
        baseFileName: baseName,
        signal: ctrl.signal,
        exportOptions: {
          flattenForms: flattenFormsOnSave,
          watermark: watermarkConfig,
          pageNumbers: pageNumberConfig,
        },
        onProgress: (p) => setProgress({ percent: p.percent, label: p.label }),
      });

      if (window.electronAPI) {
        const res = await window.electronAPI.saveBinaryFilesToFolder({
          files,
          title: `Pilih Folder Penyimpanan ${files.length} Gambar (${exportImgDpi} DPI)`,
        });
        if (!res.saved) return;
        showToast(
          `Berhasil mengekspor ${res.count} gambar (${exportImgDpi} DPI) ke ${res.folderPath}`,
          'success'
        );
      } else {
        const zipBytes = bundleFilesIntoZip(files);
        triggerBrowserDownload(zipBytes, `${baseName}-Gambar-${exportImgDpi}DPI.zip`, 'application/zip');
        showToast(`Mengunduh arsip ZIP (${files.length} gambar).`, 'success');
      }
      setOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengekspor gambar halaman.';
      showToast(msg, msg.includes('dibatalkan') ? 'info' : 'error');
    } finally {
      setBusy(false);
      setProgress(null);
      abortRef.current = null;
    }
  };

  const handleRunSearchablePdf = async (action: 'save' | 'new-tab') => {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    try {
      const res = await buildSearchableOcrPdf(pages, sources, {
        lang: ocrLang,
        mode: searchableMode,
        replaceWithEnhancedImage: replaceCleanedImg,
        signal: ctrl.signal,
        exportOptions: {
          flattenForms: flattenFormsOnSave,
          security: action === 'save' ? securityConfig : undefined,
          watermark: watermarkConfig,
          pageNumbers: pageNumberConfig,
        },
        onProgress: (p) => setProgress({ percent: p.percent, label: p.label }),
      });

      const outName = `${baseName}-Searchable-OCR.pdf`;
      if (action === 'new-tab') {
        const loaded = await loadPdfSourceFromBytes({
          fileName: outName,
          bytes: res.bytes,
        });
        openDocumentsInTabs([loaded]);
        showToast(
          `Searchable PDF dibuka di tab baru (${res.totalWordsInjected} kata OCR disuntikkan).`,
          'success'
        );
        setOpen(false);
      } else if (window.electronAPI) {
        const saved = await window.electronAPI.savePdfFile({
          bytes: res.bytes,
          defaultPath: outName,
          forceDialog: true,
        });
        if (saved.saved) {
          showToast(
            `Disimpan ke ${saved.fileName} (${res.ocrInjectedPages} hal OCR, ${res.totalWordsInjected} kata bisa disalin).`,
            'success'
          );
          setOpen(false);
        }
      } else {
        triggerBrowserDownload(res.bytes, outName, 'application/pdf');
        setOpen(false);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat Searchable PDF.';
      showToast(msg, msg.includes('dibatalkan') ? 'info' : 'error');
    } finally {
      setBusy(false);
      setProgress(null);
      abortRef.current = null;
    }
  };

  return (
    <div className="modal-overlay" onClick={() => !busy && handleClose()}>
      <div className="modal-card" style={{ maxWidth: 660 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ fontSize: 16, fontWeight: 800 }}>
            Studio Konversi Ekstra (Excel, Gambar &amp; Searchable OCR PDF)
          </h3>
          <button type="button" className="mini-icon-btn" disabled={busy} onClick={handleClose}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          <input
            ref={browserImgInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              const list = Array.from(e.target.files ?? []);
              e.target.value = '';
              list.forEach((f) => {
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === 'string') {
                    setPickedImages((prev) => [
                      ...prev,
                      { fileName: f.name, dataUrl: reader.result as string, mimeType: f.type },
                    ]);
                  }
                };
                reader.readAsDataURL(f);
              });
            }}
          />

          {/* 4 Tab Konversi */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={!hasPdfOpen || busy}
              className={`tb-btn ${effectiveTab === 'excel' ? 'active' : ''}`}
              onClick={() => openConvertSuiteModal('excel')}
            >
              <FileSpreadsheet size={14} />
              <span>PDF &rarr; Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              disabled={busy}
              className={`tb-btn ${effectiveTab === 'img2pdf' ? 'active' : ''}`}
              onClick={() => openConvertSuiteModal('img2pdf')}
            >
              <ImagePlus size={14} />
              <span>Gambar &rarr; PDF</span>
            </button>

            <button
              type="button"
              disabled={!hasPdfOpen || busy}
              className={`tb-btn ${effectiveTab === 'pdf2img' ? 'active' : ''}`}
              onClick={() => openConvertSuiteModal('pdf2img')}
            >
              <ImageIcon size={14} />
              <span>PDF &rarr; Gambar HD</span>
            </button>

            <button
              type="button"
              disabled={!hasPdfOpen || busy}
              className={`tb-btn ${effectiveTab === 'searchable' ? 'active' : ''}`}
              onClick={() => openConvertSuiteModal('searchable')}
            >
              <ScanSearch size={14} />
              <span>Searchable OCR PDF</span>
            </button>
          </div>

          {effectiveTab === 'excel' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Mengekstrak tabel faktur, laporan keuangan, dan pasangan formulir menjadi kolom
                Microsoft Excel (`.xlsx`) siap dihitung (`SUM`).
              </p>

              <div className="prop-row">
                <span className="prop-label">Metode Deteksi Tabel:</span>
                <select
                  className="prop-select"
                  disabled={busy}
                  value={excelMode}
                  onChange={(e) =>
                    setExcelMode(e.target.value as 'auto' | 'ocr-all' | 'digital-only')
                  }
                >
                  <option value="auto">Otomatis (Teks Digital + OCR 300 DPI untuk Scan)</option>
                  <option value="ocr-all">Paksa OCR 300 DPI di Semua Halaman</option>
                  <option value="digital-only">Teks Digital Cepat Saja</option>
                </select>
              </div>

              <div className="prop-row">
                <span className="prop-label">Susunan Worksheet Excel:</span>
                <select
                  className="prop-select"
                  disabled={busy}
                  value={sheetMode}
                  onChange={(e) => setSheetMode(e.target.value as 'combined' | 'per-page')}
                >
                  <option value="combined">Gabung Semua Halaman ke 1 Sheet Utuh</option>
                  <option value="per-page">Pisahkan 1 Sheet per Halaman PDF</option>
                </select>
              </div>

              <div className="prop-row">
                <span className="prop-label">Bahasa OCR Offline:</span>
                <select
                  className="prop-select"
                  disabled={busy}
                  value={ocrLang}
                  onChange={(e) => setOcrLang(e.target.value as 'ind+eng' | 'ind' | 'eng')}
                >
                  <option value="ind+eng">Bahasa Indonesia + Inggris</option>
                  <option value="ind">Bahasa Indonesia</option>
                  <option value="eng">Bahasa Inggris</option>
                </select>
              </div>
            </div>
          )}

          {effectiveTab === 'img2pdf' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              <div className="prop-row">
                <span className="prop-label" style={{ fontWeight: 700 }}>
                  Daftar Gambar ({pickedImages.length} dipilih):
                </span>
                <button
                  type="button"
                  className="tb-btn primary"
                  disabled={busy}
                  onClick={handlePickImages}
                >
                  <ImagePlus size={14} />
                  <span>Tambah Foto / Gambar (JPG, PNG, WebP)...</span>
                </button>
              </div>

              {pickedImages.length > 0 ? (
                <div
                  style={{
                    maxHeight: 190,
                    overflowY: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    padding: 8,
                    borderRadius: 18,
                    background: 'var(--bg-panel)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  {pickedImages.map((img, idx) => (
                    <div
                      key={`${img.fileName}-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '6px 10px',
                        borderRadius: 12,
                        background: 'var(--bg-panel-strong)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <img
                          src={img.dataUrl}
                          alt={img.fileName}
                          style={{
                            width: 34,
                            height: 34,
                            objectFit: 'cover',
                            borderRadius: 6,
                          }}
                        />
                        <span style={{ fontSize: 12, fontWeight: 600 }}>
                          {idx + 1}. {img.fileName}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="mini-icon-btn danger"
                        onClick={() =>
                          setPickedImages((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  onClick={handlePickImages}
                  style={{
                    padding: 24,
                    borderRadius: 22,
                    border: '1.5px dashed var(--border-strong)',
                    textAlign: 'center',
                    cursor: 'pointer',
                    color: 'var(--text-secondary)',
                  }}
                >
                  Klik di sini untuk memilih foto dokumen, KTP, kwitansi, atau tangkapan layar yang
                  ingin dijadikan 1 file PDF.
                </div>
              )}

              <div className="prop-row">
                <span className="prop-label">Ukuran Kertas PDF:</span>
                <select
                  className="prop-select"
                  disabled={busy}
                  value={imgPageLayout}
                  onChange={(e) => setImgPageLayout(e.target.value as ImageToPdfPageLayout)}
                >
                  <option value="a4-portrait">A4 Potret Standar (Dengan Margin Rapi)</option>
                  <option value="a4-landscape">A4 Lanskap / Mendatar</option>
                  <option value="fit-image">Pas Mengikuti Ukuran Asli Tiap Gambar</option>
                </select>
              </div>
            </div>
          )}

          {effectiveTab === 'pdf2img' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              <div className="prop-row">
                <span className="prop-label">Format File Gambar:</span>
                <select
                  className="prop-select"
                  disabled={busy}
                  value={exportImgFormat}
                  onChange={(e) => setExportImgFormat(e.target.value as 'png' | 'jpeg')}
                >
                  <option value="png">PNG Tanpa Kompresi (Sangat Tajam untuk Teks)</option>
                  <option value="jpeg">JPG Kualitas Tinggi (Ukuran File Lebih Hemat)</option>
                </select>
              </div>

              <div className="prop-row">
                <span className="prop-label">Resolusi Gambar:</span>
                <select
                  className="prop-select"
                  disabled={busy}
                  value={exportImgDpi}
                  onChange={(e) => setExportImgDpi(Number(e.target.value) as 150 | 300)}
                >
                  <option value={300}>300 DPI — Kualitas Cetak HD</option>
                  <option value={150}>150 DPI — Standar Presentasi &amp; Web</option>
                </select>
              </div>

              <div className="prop-row">
                <span className="prop-label">Cakupan Halaman:</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className={`tb-btn ${exportScope === 'all' ? 'active' : ''}`}
                    onClick={() => setExportScope('all')}
                  >
                    Semua ({pages.length})
                  </button>
                  <button
                    type="button"
                    disabled={selectedPageIds.length === 0}
                    className={`tb-btn ${exportScope === 'selected' ? 'active' : ''}`}
                    onClick={() => setExportScope('selected')}
                  >
                    Terpilih ({selectedPageIds.length})
                  </button>
                </div>
              </div>
            </div>
          )}

          {effectiveTab === 'searchable' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Menyuntikkan lapisan teks OCR 300 DPI tak terlihat ke dalam PDF hasil *scan*
                sehingga seluruh teks gambar bisa langsung **diblok, di-copy-paste (`Ctrl+C`)**, dan
                dicari instan di pembaca PDF mana pun.
              </p>

              <div className="prop-row">
                <span className="prop-label">Mode Pemindaian:</span>
                <select
                  className="prop-select"
                  disabled={busy}
                  value={searchableMode}
                  onChange={(e) => setSearchableMode(e.target.value as 'auto' | 'force-all')}
                >
                  <option value="auto">Otomatis (Hanya Halaman Gambar / Tanpa Teks Digital)</option>
                  <option value="force-all">Paksa OCR di Seluruh Halaman</option>
                </select>
              </div>

              <div className="prop-row">
                <span className="prop-label">Bahasa OCR Offline:</span>
                <select
                  className="prop-select"
                  disabled={busy}
                  value={ocrLang}
                  onChange={(e) => setOcrLang(e.target.value as 'ind+eng' | 'ind' | 'eng')}
                >
                  <option value="ind+eng">Bahasa Indonesia + Inggris</option>
                  <option value="ind">Bahasa Indonesia</option>
                  <option value="eng">Bahasa Inggris</option>
                </select>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={replaceCleanedImg}
                  onChange={(e) => setReplaceCleanedImg(e.target.checked)}
                />
                <span>
                  Sekaligus ganti gambar halaman dengan citra scan bersih putih &amp; lurus
                  (Auto-Deskew)
                </span>
              </label>
            </div>
          )}

          {progress && (
            <div
              style={{
                padding: 12,
                borderRadius: 18,
                background: 'var(--bg-panel)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ fontWeight: 700 }}>{progress.label}</span>
                <span>{progress.percent}%</span>
              </div>
              <div
                style={{
                  height: 8,
                  borderRadius: 9999,
                  background: 'rgba(21,22,27,0.1)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${progress.percent}%`,
                    height: '100%',
                    background: '#15161b',
                  }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="tb-btn" onClick={handleClose}>
            {busy ? 'Batalkan' : 'Tutup'}
          </button>

          {effectiveTab === 'excel' && (
            <button type="button" className="tb-btn primary" disabled={busy} onClick={handleRunExcel}>
              <FileSpreadsheet size={14} />
              <span>Ekspor ke Excel (.xlsx)</span>
            </button>
          )}

          {effectiveTab === 'img2pdf' && (
            <button
              type="button"
              className="tb-btn primary"
              disabled={busy || pickedImages.length === 0}
              onClick={handleRunImg2Pdf}
            >
              <FolderPlus size={14} />
              <span>Buat PDF &amp; Buka di Tab Baru</span>
            </button>
          )}

          {effectiveTab === 'pdf2img' && (
            <button
              type="button"
              className="tb-btn primary"
              disabled={busy}
              onClick={handleRunPdf2Img}
            >
              <ImageIcon size={14} />
              <span>Ekspor Gambar HD ({exportImgDpi} DPI)</span>
            </button>
          )}

          {effectiveTab === 'searchable' && (
            <>
              <button
                type="button"
                className="tb-btn"
                style={{ border: '1px solid var(--border-strong)' }}
                disabled={busy}
                onClick={() => void handleRunSearchablePdf('new-tab')}
              >
                <FolderPlus size={14} />
                <span>Buka di Tab Baru</span>
              </button>
              <button
                type="button"
                className="tb-btn primary"
                disabled={busy}
                onClick={() => void handleRunSearchablePdf('save')}
              >
                <ScanSearch size={14} />
                <span>Simpan Searchable PDF</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
