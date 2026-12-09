import React, { useRef, useState } from 'react';
import { CheckCircle2, FileDown, FolderPlus, Minimize2, X } from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import {
  compressVirtualDocumentPdf,
  type CompressPdfResult,
  type PdfCompressionPreset,
} from '@/lib/pdfCompressor';
import { loadPdfSourceFromBytes } from '@/lib/pdfLoader';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function downloadPdfBrowser(bytes: Uint8Array, fileName: string) {
  const blob = new Blob([bytes.slice()], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const CompressPdfModal: React.FC = () => {
  const open = useDocumentStore((s) => s.compressModalOpen);
  const setOpen = useDocumentStore((s) => s.setCompressModalOpen);
  const pages = useDocumentStore((s) => s.pages);
  const sources = useDocumentStore((s) => s.sources);
  const documentName = useDocumentStore((s) => s.documentName);
  const flattenFormsOnSave = useDocumentStore((s) => s.flattenFormsOnSave);
  const securityConfig = useDocumentStore((s) => s.securityConfig);
  const watermarkConfig = useDocumentStore((s) => s.watermarkConfig);
  const pageNumberConfig = useDocumentStore((s) => s.pageNumberConfig);
  const openDocumentsInTabs = useDocumentStore((s) => s.openDocumentsInTabs);
  const showToast = useDocumentStore((s) => s.showToast);

  const [preset, setPreset] = useState<PdfCompressionPreset>('balanced');
  const [stripMetadata, setStripMetadata] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ percent: number; label: string } | null>(null);
  const [result, setResult] = useState<CompressPdfResult | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  if (!open || pages.length === 0) return null;

  const baseName = documentName.replace(/\.pdf$/i, '') || 'Dokumen';

  const handleClose = () => {
    if (busy) {
      abortRef.current?.abort();
      setBusy(false);
      setProgress(null);
      return;
    }
    setResult(null);
    setOpen(false);
  };

  const handleRunCompress = async () => {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    setResult(null);
    try {
      const res = await compressVirtualDocumentPdf(pages, sources, {
        preset,
        stripMetadata,
        signal: ctrl.signal,
        exportOptions: {
          flattenForms: flattenFormsOnSave,
          security: securityConfig,
          watermark: watermarkConfig,
          pageNumbers: pageNumberConfig,
          sanitizeMetadata: stripMetadata,
        },
        onProgress: (p) => setProgress({ percent: p.percent, label: p.label }),
      });
      setResult(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengompresi PDF.';
      showToast(msg, msg.includes('dibatalkan') ? 'info' : 'error');
    } finally {
      setBusy(false);
      setProgress(null);
      abortRef.current = null;
    }
  };

  const handleSaveCompressed = async () => {
    if (!result) return;
    const outName = `${baseName}-Kompres.pdf`;
    if (window.electronAPI) {
      const saved = await window.electronAPI.savePdfFile({
        bytes: result.bytes,
        defaultPath: outName,
        forceDialog: true,
      });
      if (saved.saved) {
        showToast(
          `Disimpan ke ${saved.fileName} (${formatSize(result.compressedBytes)}, hemat ${result.savedPercent}%)`,
          'success'
        );
        setResult(null);
        setOpen(false);
      }
    } else {
      downloadPdfBrowser(result.bytes, outName);
      showToast(`Mengunduh ${outName} (${formatSize(result.compressedBytes)})`, 'success');
      setResult(null);
      setOpen(false);
    }
  };

  const handleOpenInNewTab = async () => {
    if (!result) return;
    const outName = `${baseName}-Kompres.pdf`;
    const loaded = await loadPdfSourceFromBytes({
      fileName: outName,
      bytes: result.bytes,
      password: securityConfig.enabled
        ? securityConfig.userPassword || securityConfig.ownerPassword
        : undefined,
    });
    openDocumentsInTabs([loaded]);
    showToast(`Membuka hasil kompresi (${formatSize(result.compressedBytes)}) di tab baru.`, 'success');
    setResult(null);
    setOpen(false);
  };

  return (
    <div className="modal-overlay" onClick={() => !busy && handleClose()}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Minimize2 size={18} />
            <h3 style={{ fontSize: 16, fontWeight: 800 }}>Kompres &amp; Optimasi Ukuran PDF</h3>
          </div>
          <button type="button" className="mini-icon-btn" disabled={busy} onClick={handleClose}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <span className="prop-label" style={{ fontWeight: 700 }}>
              Pilih Tingkat Kompresi:
            </span>
            <select
              className="prop-select"
              disabled={busy}
              value={preset}
              onChange={(e) => {
                setPreset(e.target.value as PdfCompressionPreset);
                setResult(null);
              }}
            >
              <option value="balanced">
                Seimbang / Upload Portal &amp; Email (132 DPI — Direkomendasikan, hemat 50–75%)
              </option>
              <option value="high">
                Kualitas Tinggi / Cetak Tajam (180 DPI — Teks &amp; Gambar Tetap Jernih)
              </option>
              <option value="extreme">
                Ukuran Ekstra Kecil / Maksimum (96 DPI — Hemat hingga 85%)
              </option>
              <option value="lossless">
                Optimasi Struktur Tanpa Rasterisasi (100% Teks Vektor Asli + Object Streams)
              </option>
            </select>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
            <input
              type="checkbox"
              disabled={busy}
              checked={stripMetadata}
              onChange={(e) => {
                setStripMetadata(e.target.checked);
                setResult(null);
              }}
            />
            <span>Bersihkan metadata tersembunyi &amp; objek sampah untuk menghemat ukuran ekstra</span>
          </label>

          {progress && (
            <div
              style={{
                padding: 13,
                borderRadius: 20,
                background: 'var(--bg-panel)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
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

          {result && (
            <div
              style={{
                padding: 16,
                borderRadius: 22,
                background: 'rgba(211, 245, 227, 0.52)',
                border: '1px solid rgba(63, 174, 122, 0.35)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 800 }}>
                  <CheckCircle2 size={17} style={{ color: '#2c8f60' }} />
                  <span>Hasil Kompresi Siap!</span>
                </div>
                <span
                  style={{
                    padding: '3px 11px',
                    borderRadius: 9999,
                    background: '#15161b',
                    color: '#ffffff',
                    fontSize: 11.5,
                    fontWeight: 800,
                  }}
                >
                  Hemat {result.savedPercent}%
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 13 }}>
                <div>
                  <span style={{ color: 'var(--text-secondary)' }}>Ukuran Awal: </span>
                  <strong>{formatSize(result.originalBytes)}</strong>
                </div>
                <span>&rarr;</span>
                <div>
                  <span style={{ color: 'var(--text-secondary)' }}>Ukuran Baru: </span>
                  <strong style={{ color: '#15803d', fontSize: 14 }}>
                    {formatSize(result.compressedBytes)}
                  </strong>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
                <button type="button" className="tb-btn primary" onClick={handleSaveCompressed}>
                  <FileDown size={14} />
                  <span>Simpan File Terkompresi</span>
                </button>
                <button
                  type="button"
                  className="tb-btn"
                  style={{ background: 'rgba(255,255,255,0.75)', border: '1px solid rgba(21,22,27,0.12)' }}
                  onClick={handleOpenInNewTab}
                >
                  <FolderPlus size={14} />
                  <span>Buka di Tab Baru</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="tb-btn" onClick={handleClose}>
            {busy ? 'Batalkan' : 'Tutup'}
          </button>
          <button
            type="button"
            className="tb-btn primary"
            disabled={busy}
            onClick={handleRunCompress}
          >
            <Minimize2 size={14} />
            <span>{busy ? 'Sedang Mengompresi...' : result ? 'Hitung Ulang Kompresi' : 'Mulai Kompres PDF'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
