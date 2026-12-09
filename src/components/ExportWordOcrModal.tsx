import React, { useRef, useState } from 'react';
import { FileOutput, ScanText, X } from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import {
  convertVirtualPagesToWordDocx,
  type ConvertToWordProgress,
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
  const selectedPageIds = useDocumentStore((s) => s.selectedPageIds);
  const documentName = useDocumentStore((s) => s.documentName);
  const showToast = useDocumentStore((s) => s.showToast);

  const [mode, setMode] = useState<WordOcrMode>('auto');
  const [lang, setLang] = useState<WordOcrLanguage>('ind+eng');
  const [pageScope, setPageScope] = useState<'all' | 'selected'>('all');
  const [includeEdits, setIncludeEdits] = useState(true);
  const [includePageImages, setIncludePageImages] = useState(false);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ConvertToWordProgress | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  if (!open || pages.length === 0) return null;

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
      stageLabel: 'Menyiapkan engine konversi Word & OCR...',
    });

    try {
      const { docxBytes, ocrPagesCount, digitalPagesCount } =
        await convertVirtualPagesToWordDocx(targetPages, {
          mode,
          lang,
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
          `Berhasil menyimpan ${res.fileName} (${digitalPagesCount} hal teks, ${ocrPagesCount} hal OCR).`,
          'success'
        );
      } else {
        triggerDocxDownload(docxBytes, suggestedFileName);
        showToast(
          `Berhasil mengunduh ${suggestedFileName} (${digitalPagesCount} hal teks, ${ocrPagesCount} hal OCR).`,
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

  return (
    <div className="modal-overlay" onClick={() => !busy && setOpen(false)}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ScanText size={18} style={{ color: 'var(--accent)' }} />
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>
              Konversi PDF ke Microsoft Word (.docx) &amp; OCR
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

        <div className="modal-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="prop-label" style={{ fontWeight: 600 }}>
              Metode Pengenalan Teks:
            </span>
            <select
              className="prop-select"
              disabled={busy}
              value={mode}
              onChange={(e) => setMode(e.target.value as WordOcrMode)}
            >
              <option value="auto">
                Otomatis / Hybrid Pintar (Teks Digital + OCR untuk Halaman Scan)
              </option>
              <option value="ocr-all">
                Paksa OCR Penuh di Semua Halaman (Cocok untuk Dokumen Scan / Foto)
              </option>
              <option value="digital-only">
                Ekstrak Teks Digital Cepat Saja (Tanpa OCR)
              </option>
            </select>
          </div>

          {mode !== 'digital-only' && (
            <div className="prop-row">
              <span className="prop-label" style={{ fontWeight: 600 }}>
                Bahasa OCR (100% Offline):
              </span>
              <select
                className="prop-select"
                disabled={busy}
                value={lang}
                onChange={(e) => setLang(e.target.value as WordOcrLanguage)}
              >
                <option value="ind+eng">Bahasa Indonesia + Inggris</option>
                <option value="ind">Bahasa Indonesia</option>
                <option value="eng">Bahasa Inggris</option>
              </select>
            </div>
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
                disabled={busy}
                checked={includeEdits}
                onChange={(e) => setIncludeEdits(e.target.checked)}
              />
              <span>Sertakan teks baru &amp; penutup Whiteout yang diedit di HMW PDF Studio</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
              <input
                type="checkbox"
                disabled={busy}
                checked={includePageImages}
                onChange={(e) => setIncludePageImages(e.target.checked)}
              />
              <span>Lampirkan juga gambar visual tiap halaman di dalam dokumen Word</span>
            </label>
          </div>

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
            disabled={busy}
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
