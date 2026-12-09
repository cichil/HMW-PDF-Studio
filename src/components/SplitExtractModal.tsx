import React, { useState } from 'react';
import { Scissors, X } from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import {
  exportVirtualDocumentToPdfBytes,
  parsePageRanges,
  splitDocumentEveryNPages,
} from '@/lib/pdfExporter';

function triggerBrowserDownload(bytes: Uint8Array, fileName: string) {
  const blob = new Blob([bytes.slice()], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const SplitExtractModal: React.FC = () => {
  const open = useDocumentStore((s) => s.splitModalOpen);
  const setOpen = useDocumentStore((s) => s.setSplitModalOpen);
  const pages = useDocumentStore((s) => s.pages);
  const sources = useDocumentStore((s) => s.sources);
  const selectedPageIds = useDocumentStore((s) => s.selectedPageIds);
  const documentName = useDocumentStore((s) => s.documentName);
  const flattenFormsOnSave = useDocumentStore((s) => s.flattenFormsOnSave);
  const deletePages = useDocumentStore((s) => s.deletePages);
  const showToast = useDocumentStore((s) => s.showToast);

  const [mode, setMode] = useState<'selected' | 'range' | 'every-n'>('range');
  const [rangeText, setRangeText] = useState('1');
  const [removeExtractedFromCurrent, setRemoveExtractedFromCurrent] = useState(false);
  const [chunkSize, setChunkSize] = useState(1);
  const [busy, setBusy] = useState(false);

  if (!open || pages.length === 0) return null;

  const baseName = documentName.replace(/\.pdf$/i, '') || 'Dokumen';

  const handleRunSplit = async () => {
    try {
      setBusy(true);

      if (mode === 'selected') {
        const subset = pages.filter((p) => selectedPageIds.includes(p.id));
        if (subset.length === 0) {
          showToast('Belum ada halaman yang dipilih.', 'error');
          return;
        }
        const bytes = await exportVirtualDocumentToPdfBytes(subset, sources, {
          flattenForms: flattenFormsOnSave,
        });
        const suggestedName = `${baseName}_ekstrak-${subset.length}-halaman.pdf`;

        if (window.electronAPI) {
          const res = await window.electronAPI.savePdfFile({
            bytes,
            defaultPath: suggestedName,
            forceDialog: true,
          });
          if (!res.saved) return;
          showToast(`Berhasil mengekstrak ${subset.length} halaman ke ${res.fileName}`, 'success');
        } else {
          triggerBrowserDownload(bytes, suggestedName);
          showToast(`Berhasil mengunduh ${suggestedName}`, 'success');
        }

        if (removeExtractedFromCurrent && subset.length < pages.length) {
          deletePages(subset.map((p) => p.id));
        }
        setOpen(false);
        return;
      }

      if (mode === 'range') {
        const indices = parsePageRanges(rangeText, pages.length);
        const subset = indices.map((i) => pages[i]);
        const bytes = await exportVirtualDocumentToPdfBytes(subset, sources, {
          flattenForms: flattenFormsOnSave,
        });
        const suggestedName = `${baseName}_hal-${rangeText.replace(/\s+/g, '')}.pdf`;

        if (window.electronAPI) {
          const res = await window.electronAPI.savePdfFile({
            bytes,
            defaultPath: suggestedName,
            forceDialog: true,
          });
          if (!res.saved) return;
          showToast(`Berhasil mengekstrak ${subset.length} halaman ke ${res.fileName}`, 'success');
        } else {
          triggerBrowserDownload(bytes, suggestedName);
          showToast(`Berhasil mengunduh ${suggestedName}`, 'success');
        }

        if (removeExtractedFromCurrent && subset.length < pages.length) {
          deletePages(subset.map((p) => p.id));
        }
        setOpen(false);
        return;
      }

      // Mode every-n
      const files = await splitDocumentEveryNPages({
        pages,
        sources,
        chunkSize,
        baseFileName: baseName,
        options: { flattenForms: flattenFormsOnSave },
      });

      if (window.electronAPI) {
        const res = await window.electronAPI.saveSplitFilesDialog({
          files: files.map((f) => ({ fileName: f.fileName, bytes: f.bytes })),
        });
        if (!res.saved) return;
        showToast(
          `Berhasil memecah dokumen menjadi ${res.count} file PDF di ${res.folderPath}`,
          'success'
        );
      } else {
        for (const f of files) {
          triggerBrowserDownload(f.bytes, f.fileName);
        }
        showToast(`Berhasil memecah menjadi ${files.length} file PDF.`, 'success');
      }
      setOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memproses Split PDF.';
      showToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={() => !busy && setOpen(false)}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ fontSize: 15, fontWeight: 700 }}>
            Split &amp; Ekstrak Halaman PDF ({pages.length} Halaman)
          </h3>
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
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`tb-btn ${mode === 'range' ? 'active' : ''}`}
              onClick={() => setMode('range')}
            >
              Rentang Halaman Kustom
            </button>
            <button
              type="button"
              className={`tb-btn ${mode === 'selected' ? 'active' : ''}`}
              onClick={() => setMode('selected')}
            >
              Halaman Terpilih ({selectedPageIds.length})
            </button>
            <button
              type="button"
              className={`tb-btn ${mode === 'every-n' ? 'active' : ''}`}
              onClick={() => setMode('every-n')}
            >
              Pecah Setiap N Halaman
            </button>
          </div>

          {mode === 'range' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label className="prop-label">
                Masukkan nomor atau rentang halaman (1 s/d {pages.length}):
              </label>
              <input
                type="text"
                className="prop-input"
                placeholder="Contoh: 1-3, 5, 8-10"
                value={rangeText}
                onChange={(e) => setRangeText(e.target.value)}
              />
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                Pisahkan dengan koma. Semua halaman pada rentang tersebut akan digabung ke 1 file
                PDF baru lengkap dengan rotasi dan anotasi yang sudah Anda buat.
              </span>
            </div>
          )}

          {mode === 'selected' && (
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Mengekstrak <strong>{selectedPageIds.length} halaman</strong> yang saat ini dipilih di
              panel kiri menjadi satu file PDF baru. (Gunakan Ctrl+Klik atau Shift+Klik pada
              thumbnail untuk memilih banyak halaman).
            </p>
          )}

          {(mode === 'range' || mode === 'selected') && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
              <input
                type="checkbox"
                checked={removeExtractedFromCurrent}
                onChange={(e) => setRemoveExtractedFromCurrent(e.target.checked)}
              />
              <span>Sekaligus hapus halaman yang diekstrak dari dokumen aktif saat ini</span>
            </label>
          )}

          {mode === 'every-n' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="prop-row">
                <span className="prop-label">Jumlah halaman per file PDF:</span>
                <input
                  type="number"
                  min={1}
                  max={pages.length}
                  className="prop-input"
                  style={{ width: 90 }}
                  value={chunkSize}
                  onChange={(e) =>
                    setChunkSize(Math.max(1, Math.min(pages.length, Number(e.target.value) || 1)))
                  }
                />
              </div>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Akan menghasilkan{' '}
                <strong>{Math.ceil(pages.length / Math.max(1, chunkSize))} file PDF</strong> di
                dalam folder yang Anda pilih.
              </span>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="tb-btn"
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            Batal
          </button>
          <button
            type="button"
            className="tb-btn primary"
            disabled={busy}
            onClick={handleRunSplit}
          >
            <Scissors size={15} />
            <span>{busy ? 'Memproses...' : 'Ekstrak / Split Sekarang'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
