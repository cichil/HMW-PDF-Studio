import React, { useEffect, useState } from 'react';
import { Crop, RotateCcw, X } from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import { getPageThumbnailDataUrl } from '@/lib/pdfLoader';
import type { PageCropInsets } from '@/types/pdf';

export const CropPageModal: React.FC = () => {
  const open = useDocumentStore((s) => s.cropModalOpen);
  const setOpen = useDocumentStore((s) => s.setCropModalOpen);
  const pages = useDocumentStore((s) => s.pages);
  const activePageId = useDocumentStore((s) => s.activePageId);
  const selectedPageIds = useDocumentStore((s) => s.selectedPageIds);
  const setCropInsetsForPages = useDocumentStore((s) => s.setCropInsetsForPages);
  const showToast = useDocumentStore((s) => s.showToast);

  const [scope, setScope] = useState<'active' | 'selected' | 'all'>('active');
  const [insets, setInsets] = useState<PageCropInsets>({
    top: 0.05,
    right: 0.05,
    bottom: 0.05,
    left: 0.05,
  });
  const [thumbUrl, setThumbUrl] = useState('');

  const activeIdx = Math.max(
    0,
    pages.findIndex((p) => p.id === activePageId)
  );
  const activePage = pages[activeIdx] ?? pages[0];

  useEffect(() => {
    if (!open || !activePage) return;
    if (activePage.cropInsets) {
      setInsets({ ...activePage.cropInsets });
    } else {
      setInsets({ top: 0.04, right: 0.04, bottom: 0.04, left: 0.04 });
    }
    let mounted = true;
    getPageThumbnailDataUrl(activePage, 320).then((url) => {
      if (mounted) setThumbUrl(url);
    });
    return () => {
      mounted = false;
    };
  }, [open, activePage]);

  if (!open || pages.length === 0 || !activePage) return null;

  const resolveTargetIds = (): string[] => {
    if (scope === 'all') return pages.map((p) => p.id);
    if (scope === 'selected' && selectedPageIds.length > 0) return selectedPageIds;
    return [activePage.id];
  };

  const handleApplyCrop = () => {
    const ids = resolveTargetIds();
    const isZero =
      insets.top <= 0.002 &&
      insets.right <= 0.002 &&
      insets.bottom <= 0.002 &&
      insets.left <= 0.002;
    setCropInsetsForPages(ids, isZero ? undefined : insets);
    showToast(
      isZero
        ? `Margin crop direset pada ${ids.length} halaman.`
        : `Margin crop diterapkan pada ${ids.length} halaman.`,
      'success'
    );
    setOpen(false);
  };

  const handleResetCrop = () => {
    const ids = resolveTargetIds();
    setCropInsetsForPages(ids, undefined);
    showToast(`Margin crop dihapus dari ${ids.length} halaman.`, 'info');
    setOpen(false);
  };

  const clampPct = (pct: number) => Math.min(0.42, Math.max(0, pct / 100));

  return (
    <div className="modal-overlay" onClick={() => setOpen(false)}>
      <div className="modal-card" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Crop size={18} />
            <h3 style={{ fontSize: 16, fontWeight: 800 }}>
              Potong Margin Halaman (Visual Crop)
            </h3>
          </div>
          <button type="button" className="mini-icon-btn" onClick={() => setOpen(false)}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '210px 1fr', gap: 18 }}>
            {/* Pratinjau Visual Halaman dengan Bingkai Crop */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 6,
                padding: 12,
                borderRadius: 20,
                background: 'var(--bg-panel)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}>
                Pratinjau Halaman {activeIdx + 1}
              </span>
              <div
                style={{
                  position: 'relative',
                  width: 175,
                  minHeight: 220,
                  background: '#ffffff',
                  borderRadius: 6,
                  overflow: 'hidden',
                  boxShadow: '0 6px 18px rgba(21,22,27,0.16)',
                }}
              >
                {thumbUrl && (
                  <img
                    src={thumbUrl}
                    alt="Pratinjau Crop"
                    style={{ width: '100%', height: 'auto', display: 'block' }}
                  />
                )}
                {/* Masking Sisi Terpotong */}
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    height: `${insets.top * 100}%`,
                    background: 'rgba(21,22,27,0.45)',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    bottom: 0,
                    left: 0,
                    right: 0,
                    height: `${insets.bottom * 100}%`,
                    background: 'rgba(21,22,27,0.45)',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    top: `${insets.top * 100}%`,
                    bottom: `${insets.bottom * 100}%`,
                    left: 0,
                    width: `${insets.left * 100}%`,
                    background: 'rgba(21,22,27,0.45)',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    top: `${insets.top * 100}%`,
                    bottom: `${insets.bottom * 100}%`,
                    right: 0,
                    width: `${insets.right * 100}%`,
                    background: 'rgba(21,22,27,0.45)',
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    top: `${insets.top * 100}%`,
                    left: `${insets.left * 100}%`,
                    right: `${insets.right * 100}%`,
                    bottom: `${insets.bottom * 100}%`,
                    border: '2px dashed #3fae7a',
                  }}
                />
              </div>
            </div>

            {/* Kontrol Slider & Preset */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              <div>
                <div className="prop-label" style={{ fontWeight: 700, marginBottom: 6 }}>
                  Preset Pemangkasan Cepat:
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="search-chip"
                    onClick={() =>
                      setInsets({ top: 0.025, right: 0.025, bottom: 0.025, left: 0.025 })
                    }
                  >
                    Tepi Scan (2.5%)
                  </button>
                  <button
                    type="button"
                    className="search-chip"
                    onClick={() =>
                      setInsets({ top: 0.06, right: 0.06, bottom: 0.06, left: 0.06 })
                    }
                  >
                    Margin 6%
                  </button>
                  <button
                    type="button"
                    className="search-chip"
                    onClick={() =>
                      setInsets({ top: 0.1, right: 0.03, bottom: 0.1, left: 0.03 })
                    }
                  >
                    Header &amp; Footer (10%)
                  </button>
                  <button
                    type="button"
                    className="search-chip"
                    onClick={() => setInsets({ top: 0, right: 0, bottom: 0, left: 0 })}
                  >
                    0%
                  </button>
                </div>
              </div>

              {(
                [
                  ['Atas', 'top'],
                  ['Bawah', 'bottom'],
                  ['Kiri', 'left'],
                  ['Kanan', 'right'],
                ] as const
              ).map(([lbl, key]) => (
                <div key={key} className="prop-row">
                  <span className="prop-label" style={{ minWidth: 86 }}>
                    {lbl} ({Math.round(insets[key] * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    step={0.5}
                    style={{ flex: 1 }}
                    value={Math.round(insets[key] * 1000) / 10}
                    onChange={(e) =>
                      setInsets({ ...insets, [key]: clampPct(Number(e.target.value)) })
                    }
                  />
                </div>
              ))}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                <span className="prop-label" style={{ fontWeight: 700 }}>
                  Terapkan ke:
                </span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`tb-btn ${scope === 'active' ? 'active' : ''}`}
                    onClick={() => setScope('active')}
                  >
                    Hal. Aktif ({activeIdx + 1})
                  </button>
                  <button
                    type="button"
                    disabled={selectedPageIds.length === 0}
                    className={`tb-btn ${scope === 'selected' ? 'active' : ''}`}
                    onClick={() => setScope('selected')}
                  >
                    Terpilih ({selectedPageIds.length})
                  </button>
                  <button
                    type="button"
                    className={`tb-btn ${scope === 'all' ? 'active' : ''}`}
                    onClick={() => setScope('all')}
                  >
                    Semua ({pages.length})
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="tb-btn danger"
            style={{ marginRight: 'auto' }}
            onClick={handleResetCrop}
          >
            <RotateCcw size={14} />
            <span>Reset Crop</span>
          </button>
          <button type="button" className="tb-btn" onClick={() => setOpen(false)}>
            Batal
          </button>
          <button type="button" className="tb-btn primary" onClick={handleApplyCrop}>
            Terapkan Pemotongan
          </button>
        </div>
      </div>
    </div>
  );
};
