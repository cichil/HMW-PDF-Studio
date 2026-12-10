import React from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Loader2,
  RefreshCw,
  Rocket,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';

function formatSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatSpeed(bps?: number): string {
  if (!bps || bps <= 0) return '';
  if (bps < 1024 * 1024) return `${(bps / 1024).toFixed(0)} KB/dtk`;
  return `${(bps / (1024 * 1024)).toFixed(1)} MB/dtk`;
}

function formatReleaseDate(iso?: string): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/**
 * Kartu notifikasi pembaruan melayang non-intrusif di pojok kanan bawah
 * saat aplikasi mendeteksi versi baru di GitHub Releases.
 */
export const UpdateNotificationToast: React.FC = () => {
  const updateInfo = useDocumentStore((s) => s.updateInfo);
  const updateBannerDismissed = useDocumentStore((s) => s.updateBannerDismissed);
  const updateModalOpen = useDocumentStore((s) => s.updateModalOpen);
  const skippedUpdateVersion = useDocumentStore((s) => s.skippedUpdateVersion);
  const setUpdateModalOpen = useDocumentStore((s) => s.setUpdateModalOpen);
  const dismissUpdateBanner = useDocumentStore((s) => s.dismissUpdateBanner);

  if (
    !updateInfo?.hasUpdate ||
    updateBannerDismissed ||
    updateModalOpen ||
    updateInfo.latestVersion === skippedUpdateVersion
  ) {
    return null;
  }

  return (
    <div className="update-notify-card" role="status" aria-live="polite">
      <div className="update-notify-header">
        <span className="update-notify-badge">
          <Sparkles size={12} />
          <span>Update Tersedia</span>
        </span>
        <button
          type="button"
          className="mini-icon-btn"
          style={{ width: 22, height: 22 }}
          onClick={dismissUpdateBanner}
          title="Tutup notifikasi"
        >
          <X size={12} />
        </button>
      </div>

      <div className="update-notify-title">
        HMW PDF Studio v{updateInfo.latestVersion} sudah rilis!
      </div>
      <div className="update-notify-desc">
        Versi Anda saat ini v{updateInfo.currentVersion}
        {updateInfo.asset?.sizeBytes ? ` • Ukuran ${formatSize(updateInfo.asset.sizeBytes)}` : ''}.
      </div>

      <div className="update-notify-actions">
        <button
          type="button"
          className="tb-btn primary"
          style={{ flex: 1, height: 30, fontSize: 12 }}
          onClick={() => setUpdateModalOpen(true)}
        >
          <ArrowUpCircle size={14} />
          <span>Lihat &amp; Update</span>
        </button>
        <button
          type="button"
          className="tb-btn"
          style={{ height: 30, fontSize: 12 }}
          onClick={dismissUpdateBanner}
        >
          Nanti
        </button>
      </div>
    </div>
  );
};

/**
 * Dialog Pusat Pembaruan (Update Center) bergaya Glassmorphism:
 * menampilkan changelog GitHub Release, progres unduhan real-time,
 * dan tombol 1-klik "Pasang & Mulai Ulang Sekarang".
 */
