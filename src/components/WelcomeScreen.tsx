import React, { useEffect, useState } from 'react';
import {
  FilePlus2,
  FileText,
  Files,
  FolderOpen,
  History,
  Moon,
  Sparkles,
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

  return (
    <div className="welcome-container">
      <div className="welcome-card">
        <div className="welcome-hero">
          <div className="welcome-brand">
            <img
              src={hmwIconUrl}
              alt="HMW Studios"
              style={{
                width: 54,
                height: 54,
                borderRadius: 13,
                objectFit: 'contain',
                flexShrink: 0,
                filter: 'drop-shadow(0 8px 18px rgba(15, 23, 42, 0.22))',
              }}
            />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
                <h1 style={{ fontSize: 22, fontWeight: 800 }}>HMW PDF Studio</h1>
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    padding: '2px 9px',
                    borderRadius: 999,
                    background: 'var(--accent-soft)',
                    color: 'var(--accent)',
                    border: '1px solid rgba(59, 130, 246, 0.36)',
                    boxShadow: 'inset 0 1px 0 var(--glass-rim)',
                  }}
                >
                  HMW STUDIOS
                </span>
              </div>
              <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
                Pembaca, Penggabung &amp; Editor PDF Desktop — Bagian dari HMW Studios
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="tb-btn"
              onClick={() => setHistoryModalOpen(true)}
              title="Buka Semua Riwayat Dokumen (Ctrl+H)"
            >
              <History size={16} />
              <span className="tb-label">Riwayat</span>
            </button>

            <button
              type="button"
              className="tb-btn"
              onClick={toggleTheme}
              title="Ganti Tema Gelap / Terang"
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
              <span className="tb-label">{theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}</span>
            </button>
          </div>
        </div>

        <div className="welcome-dropzone">
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 18,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'var(--accent-soft)',
              border: '1px solid rgba(59, 130, 246, 0.32)',
              boxShadow:
                '0 8px 22px rgba(37, 99, 235, 0.16), inset 0 1px 0 var(--glass-rim)',
            }}
          >
            <Sparkles size={28} style={{ color: 'var(--accent)' }} />
          </div>
          <div>
            <h2 style={{ fontSize: 17.5, fontWeight: 700, marginBottom: 5 }}>
              Tarik &amp; Lepas File PDF ke Sini
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: 12.5, maxWidth: 640 }}>
              Mendukung Multi-Tab, Buka &amp; Kunci Password PDF (AES-256), Putar, Hapus, Gabung
              (Merge), Split, Konversi ke Word (.docx + OCR HD 300 DPI), Tanda Tangan &amp; Isi Form
            </p>
          </div>

          <div className="welcome-actions-grid">
            <button type="button" className="action-tile" onClick={onOpenPdf}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'var(--accent-soft)',
                  border: '1px solid rgba(59, 130, 246, 0.28)',
                  boxShadow: 'inset 0 1px 0 var(--glass-rim)',
                  flexShrink: 0,
                }}
              >
                <FolderOpen size={20} style={{ color: 'var(--accent)' }} />
              </div>
              <div>
                <div style={{ fontWeight: 700 }}>Buka Dokumen PDF</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Buka 1 atau banyak file sekaligus di tab (Ctrl+O)
                </div>
              </div>
            </button>

            <button type="button" className="action-tile" onClick={onMergeMultiplePdfs}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'rgba(16, 185, 129, 0.14)',
                  border: '1px solid rgba(16, 185, 129, 0.3)',
                  boxShadow: 'inset 0 1px 0 var(--glass-rim)',
                  flexShrink: 0,
                }}
              >
                <Files size={20} style={{ color: 'var(--success)' }} />
              </div>
              <div>
                <div style={{ fontWeight: 700 }}>Gabung Beberapa PDF</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Pilih 2+ file PDF untuk digabungkan (Ctrl+M)
                </div>
              </div>
            </button>

            <button type="button" className="action-tile" onClick={onCreateBlankPdf}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'rgba(245, 158, 11, 0.14)',
                  border: '1px solid rgba(245, 158, 11, 0.32)',
                  boxShadow: 'inset 0 1px 0 var(--glass-rim)',
                  flexShrink: 0,
                }}
              >
                <FilePlus2 size={20} style={{ color: 'var(--warning)' }} />
              </div>
              <div>
                <div style={{ fontWeight: 700 }}>Buat PDF Kosong Baru</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Mulai dari halaman A4 putih bersih
                </div>
              </div>
            </button>
          </div>
        </div>

        {recentFiles.length > 0 && (
          <div className="recent-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="prop-title">
                Riwayat Dokumen Terakhir ({recentFiles.length})
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="tb-btn"
                  style={{ height: 26, fontSize: 11.5 }}
                  onClick={() => setHistoryModalOpen(true)}
                >
                  <History size={13} />
                  <span>Kelola &amp; Cari Riwayat</span>
                </button>
                <button
                  type="button"
                  className="tb-btn danger"
                  style={{ height: 26, fontSize: 11.5 }}
                  onClick={handleClearAllRecent}
                >
                  Bersihkan
                </button>
              </div>
            </div>

            <div className="recent-list">
              {recentFiles.slice(0, 8).map((item) => (
                <div
                  key={item.filePath}
                  className="recent-item"
                  onClick={() => onOpenRecentPath(item.filePath)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <FileText size={18} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 600,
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
                            style={{ color: 'var(--warning)', flexShrink: 0 }}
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
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      {formatBytes(item.sizeBytes)}
                    </span>
                    <button
                      type="button"
                      className="mini-icon-btn"
                      title={item.pinned ? 'Lepas sematan' : 'Sematkan di atas'}
                      style={
                        item.pinned
                          ? { color: 'var(--warning)', borderColor: 'var(--warning)' }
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
              ))}
            </div>
          </div>
        )}

        <div
          style={{
            textAlign: 'center',
            fontSize: 11.5,
            color: 'var(--text-muted)',
            marginTop: 4,
          }}
        >
          HMW PDF Studio v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0'}{' '}
          &bull; Produk dari <strong>HMW Studios</strong> &bull; 100% Lokal
          &amp; Offline
        </div>
      </div>
    </div>
  );
};
