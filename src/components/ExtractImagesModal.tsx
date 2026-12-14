import React, { useEffect, useState } from 'react';
import { CheckSquare, Download, Image as ImageIcon, Loader2, Square, X } from 'lucide-react';
import {
  extractEmbeddedImagesFromPages,
  type ExtractedPdfImageItem,
} from '@/lib/pdfImageExtractor';
import { useDocumentStore } from '@/store/useDocumentStore';

export const ExtractImagesModal: React.FC = () => {
  const isOpen = useDocumentStore((s) => s.extractImagesModalOpen);
  const setOpen = useDocumentStore((s) => s.setExtractImagesModalOpen);
  const pages = useDocumentStore((s) => s.pages);
  const documentName = useDocumentStore((s) => s.documentName);
  const showToast = useDocumentStore((s) => s.showToast);

  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [images, setImages] = useState<ExtractedPdfImageItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isOpen || pages.length === 0) return;
    let alive = true;
    setLoading(true);
    setImages([]);
    setSelectedIds(new Set());

    extractEmbeddedImagesFromPages(pages, documentName, (curr, total) => {
      if (alive) {
        setProgressText(`Memindai objek gambar asli... (Halaman ${curr} / ${total})`);
      }
    })
      .then((found) => {
        if (!alive) return;
        setImages(found);
        setSelectedIds(new Set(found.map((img) => img.id)));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [isOpen, pages, documentName]);

  if (!isOpen) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === images.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(images.map((x) => x.id)));
    }
  };

  const handleSaveSelected = async () => {
    const chosen = images.filter((img) => selectedIds.has(img.id));
    if (chosen.length === 0) return;

    if (window.electronAPI?.saveBinaryFilesToFolder) {
      const res = await window.electronAPI.saveBinaryFilesToFolder({
        title: 'Pilih Folder Tujuan Penyimpanan Gambar Ekstraksi PDF',
        files: chosen.map((c) => ({
          fileName: c.fileName,
          bytes: c.pngBytes,
        })),
      });
      if (res.saved) {
        showToast(`${res.count} gambar asli berhasil disimpan ke folder!`, 'success');
        setOpen(false);
      }
    } else {
      for (const item of chosen) {
        const a = document.createElement('a');
        a.href = item.dataUrl;
        a.download = item.fileName;
        a.click();
      }
      showToast(`${chosen.length} gambar diunduh.`, 'success');
      setOpen(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={() => setOpen(false)}>
      <div
        className="modal-card"
        style={{ maxWidth: 780, maxHeight: '86vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 12,
                background: '#d3f5e3',
                color: '#047857',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ImageIcon size={18} />
            </div>
            <div>
              <h3 className="display-tight" style={{ fontSize: 16, fontWeight: 800 }}>
                Ekstrak Semua Gambar Asli dari PDF
              </h3>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                Mengambil foto, bagan, logo, atau scan asli dalam resolusi penuh tanpa kompresi ulang
              </div>
            </div>
          </div>
          <button type="button" className="mini-icon-btn" onClick={() => setOpen(false)}>
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          {loading ? (
            <div className="update-state-box">
              <Loader2 size={24} className="spin-icon" />
              <div style={{ fontWeight: 700 }}>{progressText}</div>
            </div>
          ) : images.length === 0 ? (
            <div className="update-state-box">
              <ImageIcon size={26} style={{ opacity: 0.5 }} />
              <div style={{ fontWeight: 700 }}>
                Tidak ditemukan objek gambar raster terpisah di dalam PDF ini.
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Jika Anda ingin mengubah seluruh halaman PDF menjadi gambar PNG/JPG 300 DPI, gunakan menu Alat Pro → PDF ke Gambar HD.
              </div>
            </div>
          ) : (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                  Ditemukan {images.length} gambar ({selectedIds.size} dipilih)
                </span>
                <button type="button" className="tb-btn" onClick={toggleSelectAll}>
                  {selectedIds.size === images.length ? (
                    <CheckSquare size={14} />
                  ) : (
                    <Square size={14} />
                  )}
                  <span>
                    {selectedIds.size === images.length ? 'Batal Pilih Semua' : 'Pilih Semua'}
                  </span>
                </button>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(165px, 1fr))',
                  gap: 12,
                }}
              >
                {images.map((item) => {
                  const checked = selectedIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      onClick={() => toggleSelect(item.id)}
                      style={{
                        borderRadius: 18,
                        padding: 10,
                        border: checked
                          ? '2px solid #15161b'
                          : '1px solid var(--border-subtle)',
                        background: 'var(--bg-input-glass)',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div
                        style={{
                          height: 118,
                          borderRadius: 12,
                          background: '#ffffff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          overflow: 'hidden',
                        }}
                      >
                        <img
                          src={item.dataUrl}
                          alt={item.fileName}
                          style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                        />
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        <span>Hal. {item.pageNumber}</span>
                        <span style={{ color: 'var(--text-secondary)' }}>
                          {item.widthPx > 0 ? `${item.widthPx}×${item.heightPx}` : 'Sisipan'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="tb-btn" onClick={() => setOpen(false)}>
            Tutup
          </button>
          <button
            type="button"
            className="tb-btn primary"
            disabled={loading || selectedIds.size === 0}
            onClick={() => void handleSaveSelected()}
          >
            <Download size={14} />
            <span>Simpan Gambar Terpilih ({selectedIds.size})</span>
          </button>
        </div>
      </div>
    </div>
  );
};
