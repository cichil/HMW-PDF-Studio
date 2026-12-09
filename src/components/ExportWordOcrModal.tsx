import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Eye, FileOutput, RefreshCw, ScanText, Sparkles, X } from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import type { OcrEnhancePreset } from '@/lib/ocrImagePreprocess';
import {
  convertVirtualPagesToWordDocx,
  previewSinglePageOcr,
  type ConvertToWordProgress,
  type SinglePageOcrPreviewResult,
  type WordOcrLanguage,
  type WordOcrMode,
} from '@/lib/pdfToWord';

function triggerDocxDownload(bytes: Uint8Array, fileName: string) {
  const blob = new Blob([bytes.slice()], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.toLowerCase().endsWith('.docx') ? fileName : `${fileName}.docx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const ExportWordOcrModal: React.FC = () => {
  const open = useDocumentStore((s) => s.wordOcrModalOpen);
  const setOpen = useDocumentStore((s) => s.setWordOcrModalOpen);
  const pages = useDocumentStore((s) => s.pages);
  const activePageId = useDocumentStore((s) => s.activePageId);
  const selectedPageIds = useDocumentStore((s) => s.selectedPageIds);
  const documentName = useDocumentStore((s) => s.documentName);
  const showToast = useDocumentStore((s) => s.showToast);

  const [mode, setMode] = useState<WordOcrMode>('auto');
  const [lang, setLang] = useState<WordOcrLanguage>('ind+eng');
  const [enhancePreset, setEnhancePreset] = useState<OcrEnhancePreset>('auto-enhance');
  const [preserveLayout, setPreserveLayout] = useState(true);
  const [pageScope, setPageScope] = useState<'all' | 'selected'>('all');
  const [includeEdits, setIncludeEdits] = useState(true);
  const [includePageImages, setIncludePageImages] = useState(false);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ConvertToWordProgress | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewResult, setPreviewResult] = useState<SinglePageOcrPreviewResult | null>(null);
  const [previewEditedText, setPreviewEditedText] = useState('');
  const [copied, setCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  // Reset pratinjau saat modal dibuka ulang atau halaman aktif berganti
  useEffect(() => {
    if (!open) {
      setPreviewResult(null);
      setPreviewEditedText('');
      setCopied(false);
    }
  }, [open, activePageId]);

  if (!open || pages.length === 0) return null;

  const activeIdx = Math.max(
    0,
    pages.findIndex((p) => p.id === activePageId)
  );
  const activePage = pages[activeIdx] ?? pages[0];
  const activePageNum = activeIdx + 1;

  const baseName = documentName.replace(/\.pdf$/i, '') || 'Dokumen';

  const handleCloseOrCancel = () => {
    if (busy) {
      abortRef.current?.abort();
      setBusy(false);
      setProgress(null);
      return;
    }
    setOpen(false);
  };

  const handleRunPreview = async () => {
    if (!activePage || busy || previewLoading) return;
    setPreviewLoading(true);
    setCopied(false);
    try {
      const res = await previewSinglePageOcr(activePage, {
        lang,
        enhancePreset,
        preserveLayout,
        includeUserTextAnnotations: includeEdits,
      });
      setPreviewResult(res);
      setPreviewEditedText(res.formattedText);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat pratinjau OCR.';
      showToast(msg, 'error');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleCopyPreviewText = async () => {
    if (!previewEditedText.trim()) return;
    try {
      await navigator.clipboard.writeText(previewEditedText);
      setCopied(true);
      showToast('Teks hasil OCR disalin ke clipboard.', 'success');
      setTimeout(() => setCopied(false), 2200);
    } catch {
      showToast('Gagal menyalin teks ke clipboard.', 'error');
    }
  };

  const handleConvert = async () => {
    const targetPages =
      pageScope === 'selected'
        ? pages.filter((p) => selectedPageIds.includes(p.id))
        : pages;

    if (targetPages.length === 0) {
      showToast('Pilih minimal 1 halaman terlebih dahulu.', 'error');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setProgress({
      currentPage: 1,
      totalPages: targetPages.length,
      percent: 2,
      stageLabel: 'Menyiapkan engine OCR 300 DPI & rekonstruksi tata letak Word...',
    });

    try {
      const { docxBytes, ocrPagesCount, digitalPagesCount } =
        await convertVirtualPagesToWordDocx(targetPages, {
          mode,
          lang,
          enhancePreset,
          preserveLayout,
          includeUserTextAnnotations: includeEdits,
          includePageImages,
          documentTitle: baseName,
          signal: controller.signal,
          onProgress: (p) => setProgress(p),
        });

      const suggestedFileName = `${baseName}.docx`;

      if (window.electronAPI) {
        const res = await window.electronAPI.saveDocxFile({
          bytes: docxBytes,
          defaultPath: suggestedFileName,
        });
        if (!res.saved) {
          setBusy(false);
          setProgress(null);
          return;
        }
        showToast(
          `Berhasil menyimpan ${res.fileName} (${digitalPagesCount} hal teks, ${ocrPagesCount} hal OCR 300 DPI).`,
          'success'
        );
      } else {
        triggerDocxDownload(docxBytes, suggestedFileName);
        showToast(
          `Berhasil mengunduh ${suggestedFileName} (${digitalPagesCount} hal teks, ${ocrPagesCount} hal OCR 300 DPI).`,
          'success'
        );
      }

      setOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengonversi PDF ke Word.';
      showToast(msg, msg.includes('dibatalkan') ? 'info' : 'error');
    } finally {
      setBusy(false);
      setProgress(null);
      abortRef.current = null;
    }
  };

  const confBadgeColor =
    !previewResult
      ? '#64748b'
      : previewResult.confidence >= 84
        ? '#16a34a'
        : previewResult.confidence >= 65
          ? '#d97706'
          : '#dc2626';

  return (
    <div className="modal-overlay" onClick={() => !busy && setOpen(false)}>
      <div
        className="modal-card"
        style={{ width: previewResult ? 760 : 560, maxWidth: '94vw', transition: 'width 0.2s' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ScanText size={18} style={{ color: 'var(--accent)' }} />
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>
              Konversi PDF ke Microsoft Word (.docx) &amp; OCR HD 300 DPI
            </h3>
          </div>
          <button
            type="button"
            className="mini-icon-btn"
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            <X size={14} />
          </button>
        </div>

        <div className="modal-body" style={{ maxHeight: '76vh', overflowY: 'auto' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="prop-label" style={{ fontWeight: 600 }}>
              Metode Pengenalan Teks:
            </span>
            <select
              className="prop-select"
              disabled={busy || previewLoading}
              value={mode}
              onChange={(e) => setMode(e.target.value as WordOcrMode)}
            >
              <option value="auto">
                Otomatis / Hybrid Pintar (Teks Digital + OCR 300 DPI untuk Halaman Scan)
              </option>
              <option value="ocr-all">
                Paksa OCR 300 DPI di Semua Halaman (Cocok untuk Dokumen Scan / Foto / Font Rusak)
              </option>
              <option value="digital-only">
                Ekstrak Teks Digital Cepat Saja (Tanpa OCR)
              </option>
            </select>
          </div>

          {mode !== 'digital-only' && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span
                  className="prop-label"
                  style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}
                >
                  <Sparkles size={13} style={{ color: 'var(--accent)' }} />
                  Peningkatan Kualitas Gambar Scan (300 DPI):
                </span>
                <select
                  className="prop-select"
                  disabled={busy || previewLoading}
                  value={enhancePreset}
                  onChange={(e) => setEnhancePreset(e.target.value as OcrEnhancePreset)}
                >
                  <option value="auto-enhance">
                    Otomatis Pintar — 300 DPI + Luruskan Miring &amp; Bersihkan Bayangan (Direkomendasikan)
                  </option>
                  <option value="heavy-scan">
                    Pemulihan Scan Buram / Fotokopi Gelap (Kontras Tinggi &amp; Hapus Bintik)
                  </option>
                  <option value="clean-300dpi">
                    Dokumen Bersih — 300 DPI Tajam Murni (Tanpa Filter Bayangan)
                  </option>
                </select>
              </div>

              <div className="prop-row">
                <span className="prop-label" style={{ fontWeight: 600 }}>
                  Bahasa OCR (100% Offline):
                </span>
                <select
                  className="prop-select"
                  disabled={busy || previewLoading}
                  value={lang}
                  onChange={(e) => setLang(e.target.value as WordOcrLanguage)}
                >
                  <option value="ind+eng">Bahasa Indonesia + Inggris</option>
                  <option value="ind">Bahasa Indonesia</option>
                  <option value="eng">Bahasa Inggris</option>
                </select>
              </div>
            </>
          )}

          <div className="prop-row">
            <span className="prop-label" style={{ fontWeight: 600 }}>
              Cakupan Halaman:
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                disabled={busy}
                className={`tb-btn ${pageScope === 'all' ? 'active' : ''}`}
                onClick={() => setPageScope('all')}
              >
                Semua ({pages.length})
              </button>
              <button
                type="button"
                disabled={busy || selectedPageIds.length === 0}
                className={`tb-btn ${pageScope === 'selected' ? 'active' : ''}`}
                onClick={() => setPageScope('selected')}
              >
                Terpilih ({selectedPageIds.length})
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 2 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
              <input
                type="checkbox"
                disabled={busy || previewLoading}
                checked={preserveLayout}
                onChange={(e) => setPreserveLayout(e.target.checked)}
              />
              <span style={{ fontWeight: 600 }}>
                Rekonstruksi tabel otomatis, kolom formulir (Label : Nilai), perataan tengah/kanan &amp; ukuran huruf
              </span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
              <input
                type="checkbox"
                disabled={busy || previewLoading}
                checked={includeEdits}
                onChange={(e) => setIncludeEdits(e.target.checked)}
              />
              <span>Sertakan teks baru &amp; penutup Whiteout yang diedit di HMW PDF Studio</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
              <input
                type="checkbox"
                disabled={busy || previewLoading}
                checked={includePageImages}
                onChange={(e) => setIncludePageImages(e.target.checked)}
              />
              <span>Lampirkan juga gambar visual tiap halaman di dalam dokumen Word</span>
            </label>
          </div>

          {/* Panel Uji & Pratinjau OCR Halaman Aktif */}
          {mode !== 'digital-only' && (
            <div
              style={{
                marginTop: 4,
                padding: 12,
                borderRadius: 10,
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-panel-elevated)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                    Uji &amp; Pratinjau Hasil OCR (Halaman {activePageNum})
                  </span>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    Cek ketajaman pembersihan gambar scan &amp; salin teks langsung tanpa harus membuka Word.
                  </span>
                </div>

                <button
                  type="button"
                  className="tb-btn"
                  disabled={busy || previewLoading}
                  onClick={handleRunPreview}
                  style={{ fontWeight: 600 }}
                >
                  {previewLoading ? (
                    <>
                      <RefreshCw size={14} className="spin-icon" />
                      <span>Memindai Hal. {activePageNum}...</span>
                    </>
                  ) : (
                    <>
                      <Eye size={14} />
                      <span>{previewResult ? `Uji Ulang Hal. ${activePageNum}` : `Pratinjau OCR Hal. ${activePageNum}`}</span>
                    </>
                  )}
                </button>
              </div>

              {previewResult && (
                <>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 6,
                      paddingTop: 4,
                      borderTop: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: `${confBadgeColor}18`,
                          color: confBadgeColor,
                          border: `1px solid ${confBadgeColor}40`,
                        }}
                      >
                        Akurasi Keyakinan: {previewResult.confidence}%
                      </span>
                      <span
                        style={{
                          fontSize: 11,
                          padding: '2px 8px',
                          borderRadius: 999,
                          background: 'var(--bg-panel)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        {previewResult.effectiveDpi} DPI · {previewResult.wordCount} kata
                        {previewResult.tablesDetected > 0
                          ? ` · ${previewResult.tablesDetected} tabel/kolom`
                          : ''}
                      </span>
                      {Math.abs(previewResult.appliedSkewDeg) >= 0.35 && (
                        <span
                          style={{
                            fontSize: 11,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: 'rgba(37, 99, 235, 0.1)',
                            color: 'var(--accent)',
                            fontWeight: 600,
                          }}
                        >
                          Diluruskan {previewResult.appliedSkewDeg > 0 ? '+' : ''}
                          {previewResult.appliedSkewDeg}°
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      className="tb-btn"
                      onClick={handleCopyPreviewText}
                      disabled={!previewEditedText.trim()}
                      title="Salin teks hasil OCR ke Clipboard"
                    >
                      {copied ? <Check size={13} /> : <Copy size={13} />}
                      <span>{copied ? 'Tersalin!' : 'Salin Teks'}</span>
                    </button>
                  </div>

                  {previewResult.confidence > 0 &&
                    previewResult.confidence < 72 &&
                    enhancePreset !== 'heavy-scan' && (
                      <div
                        style={{
                          fontSize: 11.5,
                          padding: '6px 10px',
                          borderRadius: 8,
                          background: 'rgba(217, 119, 6, 0.12)',
                          color: '#b45309',
                          border: '1px solid rgba(217, 119, 6, 0.3)',
                        }}
                      >
                        Tips: Dokumen ini tampak cukup buram/gelap. Coba pilih peningkatan kualitas{' '}
                        <strong>&ldquo;Pemulihan Scan Buram / Fotokopi Gelap&rdquo;</strong> di atas lalu klik{' '}
                        <strong>Uji Ulang</strong>.
                      </div>
                    )}

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '190px 1fr',
                      gap: 10,
                      alignItems: 'stretch',
                    }}
                  >
                    <div
                      style={{
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 8,
                        background: '#ffffff',
                        padding: 6,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 4,
                        maxHeight: 220,
                        overflow: 'auto',
                      }}
                    >
                      <span style={{ fontSize: 10.5, color: '#64748b', fontWeight: 600 }}>
                        Citra 300 DPI Bersih
                      </span>
                      {previewResult.previewImageDataUrl && (
                        <img
                          src={previewResult.previewImageDataUrl}
                          alt="Pratinjau citra OCR bersih"
                          style={{
                            width: '100%',
                            height: 'auto',
                            borderRadius: 4,
                            border: '1px solid #e2e8f0',
                          }}
                        />
                      )}
                    </div>

                    <textarea
                      value={previewEditedText}
                      onChange={(e) => setPreviewEditedText(e.target.value)}
                      placeholder="Tidak ada teks yang terdeteksi pada halaman ini."
                      style={{
                        width: '100%',
                        minHeight: 195,
                        maxHeight: 220,
                        resize: 'vertical',
                        borderRadius: 8,
                        border: '1px solid var(--border-strong)',
                        background: 'var(--bg-panel)',
                        color: 'var(--text-primary)',
                        padding: '8px 10px',
                        fontSize: 12,
                        lineHeight: 1.55,
                        userSelect: 'text',
                        fontFamily: 'Consolas, "Segoe UI", monospace',
                      }}
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {progress && (
            <div
              style={{
                background: 'var(--bg-panel-elevated)',
                border: '1px solid var(--border-strong)',
                borderRadius: 10,
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ fontWeight: 600 }}>{progress.stageLabel}</span>
                <span>{progress.percent}%</span>
              </div>
              <div
                style={{
                  width: '100%',
                  height: 8,
                  borderRadius: 999,
                  background: 'var(--border-subtle)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${Math.min(100, Math.max(4, progress.percent))}%`,
                    height: '100%',
                    background: 'var(--accent)',
                    transition: 'width 0.2s',
                  }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="tb-btn" onClick={handleCloseOrCancel}>
            {busy ? 'Batalkan OCR' : 'Tutup'}
          </button>
          <button
            type="button"
            className="tb-btn primary"
            disabled={busy || previewLoading}
            onClick={handleConvert}
          >
            <FileOutput size={15} />
            <span>{busy ? 'Sedang Memproses...' : 'Konversi ke Word (.docx)'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
