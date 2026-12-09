import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileText,
  FolderSearch,
  History,
  RotateCcw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { RecentFileEntry } from '@/types/electron';
import { useDocumentStore } from '@/store/useDocumentStore';

interface HistoryModalProps {
  onOpenRecentPath: (filePath: string) => Promise<void>;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatRelativeTimeId(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 45) return 'Baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} menit lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay === 1) return 'Kemarin';
  if (diffDay < 7) return `${diffDay} hari lalu`;
  return new Date(timestamp).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatClockId(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export const HistoryModal: React.FC<HistoryModalProps> = ({ onOpenRecentPath }) => {
  const open = useDocumentStore((s) => s.historyModalOpen);
  const setOpen = useDocumentStore((s) => s.setHistoryModalOpen);
  const tabs = useDocumentStore((s) => s.tabs);
  const pages = useDocumentStore((s) => s.pages);
  const documentName = useDocumentStore((s) => s.documentName);
  const past = useDocumentStore((s) => s.past);
  const future = useDocumentStore((s) => s.future);
  const currentActionLabel = useDocumentStore((s) => s.currentActionLabel);
  const currentActionTimestamp = useDocumentStore((s) => s.currentActionTimestamp);
  const jumpToTimelineStep = useDocumentStore((s) => s.jumpToTimelineStep);

  const [activeTab, setActiveTab] = useState<'files' | 'edits'>('files');
  const [recentFiles, setRecentFiles] = useState<RecentFileEntry[]>([]);
  const [filterQuery, setFilterQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    setFilterQuery('');
    if (window.electronAPI) {
      window.electronAPI.getRecentFiles().then((list) => {
        setRecentFiles(list);
      });
    }
  }, [open]);

  if (!open) return null;

  const filteredFiles = recentFiles.filter((item) => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      item.fileName.toLowerCase().includes(q) ||
      item.filePath.toLowerCase().includes(q)
    );
  });

  const isFileCurrentlyOpen = (filePath: string): boolean => {
    return tabs.some(
      (t) => t.currentFilePath && t.currentFilePath.toLowerCase() === filePath.toLowerCase()
    );
  };

  const handleTogglePin = async (e: React.MouseEvent, filePath: string) => {
    e.stopPropagation();
    if (!window.electronAPI) return;
    const updated = await window.electronAPI.togglePinRecentFile(filePath);
    setRecentFiles(updated);
  };

  const handleShowInFolder = async (e: React.MouseEvent, filePath: string) => {
    e.stopPropagation();
    await window.electronAPI?.showFileInFolder(filePath);
  };

  const handleRemoveItem = async (e: React.MouseEvent, filePath: string) => {
    e.stopPropagation();
    if (!window.electronAPI) return;
    const updated = await window.electronAPI.removeRecentFile(filePath);
    setRecentFiles(updated);
  };

  const handleClearUnpinned = async () => {
    if (!window.electronAPI) return;
    const updated = await window.electronAPI.clearRecentFiles(false);
    setRecentFiles(updated);
  };

  // Susun timeline lengkap untuk tab aktif: past + posisi sekarang + future
  const timelineSteps = [
    ...past.map((s, idx) => ({
      stepIndex: idx,
      label: s.actionLabel,
      timestamp: s.timestamp,
      state: 'past' as const,
    })),
    {
      stepIndex: past.length,
      label: currentActionLabel || 'Kondisi Saat Ini',
      timestamp: currentActionTimestamp,
      state: 'current' as const,
    },
    ...future.map((s, idx) => ({
      stepIndex: past.length + 1 + idx,
      label: s.actionLabel,
      timestamp: s.timestamp,
      state: 'future' as const,
    })),
  ];

  return (
    <div className="modal-overlay" onClick={() => setOpen(false)}>
      <div
        className="modal-card"
        style={{ maxWidth: 680, maxHeight: '84vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <History size={18} style={{ color: 'var(--accent)' }} />
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>
              Riwayat Dokumen &amp; Perubahan (History)
            </h3>
          </div>
          <button type="button" className="mini-icon-btn" onClick={() => setOpen(false)}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 12 }}>
          {/* Sub-Tab Selector */}
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={`tb-btn ${activeTab === 'files' ? 'active' : ''}`}
              onClick={() => setActiveTab('files')}
            >
              <Clock size={14} />
              <span>Riwayat File Dibuka ({recentFiles.length})</span>
            </button>

            {pages.length > 0 && (
              <button
                type="button"
                className={`tb-btn ${activeTab === 'edits' ? 'active' : ''}`}
                onClick={() => setActiveTab('edits')}
              >
                <RotateCcw size={14} />
                <span>
                  Riwayat Edit: {documentName.slice(0, 22)} ({timelineSteps.length})
                </span>
              </button>
            )}
          </div>

          {activeTab === 'files' ? (
            <>
              {/* Pencarian Riwayat File */}
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <Search
                  size={14}
                  style={{
                    position: 'absolute',
                    left: 10,
                    color: 'var(--text-muted)',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  type="text"
                  className="prop-input"
                  style={{ width: '100%', paddingLeft: 32, height: 34 }}
                  placeholder="Cari nama file PDF atau lokasi folder di riwayat..."
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  autoFocus
                />
              </div>

              {filteredFiles.length === 0 ? (
                <div
                  style={{
                    padding: '32px 16px',
                    textAlign: 'center',
                    color: 'var(--text-muted)',
                    fontSize: 13,
                  }}
                >
                  {recentFiles.length === 0
                    ? 'Belum ada riwayat dokumen PDF yang pernah dibuka.'
                    : 'Tidak ada dokumen di riwayat yang cocok dengan kata pencarian.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {filteredFiles.map((item) => {
                    const currentlyOpen = isFileCurrentlyOpen(item.filePath);
                    return (
                      <div
                        key={item.filePath}
                        className="recent-item"
                        onClick={async () => {
                          setOpen(false);
                          await onOpenRecentPath(item.filePath);
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            minWidth: 0,
                            flex: 1,
                          }}
                        >
                          <FileText
                            size={19}
                            style={{ color: 'var(--accent)', flexShrink: 0 }}
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                              }}
                            >
                              <span
                                style={{
                                  fontWeight: 600,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {item.fileName}
                              </span>

                              {item.pinned && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    padding: '1px 6px',
                                    borderRadius: 999,
                                    background: 'rgba(245, 158, 11, 0.16)',
                                    color: 'var(--warning)',
                                    fontWeight: 700,
                                    flexShrink: 0,
                                  }}
                                >
                                  Disematkan
                                </span>
                              )}

                              {currentlyOpen && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    padding: '1px 6px',
                                    borderRadius: 999,
                                    background: 'rgba(16, 185, 129, 0.15)',
                                    color: 'var(--success)',
                                    fontWeight: 700,
                                    flexShrink: 0,
                                  }}
                                >
                                  Sedang Dibuka
                                </span>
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
                              title={item.filePath}
                            >
                              {item.filePath}
                            </div>
                          </div>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                            flexShrink: 0,
                          }}
                        >
                          <div
                            style={{
                              textAlign: 'right',
                              marginRight: 6,
                              fontSize: 11,
                              color: 'var(--text-secondary)',
                            }}
                          >
                            <div>{formatRelativeTimeId(item.openedAt)}</div>
                            <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                              {formatBytes(item.sizeBytes)}
                            </div>
                          </div>

                          <button
                            type="button"
                            className="mini-icon-btn"
                            title={
                              item.pinned
                                ? 'Lepas sematan favorit'
                                : 'Sematkan di urutan teratas'
                            }
                            style={
                              item.pinned
                                ? { color: 'var(--warning)', borderColor: 'var(--warning)' }
                                : undefined
                            }
                            onClick={(e) => void handleTogglePin(e, item.filePath)}
                          >
                            <Star
                              size={12}
                              fill={item.pinned ? 'currentColor' : 'none'}
                            />
                          </button>

                          <button
                            type="button"
                            className="mini-icon-btn"
                            title="Tampilkan lokasi file di Windows Explorer"
                            onClick={(e) => void handleShowInFolder(e, item.filePath)}
                          >
                            <FolderSearch size={12} />
                          </button>

                          <button
                            type="button"
                            className="mini-icon-btn danger"
                            title="Hapus dari riwayat"
                            onClick={(e) => void handleRemoveItem(e, item.filePath)}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            /* Tab 2: Timeline Riwayat Edit Dokumen Aktif */
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Klik langkah mana saja di bawah ini untuk melompat mundur atau maju pada riwayat
                edit dokumen <strong>{documentName}</strong>:
              </p>

              {timelineSteps.map((step) => {
                const isCurrent = step.state === 'current';
                const isFuture = step.state === 'future';
                return (
                  <button
                    key={step.stepIndex}
                    type="button"
                    onClick={() => jumpToTimelineStep(step.stepIndex)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '9px 12px',
                      borderRadius: 9,
                      border: `1px solid ${
                        isCurrent ? 'var(--accent)' : 'var(--border-subtle)'
                      }`,
                      background: isCurrent
                        ? 'var(--bg-active)'
                        : 'var(--bg-panel-elevated)',
                      opacity: isFuture ? 0.65 : 1,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                      <CheckCircle2
                        size={15}
                        style={{
                          color: isCurrent ? 'var(--accent)' : 'var(--text-muted)',
                        }}
                      />
                      <div>
                        <div style={{ fontWeight: isCurrent ? 700 : 600, fontSize: 12.5 }}>
                          #{step.stepIndex + 1} &mdash; {step.label}
                        </div>
                        {isFuture && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            Langkah yang telah di-Undo (klik untuk menerapkan kembali)
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {isCurrent && (
                        <span
                          style={{
                            fontSize: 10.5,
                            padding: '2px 7px',
                            borderRadius: 999,
                            background: 'var(--accent)',
                            color: '#ffffff',
                            fontWeight: 700,
                          }}
                        >
                          Posisi Aktif
                        </span>
                      )}
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {formatClockId(step.timestamp)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="modal-footer">
          {activeTab === 'files' && recentFiles.some((r) => !r.pinned) && (
            <button
              type="button"
              className="tb-btn danger"
              style={{ marginRight: 'auto' }}
              onClick={() => void handleClearUnpinned()}
            >
              <Trash2 size={14} />
              <span>Bersihkan Riwayat (Selain Sematan)</span>
            </button>
          )}
          <button type="button" className="tb-btn primary" onClick={() => setOpen(false)}>
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
