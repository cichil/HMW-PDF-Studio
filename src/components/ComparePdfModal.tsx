import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Columns2, Eye, FolderOpen, RefreshCw, X } from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import { exportVirtualDocumentToPdfBytes } from '@/lib/pdfExporter';
import {
  compareTwoPdfDocuments,
  type PdfComparisonResult,
} from '@/lib/pdfCompare';

interface ExternalCompareFile {
  label: string;
  bytes: Uint8Array;
}

export const ComparePdfModal: React.FC = () => {
  const open = useDocumentStore((s) => s.compareModalOpen);
  const setOpen = useDocumentStore((s) => s.setCompareModalOpen);
  const tabs = useDocumentStore((s) => s.tabs);
  const activeTabId = useDocumentStore((s) => s.activeTabId);
  const showToast = useDocumentStore((s) => s.showToast);

  const [leftSourceKey, setLeftSourceKey] = useState<string>('');
  const [rightSourceKey, setRightSourceKey] = useState<string>('');
  const [leftExternal, setLeftExternal] = useState<ExternalCompareFile | null>(null);
  const [rightExternal, setRightExternal] = useState<ExternalCompareFile | null>(null);

  const [busy, setBusy] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [result, setResult] = useState<PdfComparisonResult | null>(null);
  const [showVisualHighlight, setShowVisualHighlight] = useState(true);
  const [onlyModified, setOnlyModified] = useState(false);

  const leftPaneRef = useRef<HTMLDivElement | null>(null);
  const rightPaneRef = useRef<HTMLDivElement | null>(null);
  const syncingScrollRef = useRef<'left' | 'right' | null>(null);

  useEffect(() => {
    if (!open) return;
    setResult(null);
    if (tabs.length >= 2) {
      setLeftSourceKey(`tab:${tabs[0].id}`);
      setRightSourceKey(`tab:${tabs[1].id}`);
    } else if (tabs.length === 1) {
      setLeftSourceKey(`tab:${tabs[0].id}`);
      setRightSourceKey('external');
    } else {
      setLeftSourceKey('external');
      setRightSourceKey('external');
    }
  }, [open, tabs]);

  if (!open) return null;

  const handlePickExternalPdf = async (side: 'left' | 'right') => {
    if (!window.electronAPI) return;
    const files = await window.electronAPI.openPdfDialog({
      multi: false,
      title:
        side === 'left'
          ? 'Pilih Dokumen PDF Kiri (Versi Asli)'
          : 'Pilih Dokumen PDF Kanan (Versi Revisi)',
    });
    if (files.length === 0) return;
    const f = files[0];
    if (side === 'left') {
      setLeftExternal({ label: f.fileName, bytes: f.bytes });
      setLeftSourceKey('external');
    } else {
      setRightExternal({ label: f.fileName, bytes: f.bytes });
      setRightSourceKey('external');
    }
    setResult(null);
  };

  const resolveSideBytes = async (side: 'left' | 'right'): Promise<Uint8Array | null> => {
    const key = side === 'left' ? leftSourceKey : rightSourceKey;
    if (key === 'external') {
      return (side === 'left' ? leftExternal?.bytes : rightExternal?.bytes) ?? null;
    }
    if (key.startsWith('tab:')) {
      const tabId = key.slice(4);
      const s = useDocumentStore.getState();
      if (tabId === activeTabId) {
        return exportVirtualDocumentToPdfBytes(s.pages, s.sources, {
          flattenForms: true,
          watermark: s.watermarkConfig,
          pageNumbers: s.pageNumberConfig,
        });
      }
      const tab = s.tabs.find((t) => t.id === tabId);
      if (!tab) return null;
      return exportVirtualDocumentToPdfBytes(tab.pages, tab.sources, {
        flattenForms: true,
        watermark: tab.watermarkConfig,
        pageNumbers: tab.pageNumberConfig,
      });
    }
    return null;
  };

  const handleRunCompare = async () => {
    setBusy(true);
    setProgressText('Menyiapkan kedua dokumen PDF...');
    try {
      const [lBytes, rBytes] = await Promise.all([
        resolveSideBytes('left'),
        resolveSideBytes('right'),
      ]);
      if (!lBytes || !rBytes) {
        showToast('Pilih kedua dokumen PDF (Kiri & Kanan) terlebih dahulu.', 'error');
        setBusy(false);
        return;
      }

      const cmp = await compareTwoPdfDocuments({
        leftBytes: lBytes,
        rightBytes: rBytes,
        onProgress: (curr, tot) =>
          setProgressText(`Membandingkan piksel & teks Halaman ${curr}/${tot}...`),
      });
      setResult(cmp);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal membandingkan dokumen PDF.',
        'error'
      );
    } finally {
      setBusy(false);
      setProgressText('');
    }
  };

  const handleSyncScroll = (from: 'left' | 'right') => {
    if (syncingScrollRef.current && syncingScrollRef.current !== from) return;
    const src = from === 'left' ? leftPaneRef.current : rightPaneRef.current;
    const dst = from === 'left' ? rightPaneRef.current : leftPaneRef.current;
    if (!src || !dst) return;
    syncingScrollRef.current = from;
    const maxSrc = Math.max(1, src.scrollHeight - src.clientHeight);
    const maxDst = Math.max(1, dst.scrollHeight - dst.clientHeight);
    dst.scrollTop = (src.scrollTop / maxSrc) * maxDst;
    requestAnimationFrame(() => {
      syncingScrollRef.current = null;
    });
  };

  const visiblePages = result
    ? onlyModified
      ? result.pages.filter((p) => p.status !== 'identical')
      : result.pages
    : [];

  return (
    <div className="modal-overlay" onClick={() => !busy && setOpen(false)}>
      <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Columns2 size={18} />
            <h3 style={{ fontSize: 16, fontWeight: 800 }}>
              Bandingkan 2 Dokumen PDF (Split-Screen Compare)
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

        <div className="modal-body" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Pemilih Dokumen Kiri & Kanan */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
              padding: '10px 14px',
              borderRadius: 22,
              background: 'var(--bg-panel)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 230 }}>
              <span style={{ fontSize: 11.5, fontWeight: 800 }}>Kiri (Asli):</span>
              <select
                className="prop-select"
                style={{ flex: 1 }}
                value={leftSourceKey}
                onChange={(e) => {
                  setLeftSourceKey(e.target.value);
                  setResult(null);
                }}
              >
                {tabs.map((t) => (
                  <option key={t.id} value={`tab:${t.id}`}>
                    Tab: {t.documentName}
                  </option>
                ))}
                <option value="external">
                  {leftExternal ? `File: ${leftExternal.label}` : '-- Pilih File PDF Lain --'}
                </option>
              </select>
              <button
                type="button"
                className="tb-btn"
                onClick={() => void handlePickExternalPdf('left')}
                title="Pilih file PDF dari komputer"
              >
                <FolderOpen size={14} />
              </button>
            </div>

            <ArrowRight size={15} style={{ color: 'var(--text-muted)' }} />

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 230 }}>
              <span style={{ fontSize: 11.5, fontWeight: 800 }}>Kanan (Revisi):</span>
              <select
                className="prop-select"
                style={{ flex: 1 }}
                value={rightSourceKey}
                onChange={(e) => {
                  setRightSourceKey(e.target.value);
                  setResult(null);
                }}
              >
                {tabs.map((t) => (
                  <option key={t.id} value={`tab:${t.id}`}>
                    Tab: {t.documentName}
                  </option>
                ))}
                <option value="external">
                  {rightExternal ? `File: ${rightExternal.label}` : '-- Pilih File PDF Lain --'}
                </option>
              </select>
              <button
                type="button"
                className="tb-btn"
                onClick={() => void handlePickExternalPdf('right')}
                title="Pilih file PDF dari komputer"
              >
                <FolderOpen size={14} />
              </button>
            </div>

            <button
              type="button"
              className="tb-btn primary"
              disabled={busy}
              onClick={handleRunCompare}
            >
              {busy ? <RefreshCw size={14} className="spin-icon" /> : <Columns2 size={14} />}
              <span>{busy ? 'Membandingkan...' : 'Bandingkan Sekarang'}</span>
            </button>
          </div>

          {busy && (
            <div style={{ textAlign: 'center', padding: 24, fontWeight: 700 }}>
              {progressText}
            </div>
          )}

          {result && (
            <>
              {/* Bar Ringkasan Hasil Perbandingan */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', gap: 7, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span
                    style={{
                      padding: '4px 12px',
                      borderRadius: 9999,
                      background: result.modifiedCount > 0 ? '#ffd8c2' : '#d3f5e3',
                      color: '#15161b',
                      fontWeight: 800,
                      fontSize: 12,
                    }}
                  >
                    {result.modifiedCount > 0
                      ? `${result.modifiedCount} Halaman Berbeda Ditemukan`
                      : '100% Identik — Tidak Ada Perbedaan'}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    Total {result.totalPages} halaman ({result.identicalCount} halaman sama persis)
                  </span>
                </div>

                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button
                    type="button"
                    className={`search-chip ${showVisualHighlight ? 'active' : ''}`}
                    onClick={() => setShowVisualHighlight(!showVisualHighlight)}
                  >
                    <Eye size={12} />
                    <span>Sorot Merah Perbedaan Visual</span>
                  </button>
                  <button
                    type="button"
                    className={`search-chip ${onlyModified ? 'active' : ''}`}
                    onClick={() => setOnlyModified(!onlyModified)}
                  >
                    <span>Hanya Tampilkan Halaman Berubah</span>
                  </button>
                </div>
              </div>

              {/* Dual Synchronized Split-Screen Viewer */}
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 12,
                }}
              >
                {/* Pane Kiri */}
                <div
                  ref={leftPaneRef}
                  onScroll={() => handleSyncScroll('left')}
                  style={{
                    overflowY: 'auto',
                    padding: 12,
                    borderRadius: 22,
                    background: 'var(--bg-panel)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 16,
                  }}
                >
                  {visiblePages.map((pg) => (
                    <div
                      key={`L_${pg.pageNumber}`}
                      style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, fontWeight: 700 }}>
                        <span>Dokumen Kiri — Hal. {pg.pageNumber}</span>
                        <span style={{ color: pg.status === 'identical' ? '#2c8f60' : '#d94848' }}>
                          {pg.status === 'identical' ? 'Identik' : `Berubah (${pg.pixelDiffPercent}% piksel)`}
                        </span>
                      </div>
                      {pg.leftThumbUrl ? (
                        <img
                          src={pg.leftThumbUrl}
                          alt={`Kiri Hal ${pg.pageNumber}`}
                          style={{
                            width: '100%',
                            borderRadius: 8,
                            background: '#ffffff',
                            boxShadow: '0 6px 16px rgba(21,22,27,0.12)',
                          }}
                        />
                      ) : (
                        <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)' }}>
                          [Halaman ini tidak ada di Dokumen Kiri]
                        </div>
                      )}
                      {pg.removedLines.length > 0 && (
                        <div
                          style={{
                            padding: 8,
                            borderRadius: 12,
                            background: 'rgba(255, 216, 194, 0.5)',
                            fontSize: 11,
                            color: '#9a3412',
                          }}
                        >
                          <strong>Teks dihapus/diubah dari versi kiri:</strong>
                          {pg.removedLines.map((ln, idx) => (
                            <div key={idx}>&minus; {ln}</div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Pane Kanan */}
                <div
                  ref={rightPaneRef}
                  onScroll={() => handleSyncScroll('right')}
                  style={{
                    overflowY: 'auto',
                    padding: 12,
                    borderRadius: 22,
                    background: 'var(--bg-panel)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 16,
                  }}
                >
                  {visiblePages.map((pg) => (
                    <div
                      key={`R_${pg.pageNumber}`}
                      style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, fontWeight: 700 }}>
                        <span>Dokumen Kanan — Hal. {pg.pageNumber}</span>
                        <span style={{ color: pg.status === 'identical' ? '#2c8f60' : '#d94848' }}>
                          {pg.status === 'identical' ? 'Identik' : 'Revisi Terdeteksi'}
                        </span>
                      </div>
                      {pg.rightThumbUrl ? (
                        <div style={{ position: 'relative', width: '100%' }}>
                          <img
                            src={pg.rightThumbUrl}
                            alt={`Kanan Hal ${pg.pageNumber}`}
                            style={{
                              width: '100%',
                              display: 'block',
                              borderRadius: 8,
                              background: '#ffffff',
                              boxShadow: '0 6px 16px rgba(21,22,27,0.12)',
                            }}
                          />
                          {showVisualHighlight && pg.diffOverlayUrl && (
                            <img
                              src={pg.diffOverlayUrl}
                              alt="Highlight Perbedaan"
                              style={{
                                position: 'absolute',
                                inset: 0,
                                width: '100%',
                                height: '100%',
                                borderRadius: 8,
                                pointerEvents: 'none',
                              }}
                            />
                          )}
                        </div>
                      ) : (
                        <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)' }}>
                          [Halaman ini tidak ada di Dokumen Kanan]
                        </div>
                      )}
                      {pg.addedLines.length > 0 && (
                        <div
                          style={{
                            padding: 8,
                            borderRadius: 12,
                            background: 'rgba(211, 245, 227, 0.6)',
                            fontSize: 11,
                            color: '#166534',
                          }}
                        >
                          <strong>Teks baru ditambahkan di versi kanan:</strong>
                          {pg.addedLines.map((ln, idx) => (
                            <div key={idx}>+ {ln}</div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {!result && !busy && (
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text-secondary)',
                fontSize: 13.5,
              }}
            >
              Pilih dua dokumen PDF di atas lalu klik &ldquo;Bandingkan Sekarang&rdquo; untuk
              melihat perbedaan halaman secara berdampingan dengan scroll tersinkronisasi.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
