import React, { useEffect, useState } from 'react';
import {
  ArrowUpCircle,
  ArrowUpRight,
  Columns2,
  FilePlus2,
  FileText,
  Files,
  FolderOpen,
  History,
  ImagePlus,
  Moon,
  Star,
  Sun,
  Trash2,
} from 'lucide-react';
import type { RecentFileEntry } from '@/types/electron';
import { useDocumentStore } from '@/store/useDocumentStore';
import hmwIconUrl from '@/assets/hmw-icon.png';

interface WelcomeScreenProps {
  onOpenPdf: () => void;
  onMergeMultiplePdfs: () => void;
  onCreateBlankPdf: () => void;
  onOpenRecentPath: (filePath: string) => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  onOpenPdf,
  onMergeMultiplePdfs,
  onCreateBlankPdf,
  onOpenRecentPath,
}) => {
  const theme = useDocumentStore((s) => s.theme);
  const toggleTheme = useDocumentStore((s) => s.toggleTheme);
  const historyModalOpen = useDocumentStore((s) => s.historyModalOpen);
  const setHistoryModalOpen = useDocumentStore((s) => s.setHistoryModalOpen);
  const openConvertSuiteModal = useDocumentStore((s) => s.openConvertSuiteModal);
  const setCompareModalOpen = useDocumentStore((s) => s.setCompareModalOpen);
  const updateInfo = useDocumentStore((s) => s.updateInfo);
  const setUpdateModalOpen = useDocumentStore((s) => s.setUpdateModalOpen);
  const checkForUpdates = useDocumentStore((s) => s.checkForUpdates);
  const [recentFiles, setRecentFiles] = useState<RecentFileEntry[]>([]);

  useEffect(() => {
    let mounted = true;
    if (window.electronAPI) {
      window.electronAPI.getRecentFiles().then((list) => {
        if (mounted) setRecentFiles(list);
      });
    }
    return () => {
      mounted = false;
    };
  }, [historyModalOpen]);

  const handleTogglePin = async (e: React.MouseEvent, filePath: string) => {
    e.stopPropagation();
    if (!window.electronAPI) return;
    const updated = await window.electronAPI.togglePinRecentFile(filePath);
    setRecentFiles(updated);
  };

  const handleRemoveRecent = async (e: React.MouseEvent, filePath: string) => {
    e.stopPropagation();
    if (!window.electronAPI) return;
    const updated = await window.electronAPI.removeRecentFile(filePath);
    setRecentFiles(updated);
  };

  const handleClearAllRecent = async () => {
    if (!window.electronAPI) return;
    const kept = await window.electronAPI.clearRecentFiles(false);
    setRecentFiles(kept);
  };

  const appVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.3.0';

  return (
    <div className="welcome-container">
      <div className="welcome-card">
        {/* Floating Rounded-Full .glass Navigation Pill */}
        <div className="welcome-hero">
          <div className="welcome-brand">
            <div className="welcome-logo-square" style={{ background: 'transparent' }}>
              <img
                src={hmwIconUrl}
                alt="HMW PDF Studio"
                style={{
                  width: 44,
                  height: 44,
                  objectFit: 'contain',
                }}
              />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <h1
                  className="display-tight"
                  style={{ fontSize: 20, fontWeight: 900, lineHeight: 1.15 }}
                >
                  HMW PDF Studio
                </h1>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: 10.5,
                    fontWeight: 800,
                    letterSpacing: '0.04em',
                    padding: '3px 10px',
                    borderRadius: 9999,
                    background: 'rgba(255, 255, 255, 0.72)',
                    color: '#15161b',
                    border: '1px solid rgba(255, 255, 255, 0.9)',
                  }}
                >
                  <span
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: 9999,
                      background: '#3fae7a',
                    }}
                  />
                  HMW STUDIOS
                </span>
              </div>
              <p style={{ color: 'var(--text-secondary)', fontSize: 12, marginTop: 1 }}>
                Pembaca, Editor &amp; Konverter OCR PDF Desktop — v{appVersion}
              </p>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              position: 'relative',
              zIndex: 1,
            }}
          >
            <button
              type="button"
              className={`tb-btn ${updateInfo?.hasUpdate ? 'primary' : ''}`}
              onClick={() => {
                setUpdateModalOpen(true);
                if (!updateInfo?.hasUpdate) {
                  void checkForUpdates({ silent: false });
                }
              }}
              title={
                updateInfo?.hasUpdate
                  ? `Versi baru v${updateInfo.latestVersion} tersedia! Klik untuk update`
                  : 'Periksa pembaruan aplikasi HMW PDF Studio'
              }
            >
              <ArrowUpCircle size={15} />
              <span className="tb-label">
                {updateInfo?.hasUpdate ? `Update v${updateInfo.latestVersion}` : 'Update'}
              </span>
            </button>

            <button
              type="button"
              className="tb-btn"
              onClick={() => setHistoryModalOpen(true)}
              title="Buka Semua Riwayat Dokumen (Ctrl+H)"
            >
              <History size={15} />
              <span className="tb-label">Riwayat</span>
            </button>

            <button
              type="button"
              className="tb-btn"
              onClick={toggleTheme}
              title="Ganti Tema Gelap / Terang"
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
              <span className="tb-label">{theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}</span>
            </button>

            <button
              type="button"
              className="tb-btn primary"
              onClick={onOpenPdf}
              style={{ padding: '0 16px', height: 36 }}
            >
              <FolderOpen size={15} />
              <span>Buka PDF</span>
            </button>
          </div>
        </div>

        {/* Rounded-[38px] .glass-deep + .mesh-band Hero Dropzone & Bento Cards */}
        <div className="welcome-dropzone">
          {/* Pastel Traffic-Light Dots & Status Pill */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              padding: '6px 14px',
              borderRadius: 9999,
              background: 'rgba(255, 255, 255, 0.62)',
              border: '1px solid rgba(255, 255, 255, 0.85)',
              color: '#15161b',
              fontSize: 11.5,
              fontWeight: 700,
              position: 'relative',
              zIndex: 1,
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span
                style={{ width: 8, height: 8, borderRadius: 9999, background: '#e88a5a' }}
              />
              <span
                style={{ width: 8, height: 8, borderRadius: 9999, background: '#4f8cd6' }}
              />
              <span
                style={{ width: 8, height: 8, borderRadius: 9999, background: '#3fae7a' }}
              />
            </span>
            <span>Multi-Tab &bull; AES-256 Password &bull; OCR Word 300 DPI</span>
          </div>

          <div style={{ position: 'relative', zIndex: 1, maxWidth: 650 }}>
            <h2
              className="display-tight"
              style={{
                fontSize: 31,
                fontWeight: 900,
                lineHeight: 1.12,
                marginBottom: 8,
              }}
            >
              Tarik &amp; Lepas Dokumen PDF ke Sini
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: 13.5, lineHeight: 1.55 }}>
              Baca, putar, hapus halaman, gabungkan banyak PDF, isi formulir, kunci password
              AES-256, hingga konversi gambar scan ke Microsoft Word (`.docx`) secara 100% offline.
            </p>
          </div>

          {/* Bento Grid: 1 Signature Dark Ink #15161b Card + 2 Pastel Frosted Glass Cards */}
          <div className="welcome-actions-grid">
            {/* Signature Single Dark Ink #15161b Card */}
            <button
              type="button"
              className="action-tile featured-ink"
              onClick={onOpenPdf}
            >
              <div
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 14,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: '#cfe3ff',
                    color: '#15161b',
                  }}
                >
                  <FolderOpen size={20} />
                </div>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 800,
                    padding: '4px 10px',
                    borderRadius: 9999,
                    background: '#ffd8c2',
                    color: '#15161b',
                  }}
                >
                  Utama &bull; Ctrl+O
                </span>
              </div>
              <div>
                <div
                  style={{
                    fontWeight: 800,
                    fontSize: 15,
                    letterSpacing: '-0.025em',
                    marginBottom: 3,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <span>Buka Dokumen PDF</span>
                  <ArrowUpRight size={15} />
                </div>
                <div className="tile-subtitle">
                  Buka 1 atau banyak file PDF sekaligus di tab terpisah.
                </div>
              </div>
            </button>

            {/* Mint Wash Pastel Glass Bento Card */}
            <button
              type="button"
              className="action-tile"
              onClick={onMergeMultiplePdfs}
              style={{
                backgroundImage:
                  'radial-gradient(80% 80% at 100% 0%, rgba(211, 245, 227, 0.55) 0%, transparent 70%)',
              }}
            >
              <div
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 14,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: '#d3f5e3',
                    color: '#2c8f60',
                  }}
                >
                  <Files size={20} />
                </div>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    padding: '3px 10px',
                    borderRadius: 9999,
                    background: 'rgba(255, 255, 255, 0.72)',
                    border: '1px solid rgba(255, 255, 255, 0.9)',
                    color: '#15161b',
                  }}
                >
                  Ctrl+M
                </span>
              </div>
              <div>
                <div
                  style={{
                    fontWeight: 800,
                    fontSize: 15,
                    letterSpacing: '-0.025em',
                    marginBottom: 3,
                  }}
                >
                  Gabung Beberapa PDF
                </div>
                <div className="tile-subtitle">
                  Pilih 2+ file PDF untuk disatukan dalam satu dokumen rapi.
                </div>
              </div>
            </button>

            {/* Peach Wash Pastel Glass Bento Card */}
            <button
              type="button"
              className="action-tile"
              onClick={onCreateBlankPdf}
              style={{
                backgroundImage:
                  'radial-gradient(80% 80% at 100% 0%, rgba(255, 216, 194, 0.55) 0%, transparent 70%)',
              }}
            >
              <div
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 14,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: '#ffd8c2',
                    color: '#d9743f',
                  }}
                >
                  <FilePlus2 size={20} />
                </div>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    padding: '3px 10px',
                    borderRadius: 9999,
                    background: 'rgba(255, 255, 255, 0.72)',
                    border: '1px solid rgba(255, 255, 255, 0.9)',
                    color: '#15161b',
                  }}
                >
                  Ctrl+N
                </span>
              </div>
              <div>
                <div
                  style={{
                    fontWeight: 800,
                    fontSize: 15,
                    letterSpacing: '-0.025em',
                    marginBottom: 3,
                  }}
                >
                  Buat PDF Kosong Baru
                </div>
                <div className="tile-subtitle">
                  Mulai dari halaman kertas A4 putih bersih siap diedit.
                </div>
              </div>
            </button>
          </div>

          {/* Quick Pro Pills: Gambar ke PDF & Bandingkan 2 PDF */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              flexWrap: 'wrap',
              marginTop: 4,
              position: 'relative',
              zIndex: 1,
            }}
          >
            <button
              type="button"
              className="tb-btn"
              style={{
                background: 'rgba(255, 255, 255, 0.65)',
                border: '1px solid rgba(255, 255, 255, 0.85)',
                color: '#15161b',
              }}
              onClick={() => openConvertSuiteModal('img2pdf')}
            >
              <ImagePlus size={14} style={{ color: '#3f72c4' }} />
              <span>Gambar ke PDF (JPG / PNG / WebP)</span>
            </button>

            <button
              type="button"
              className="tb-btn"
              style={{
                background: 'rgba(255, 255, 255, 0.65)',
                border: '1px solid rgba(255, 255, 255, 0.85)',
                color: '#15161b',
              }}
              onClick={() => setCompareModalOpen(true)}
            >
              <Columns2 size={14} style={{ color: '#2c8f60' }} />
              <span>Bandingkan 2 Dokumen PDF</span>
            </button>
          </div>
        </div>

        {recentFiles.length > 0 && (
          <div className="recent-box">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                position: 'relative',
                zIndex: 1,
              }}
            >
              <span className="prop-title">
                Riwayat Dokumen Terakhir ({recentFiles.length})
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="tb-btn"
                  style={{ height: 28, fontSize: 11.5 }}
                  onClick={() => setHistoryModalOpen(true)}
                >
                  <History size={13} />
                  <span>Kelola &amp; Cari Riwayat</span>
                </button>
                <button
                  type="button"
                  className="tb-btn danger"
                  style={{ height: 28, fontSize: 11.5 }}
                  onClick={handleClearAllRecent}
                >
                  Bersihkan
                </button>
              </div>
            </div>

            <div className="recent-list">
              {recentFiles.slice(0, 8).map((item, idx) => {
                const chipBg = idx % 3 === 0 ? '#cfe3ff' : idx % 3 === 1 ? '#d3f5e3' : '#ffd8c2';
                const chipColor =
                  idx % 3 === 0 ? '#3f72c4' : idx % 3 === 1 ? '#3fae7a' : '#d9743f';
                return (
                  <div
                    key={item.filePath}
                    className="recent-item"
                    onClick={() => onOpenRecentPath(item.filePath)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 11,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          background: chipBg,
                          color: chipColor,
                          flexShrink: 0,
                        }}
                      >
                        <FileText size={17} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontWeight: 700,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                          }}
                        >
                          <span>{item.fileName}</span>
                          {item.pinned && (
                            <Star
                              size={12}
                              fill="currentColor"
                              style={{ color: '#e88a5a', flexShrink: 0 }}
                            />
                          )}
                        </div>
                        <div
                          style={{
                            fontSize: 11,
                            color: 'var(--text-muted)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {item.filePath}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          color: 'var(--text-secondary)',
                          marginRight: 2,
                        }}
                      >
                        {formatBytes(item.sizeBytes)}
                      </span>
                      <button
                        type="button"
                        className="mini-icon-btn"
                        title={item.pinned ? 'Lepas sematan' : 'Sematkan di atas'}
                        style={
                          item.pinned
                            ? { background: '#ffd8c2', color: '#15161b', borderColor: '#ffd8c2' }
                            : undefined
                        }
                        onClick={(e) => void handleTogglePin(e, item.filePath)}
                      >
                        <Star size={12} fill={item.pinned ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        type="button"
                        className="mini-icon-btn danger"
                        title="Hapus dari riwayat"
                        onClick={(e) => handleRemoveRecent(e, item.filePath)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div
          style={{
            textAlign: 'center',
            fontSize: 11.5,
            color: 'var(--text-secondary)',
            marginTop: 2,
          }}
        >
          HMW PDF Studio v{appVersion} &bull; Produk dari <strong>HMW Studios</strong> &bull; 100%
          Lokal &amp; Offline
        </div>
      </div>
    </div>
  );
};
