import React, { useEffect, useState } from 'react';
import { Hash, ImagePlus, Stamp, Trash2, X } from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import { normalizeImageDataUrlToPngOrJpeg } from '@/lib/pdfLoader';
import type {
  DocumentPageNumberConfig,
  DocumentWatermarkConfig,
  PageNumberFormat,
  PageNumberPosition,
} from '@/types/pdf';

const WATERMARK_TEXT_PRESETS = [
  { label: 'RAHASIA', color: '#dc2626' },
  { label: 'SALINAN RESMI', color: '#15161b' },
  { label: 'DRAFT', color: '#d97706' },
  { label: 'LUNAS', color: '#15803d' },
  { label: 'HMW STUDIOS', color: '#3f72c4' },
];

export const WatermarkPageNumModal: React.FC = () => {
  const open = useDocumentStore((s) => s.watermarkModalOpen);
  const setOpen = useDocumentStore((s) => s.setWatermarkModalOpen);
  const pages = useDocumentStore((s) => s.pages);
  const watermarkConfig = useDocumentStore((s) => s.watermarkConfig);
  const pageNumberConfig = useDocumentStore((s) => s.pageNumberConfig);
  const setWatermarkConfig = useDocumentStore((s) => s.setWatermarkConfig);
  const setPageNumberConfig = useDocumentStore((s) => s.setPageNumberConfig);
  const showToast = useDocumentStore((s) => s.showToast);

  const [tab, setTab] = useState<'watermark' | 'pagenum'>('watermark');
  const [wmDraft, setWmDraft] = useState<DocumentWatermarkConfig>(watermarkConfig);
  const [pnDraft, setPnDraft] = useState<DocumentPageNumberConfig>(pageNumberConfig);

  useEffect(() => {
    if (open) {
      setWmDraft({ ...watermarkConfig });
      setPnDraft({ ...pageNumberConfig });
    }
  }, [open, watermarkConfig, pageNumberConfig]);

  if (!open || pages.length === 0) return null;

  const handlePickWatermarkLogo = async () => {
    if (window.electronAPI) {
      const img = await window.electronAPI.openImageDialog();
      if (!img) return;
      const norm = await normalizeImageDataUrlToPngOrJpeg(img.dataUrl, img.mimeType);
      setWmDraft((d) => ({
        ...d,
        enabled: true,
        kind: 'image',
        imageDataUrl: norm.dataUrl,
        imageMimeType: norm.mimeType,
      }));
    }
  };

  const handleApply = () => {
    setWatermarkConfig(wmDraft);
    setPageNumberConfig(pnDraft);
    showToast('Pengaturan Watermark & Nomor Halaman diterapkan ke dokumen.', 'success');
    setOpen(false);
  };

  return (
    <div className="modal-overlay" onClick={() => setOpen(false)}>
      <div
        className="modal-card"
        style={{ maxWidth: 610 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Stamp size={18} />
            <h3 style={{ fontSize: 16, fontWeight: 800 }}>
              Watermark &amp; Nomor Halaman Otomatis
            </h3>
          </div>
          <button type="button" className="mini-icon-btn" onClick={() => setOpen(false)}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          {/* Switcher Tab Kapsul */}
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={`tb-btn ${tab === 'watermark' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setTab('watermark')}
            >
              <Stamp size={14} />
              <span>Watermark Teks / Logo</span>
            </button>
            <button
              type="button"
              className={`tb-btn ${tab === 'pagenum' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setTab('pagenum')}
            >
              <Hash size={14} />
              <span>Nomor Halaman &amp; Header/Footer</span>
            </button>
          </div>

          {tab === 'watermark' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                <input
                  type="checkbox"
                  checked={wmDraft.enabled}
                  onChange={(e) => setWmDraft({ ...wmDraft, enabled: e.target.checked })}
                />
                <span>Aktifkan Watermark pada Dokumen Ini</span>
              </label>

              <div className="prop-row">
                <span className="prop-label">Jenis Watermark:</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className={`tb-btn ${wmDraft.kind === 'text' ? 'active' : ''}`}
                    onClick={() => setWmDraft({ ...wmDraft, enabled: true, kind: 'text' })}
                  >
                    Teks
                  </button>
                  <button
                    type="button"
                    className={`tb-btn ${wmDraft.kind === 'image' ? 'active' : ''}`}
                    onClick={handlePickWatermarkLogo}
                  >
                    <ImagePlus size={14} />
                    <span>Pilih Gambar / Logo...</span>
                  </button>
                </div>
              </div>

              {wmDraft.kind === 'text' ? (
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span className="prop-label">Teks Watermark &amp; Preset Cepat:</span>
                    <input
                      type="text"
                      className="prop-input"
                      value={wmDraft.text}
                      onChange={(e) =>
                        setWmDraft({ ...wmDraft, enabled: true, text: e.target.value })
                      }
                      placeholder="Masukkan tulisan watermark..."
                    />
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      {WATERMARK_TEXT_PRESETS.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          className="search-chip"
                          onClick={() =>
                            setWmDraft({
                              ...wmDraft,
                              enabled: true,
                              text: p.label,
                              color: p.color,
                            })
                          }
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="prop-row">
                    <span className="prop-label">Ukuran Huruf ({wmDraft.fontSizePt} pt)</span>
                    <input
                      type="range"
                      min={20}
                      max={110}
                      value={wmDraft.fontSizePt}
                      onChange={(e) =>
                        setWmDraft({ ...wmDraft, fontSizePt: Number(e.target.value) })
                      }
                    />
                  </div>

                  <div className="prop-row">
                    <span className="prop-label">Warna &amp; Sudut Kemiringan</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="color"
                        value={wmDraft.color}
                        onChange={(e) => setWmDraft({ ...wmDraft, color: e.target.value })}
                      />
                      <select
                        className="prop-select"
                        value={wmDraft.rotationDeg}
                        onChange={(e) =>
                          setWmDraft({ ...wmDraft, rotationDeg: Number(e.target.value) })
                        }
                      >
                        <option value={-38}>Diagonal Naik (-38°)</option>
                        <option value={0}>Mendatar (0°)</option>
                        <option value={38}>Diagonal Turun (+38°)</option>
                      </select>
                    </div>
                  </div>
                </>
              ) : (
                wmDraft.imageDataUrl && (
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 16,
                      background: 'var(--bg-panel)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                    }}
                  >
                    <img
                      src={wmDraft.imageDataUrl}
                      alt="Logo Watermark"
                      style={{ height: 48, width: 'auto', objectFit: 'contain' }}
                    />
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      Logo gambar siap dipasang sebagai watermark transparan.
                    </span>
                  </div>
                )
              )}

              <div className="prop-row">
                <span className="prop-label">
                  Transparansi ({Math.round(wmDraft.opacity * 100)}%)
                </span>
                <input
                  type="range"
                  min={0.06}
                  max={0.75}
                  step={0.02}
                  value={wmDraft.opacity}
                  onChange={(e) =>
                    setWmDraft({ ...wmDraft, opacity: Number(e.target.value) })
                  }
                />
              </div>

              <div className="prop-row">
                <span className="prop-label">Pola Tata Letak:</span>
                <select
                  className="prop-select"
                  value={wmDraft.layout}
                  onChange={(e) =>
                    setWmDraft({ ...wmDraft, layout: e.target.value as 'center' | 'tiled' })
                  }
                >
                  <option value="center">Satu Besar di Tengah Halaman</option>
                  <option value="tiled">Berulang Pola Ubin (5 Titik per Halaman)</option>
                </select>
              </div>

              <div className="prop-row">
                <span className="prop-label">Cakupan Halaman:</span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <select
                    className="prop-select"
                    value={wmDraft.pageScope}
                    onChange={(e) =>
                      setWmDraft({
                        ...wmDraft,
                        pageScope: e.target.value as 'all' | 'custom',
                      })
                    }
                  >
                    <option value="all">Semua Halaman (1–{pages.length})</option>
                    <option value="custom">Rentang Kustom</option>
                  </select>
                  {wmDraft.pageScope === 'custom' && (
                    <input
                      type="text"
                      className="prop-input"
                      style={{ width: 110 }}
                      placeholder="Mis. 1-3, 5"
                      value={wmDraft.customRange}
                      onChange={(e) =>
                        setWmDraft({ ...wmDraft, customRange: e.target.value })
                      }
                    />
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                <input
                  type="checkbox"
                  checked={pnDraft.enabled}
                  onChange={(e) => setPnDraft({ ...pnDraft, enabled: e.target.checked })}
                />
                <span>Aktifkan Penomoran Halaman Otomatis</span>
              </label>

              <div className="prop-row">
                <span className="prop-label">Posisi Nomor Halaman:</span>
                <select
                  className="prop-select"
                  value={pnDraft.position}
                  onChange={(e) =>
                    setPnDraft({
                      ...pnDraft,
                      enabled: true,
                      position: e.target.value as PageNumberPosition,
                    })
                  }
                >
                  <option value="bottom-center">Bawah Tengah</option>
                  <option value="bottom-right">Bawah Kanan</option>
                  <option value="bottom-left">Bawah Kiri</option>
                  <option value="top-right">Atas Kanan</option>
                  <option value="top-center">Atas Tengah</option>
                  <option value="top-left">Atas Kiri</option>
                </select>
              </div>

              <div className="prop-row">
                <span className="prop-label">Format Penulisan:</span>
                <select
                  className="prop-select"
                  value={pnDraft.format}
                  onChange={(e) =>
                    setPnDraft({
                      ...pnDraft,
                      enabled: true,
                      format: e.target.value as PageNumberFormat,
                    })
                  }
                >
                  <option value="halaman-n-dari-total">Halaman 1 dari {pages.length}</option>
                  <option value="n-slash-total">1 / {pages.length}</option>
                  <option value="dash-n-dash">- 1 -</option>
                  <option value="number-only">1</option>
                </select>
              </div>

              <div className="prop-row">
                <span className="prop-label">Mulai dari Angka &amp; Ukuran Font:</span>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="number"
                    min={1}
                    className="prop-input"
                    style={{ width: 72 }}
                    value={pnDraft.startNumber}
                    onChange={(e) =>
                      setPnDraft({
                        ...pnDraft,
                        startNumber: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                  />
                  <input
                    type="number"
                    min={7}
                    max={20}
                    className="prop-input"
                    style={{ width: 70 }}
                    value={pnDraft.fontSizePt}
                    onChange={(e) =>
                      setPnDraft({
                        ...pnDraft,
                        fontSizePt: Math.max(7, Number(e.target.value) || 10),
                      })
                    }
                  />
                  <span style={{ fontSize: 11.5 }}>pt</span>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span className="prop-label">Teks Tambahan Header / Footer (Opsional):</span>
                <input
                  type="text"
                  className="prop-input"
                  placeholder="Misal: Dokumen Internal HMW Studios"
                  value={pnDraft.headerText}
                  onChange={(e) =>
                    setPnDraft({ ...pnDraft, enabled: true, headerText: e.target.value })
                  }
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                  <input
                    type="checkbox"
                    checked={pnDraft.skipFirstPage}
                    onChange={(e) =>
                      setPnDraft({ ...pnDraft, skipFirstPage: e.target.checked })
                    }
                  />
                  <span>Lewati Halaman Pertama (Sampul / Cover tidak diberi nomor)</span>
                </label>

                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                  <input
                    type="checkbox"
                    checked={pnDraft.includeDate}
                    onChange={(e) =>
                      setPnDraft({ ...pnDraft, includeDate: e.target.checked })
                    }
                  />
                  <span>Sertakan Tanggal Hari Ini secara otomatis</span>
                </label>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          {(wmDraft.enabled || pnDraft.enabled) && (
            <button
              type="button"
              className="tb-btn danger"
              style={{ marginRight: 'auto' }}
              onClick={() => {
                setWmDraft({ ...wmDraft, enabled: false });
                setPnDraft({ ...pnDraft, enabled: false });
              }}
            >
              <Trash2 size={14} />
              <span>Matikan Semua</span>
            </button>
          )}
          <button type="button" className="tb-btn" onClick={() => setOpen(false)}>
            Batal
          </button>
          <button type="button" className="tb-btn primary" onClick={handleApply}>
            Terapkan ke Dokumen
          </button>
        </div>
      </div>
    </div>
  );
};