export const UpdateModal: React.FC = () => {
  const isOpen = useDocumentStore((s) => s.updateModalOpen);
  const setOpen = useDocumentStore((s) => s.setUpdateModalOpen);
  const updateChecking = useDocumentStore((s) => s.updateChecking);
  const updateInfo = useDocumentStore((s) => s.updateInfo);
  const updateDownloading = useDocumentStore((s) => s.updateDownloading);
  const updateDownloadProgress = useDocumentStore((s) => s.updateDownloadProgress);
  const updateDownloadedPath = useDocumentStore((s) => s.updateDownloadedPath);
  const updateError = useDocumentStore((s) => s.updateError);
  const tabs = useDocumentStore((s) => s.tabs);

  const checkForUpdates = useDocumentStore((s) => s.checkForUpdates);
  const startUpdateDownload = useDocumentStore((s) => s.startUpdateDownload);
  const cancelUpdateDownload = useDocumentStore((s) => s.cancelUpdateDownload);
  const installDownloadedUpdate = useDocumentStore((s) => s.installDownloadedUpdate);
  const skipUpdateVersion = useDocumentStore((s) => s.skipUpdateVersion);

  if (!isOpen) return null;

  const hasUnsavedTabs = tabs.some((t) => t.isDirty);
  const currentVersion =
    updateInfo?.currentVersion || (typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.2.0');

  const openReleasePage = () => {
    const url = updateInfo?.releaseUrl || 'https://github.com/cichil/HMW-PDF-Studio/releases';
    if (window.electronAPI?.openExternalUrl) {
      void window.electronAPI.openExternalUrl(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div
      className="modal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !updateDownloading) setOpen(false);
      }}
    >
      <div
        className="modal-card"
        style={{ width: 540, maxWidth: 'calc(100vw - 32px)' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header Modal */}
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="popover-icon-chip mint" style={{ width: 34, height: 34 }}>
              <ArrowUpCircle size={18} />
            </span>
            <div>
              <h2 className="modal-title" style={{ margin: 0 }}>
                Pembaruan HMW PDF Studio
              </h2>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 1 }}>
                Versi terpasang saat ini: <strong>v{currentVersion}</strong>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="mini-icon-btn"
            onClick={() => setOpen(false)}
            disabled={updateDownloading}
            title="Tutup"
          >
            <X size={14} />
          </button>
        </div>

        {/* Body Modal */}
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {updateChecking ? (
            <div className="update-state-box">
              <Loader2 size={28} className="spin-icon" style={{ color: 'var(--sky-deep)' }} />
              <div style={{ fontWeight: 700, fontSize: 14 }}>
                Memeriksa pembaruan terbaru di GitHub...
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Menghubungi repositori resmi HMW Studios (`cichil/HMW-PDF-Studio`).
              </div>
            </div>
          ) : updateInfo?.status === 'offline' ? (
            <div className="update-state-box">
              <span className="popover-icon-chip peach" style={{ width: 42, height: 42 }}>
                <WifiOff size={20} />
              </span>
              <div style={{ fontWeight: 800, fontSize: 14 }}>Tidak Terhubung ke Internet</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', maxWidth: 380 }}>
                {updateInfo.errorMessage ||
                  'HMW PDF Studio tetap dapat digunakan 100% secara offline. Sambungkan internet kapan saja untuk mengecek pembaruan.'}
              </div>
            </div>
          ) : updateInfo?.hasUpdate ? (
            <>
              {/* Versi Lama -> Versi Baru */}
              <div className="update-version-banner">
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}>
                    VERSI BARU TERSEDIA
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      marginTop: 4,
                      fontSize: 15,
                      fontWeight: 900,
                    }}
                  >
                    <span style={{ opacity: 0.6 }}>v{currentVersion}</span>
                    <span>→</span>
                    <span
                      style={{
                        background: 'var(--mint)',
                        color: '#15161b',
                        padding: '2px 10px',
                        borderRadius: 9999,
                      }}
                    >
                      v{updateInfo.latestVersion}
                    </span>
                  </div>
                </div>

                <div style={{ textAlign: 'right', fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  {updateInfo.publishedAt && (
                    <div>Dirilis {formatReleaseDate(updateInfo.publishedAt)}</div>
                  )}
                  {updateInfo.asset && (
                    <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginTop: 2 }}>
                      {updateInfo.asset.fileName} ({formatSize(updateInfo.asset.sizeBytes)})
                    </div>
                  )}
                </div>
              </div>

              {/* Catatan Rilis */}
              {updateInfo.releaseNotes && (
                <div className="update-notes-box">
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em',
                      color: 'var(--text-muted)',
                      marginBottom: 6,
                    }}
                  >
                    Apa yang Baru di v{updateInfo.latestVersion}
                  </div>
                  <pre className="update-notes-pre">{updateInfo.releaseNotes}</pre>
                </div>
              )}

              {/* Progres Unduhan */}
              {updateDownloading && updateDownloadProgress && (
                <div className="update-progress-box">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  >
                    <span>Mengunduh pembaruan... ({updateDownloadProgress.percent}%)</span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {formatSize(updateDownloadProgress.transferredBytes)} /{' '}
                      {formatSize(updateDownloadProgress.totalBytes)}
                      {updateDownloadProgress.bytesPerSecond > 0
                        ? ` • ${formatSpeed(updateDownloadProgress.bytesPerSecond)}`
                        : ''}
                    </span>
                  </div>
                  <div className="update-progress-track">
                    <div
                      className="update-progress-fill"
                      style={{ width: `${Math.max(4, updateDownloadProgress.percent)}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Status Siap Pasang */}
              {updateDownloadedPath && !updateDownloading && (
                <div className="update-ready-box">
                  <CheckCircle2 size={18} style={{ color: 'var(--mint-icon)', flexShrink: 0 }} />
                  <div style={{ flex: 1, fontSize: 12 }}>
                    <div style={{ fontWeight: 800, color: 'var(--text-primary)' }}>
                      Unduhan selesai &amp; file aplikasi telah diverifikasi!
                    </div>
                    <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                      {updateInfo.isPortableMode
                        ? 'Klik Pasang & Mulai Ulang untuk mengganti file Portable .exe secara otomatis dan langsung membuka versi baru.'
                        : 'Klik Pasang & Mulai Ulang untuk menutup aplikasi dan langsung menjalankan Setup Installer versi baru.'}
                    </div>
                  </div>
                </div>
              )}

              {/* Peringatan Dokumen Belum Disimpan */}
              {updateDownloadedPath && hasUnsavedTabs && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '9px 12px',
                    borderRadius: 14,
                    background: 'var(--peach)',
                    color: '#15161b',
                    fontSize: 11.5,
                    fontWeight: 600,
                  }}
                >
                  <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                  <span>
                    Ada dokumen PDF yang belum disimpan. Sebaiknya tutup dialog ini dan simpan (Ctrl+S) terlebih dahulu sebelum memulai ulang.
                  </span>
                </div>
              )}

              {/* Info bila file .exe sedang dalam antrean build GitHub Actions */}
              {!updateInfo.asset && !updateDownloadedPath && (
                <div
                  style={{
                    padding: '10px 13px',
                    borderRadius: 14,
                    background: 'var(--sky)',
                    color: '#15161b',
                    fontSize: 12,
                  }}
                >
                  Rilis <strong>v{updateInfo.latestVersion}</strong> terdeteksi, namun file{' '}
                  <code>.exe</code> sedang diproses oleh GitHub Actions (biasanya 2–4 menit). Anda
                  bisa cek ulang sebentar lagi atau buka halaman rilis GitHub.
                </div>
              )}
            </>
          ) : (
            <div className="update-state-box">
              <span className="popover-icon-chip mint" style={{ width: 44, height: 44 }}>
                <CheckCircle2 size={22} />
              </span>
              <div style={{ fontWeight: 800, fontSize: 15 }}>
                {updateInfo?.isWindowsStore
                  ? 'Edisi Microsoft Store'
                  : 'HMW PDF Studio Sudah Versi Terbaru!'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {updateInfo?.isWindowsStore ? (
                  <>
                    Anda menggunakan <strong>v{currentVersion}</strong> dari Microsoft Store.
                    Pembaruan versi berikutnya dikelola dan dipasang otomatis oleh Microsoft Store.
                  </>
                ) : (
                  <>
                    Anda menggunakan <strong>v{currentVersion}</strong> (rilis terbaru dari HMW
                    Studios).
                  </>
                )}
              </div>
            </div>
          )}

          {updateError && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 14,
                background: 'var(--danger-soft)',
                color: 'var(--danger)',
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              {updateError}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div
          className="modal-footer"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
        >
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="tb-btn"
              onClick={openReleasePage}
              title="Buka halaman GitHub Releases di browser"
            >
              <ExternalLink size={14} />
              <span>GitHub Releases</span>
            </button>

            {updateInfo?.hasUpdate && !updateDownloading && !updateDownloadedPath && (
              <button
                type="button"
                className="tb-btn"
                onClick={() => skipUpdateVersion(updateInfo.latestVersion)}
                title="Jangan tampilkan notifikasi lagi untuk versi ini"
              >
                <span>Lewati v{updateInfo.latestVersion}</span>
              </button>
            )}

            {updateDownloadedPath && window.electronAPI && (
              <button
                type="button"
                className="tb-btn"
                onClick={() => void window.electronAPI?.showFileInFolder(updateDownloadedPath)}
                title="Tampilkan file .exe yang baru diunduh di Windows Explorer"
              >
                <FolderOpen size={14} />
                <span>Folder</span>
              </button>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            {updateDownloading ? (
              <button
                type="button"
                className="tb-btn danger"
                onClick={() => void cancelUpdateDownload()}
              >
                <span>Batalkan Unduhan</span>
              </button>
            ) : updateDownloadedPath ? (
              <button
                type="button"
                className="tb-btn primary"
                onClick={() => void installDownloadedUpdate()}
              >
                <Rocket size={14} />
                <span>Pasang &amp; Mulai Ulang</span>
              </button>
            ) : updateInfo?.hasUpdate && updateInfo.asset ? (
              <button
                type="button"
                className="tb-btn primary"
                onClick={() => void startUpdateDownload()}
              >
                <Download size={14} />
                <span>Unduh Update ({formatSize(updateInfo.asset.sizeBytes)})</span>
              </button>
            ) : (
              <button
                type="button"
                className="tb-btn primary"
                disabled={updateChecking}
                onClick={() => void checkForUpdates({ silent: false })}
              >
                <RefreshCw size={14} className={updateChecking ? 'spin-icon' : ''} />
                <span>Periksa Pembaruan</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
