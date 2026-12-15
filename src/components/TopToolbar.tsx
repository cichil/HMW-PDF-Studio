import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  ChevronDown,
  Columns2,
  Command,
  Crop,
  Download,
  FilePlus,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Hash,
  History,
  Image,
  ImageDown,
  LayoutGrid,
  Lock,
  LockOpen,
  Maximize2,
  Minimize2,
  Moon,
  MoonStar,
  PanelLeft,
  PencilLine,
  Printer,
  QrCode,
  RotateCcw,
  Save,
  ScanText,
  Scissors,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import type { MergePosition } from '@/types/pdf';
import hmwIconUrl from '@/assets/hmw-icon.png';

interface TopToolbarProps {
  onOpenPdf: () => void;
  onMergePdf: (position: MergePosition) => void;
  onSavePdf: (forceSaveAs: boolean) => void;
  onPrintPdf: () => void;
}

type HeaderPopover = 'save' | 'pro' | null;

export const TopToolbar: React.FC<TopToolbarProps> = ({
  onOpenPdf,
  onMergePdf,
  onSavePdf,
  onPrintPdf,
}) => {
  const pages = useDocumentStore((s) => s.pages);
  const isDirty = useDocumentStore((s) => s.isDirty);

  const editModeOpen = useDocumentStore((s) => s.editModeOpen);
  const toggleEditMode = useDocumentStore((s) => s.toggleEditMode);
  const focusMode = useDocumentStore((s) => s.focusMode);
  const toggleFocusMode = useDocumentStore((s) => s.toggleFocusMode);

  const theme = useDocumentStore((s) => s.theme);
  const toggleTheme = useDocumentStore((s) => s.toggleTheme);
  const nightPageFilter = useDocumentStore((s) => s.nightPageFilter);
  const toggleNightPageFilter = useDocumentStore((s) => s.toggleNightPageFilter);

  const sidebarOpen = useDocumentStore((s) => s.sidebarOpen);
  const toggleSidebar = useDocumentStore((s) => s.toggleSidebar);
  const propertiesOpen = useDocumentStore((s) => s.propertiesOpen);
  const toggleProperties = useDocumentStore((s) => s.toggleProperties);

  const searchOpen = useDocumentStore((s) => s.searchOpen);
  const setSearchOpen = useDocumentStore((s) => s.setSearchOpen);
  const setCommandPaletteOpen = useDocumentStore((s) => s.setCommandPaletteOpen);

  const setSplitModalOpen = useDocumentStore((s) => s.setSplitModalOpen);
  const setGridModalOpen = useDocumentStore((s) => s.setGridModalOpen);
  const setWordOcrModalOpen = useDocumentStore((s) => s.setWordOcrModalOpen);
  const setProtectModalOpen = useDocumentStore((s) => s.setProtectModalOpen);
  const setHistoryModalOpen = useDocumentStore((s) => s.setHistoryModalOpen);
  const setCompressModalOpen = useDocumentStore((s) => s.setCompressModalOpen);
  const setWatermarkModalOpen = useDocumentStore((s) => s.setWatermarkModalOpen);
  const openConvertSuiteModal = useDocumentStore((s) => s.openConvertSuiteModal);
  const setCropModalOpen = useDocumentStore((s) => s.setCropModalOpen);
  const setCompareModalOpen = useDocumentStore((s) => s.setCompareModalOpen);
  const setQrModalOpen = useDocumentStore((s) => s.setQrModalOpen);
  const setExtractImagesModalOpen = useDocumentStore((s) => s.setExtractImagesModalOpen);
  const autoRestoreSession = useDocumentStore((s) => s.autoRestoreSession);
  const setAutoRestoreSession = useDocumentStore((s) => s.setAutoRestoreSession);
  const autoOcrScannedPages = useDocumentStore((s) => s.autoOcrScannedPages);
  const setAutoOcrScannedPages = useDocumentStore((s) => s.setAutoOcrScannedPages);
  const showToast = useDocumentStore((s) => s.showToast);
  const setUpdateModalOpen = useDocumentStore((s) => s.setUpdateModalOpen);
  const checkForUpdates = useDocumentStore((s) => s.checkForUpdates);
  const updateInfo = useDocumentStore((s) => s.updateInfo);

  const securityConfig = useDocumentStore((s) => s.securityConfig);
  const watermarkConfig = useDocumentStore((s) => s.watermarkConfig);
  const pageNumberConfig = useDocumentStore((s) => s.pageNumberConfig);

  const [openMenu, setOpenMenu] = useState<HeaderPopover>(null);
  const headerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const hasActiveProBadges =
    securityConfig.enabled || watermarkConfig.enabled || pageNumberConfig.enabled;
  const appVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.1.0';

  const runAndClose = (fn: () => void) => {
    setOpenMenu(null);
    fn();
  };

  return (
    <header ref={headerRef} className="top-toolbar top-toolbar-clean">
      {/* KIRI: Identitas HMW PDF + Sidebar + Buka + Simpan */}
      <div className="toolbar-group">
        <button
          type="button"
          title={
            updateInfo?.hasUpdate
              ? `Pembaruan v${updateInfo.latestVersion} tersedia! Klik untuk melihat & update`
              : `HMW PDF Studio v${appVersion} — Klik untuk periksa pembaruan`
          }
          className="brand-header-chip"
          style={{ cursor: 'pointer' }}
          onClick={() =>
            runAndClose(() => {
              setUpdateModalOpen(true);
              if (!updateInfo?.hasUpdate) {
                void checkForUpdates({ silent: false });
              }
            })
          }
        >
          <img
            src={hmwIconUrl}
            alt="HMW PDF"
            style={{ width: 24, height: 24, borderRadius: 6, objectFit: 'contain' }}
          />
          <span className="brand-header-name">HMW PDF</span>
          {updateInfo?.hasUpdate ? (
            <span className="brand-header-update-pill">
              <ArrowUpCircle size={11} />
              <span>v{updateInfo.latestVersion}</span>
            </span>
          ) : (
            <span className="brand-header-ver">v{appVersion}</span>
          )}
        </button>

        <button
          type="button"
          className={`tb-btn icon-only ${sidebarOpen && !focusMode ? 'active' : ''}`}
          onClick={() => runAndClose(toggleSidebar)}
          title="Tampilkan / Sembunyikan Panel Halaman"
        >
          <PanelLeft size={15} />
        </button>

        <button
          type="button"
          className="tb-btn"
          onClick={() => runAndClose(onOpenPdf)}
          title="Buka Dokumen PDF (Ctrl+O)"
        >
          <FolderOpen size={15} />
          <span className="tb-label">Buka</span>
        </button>

        {/* Split Simpan + Menu Berkas (Simpan Sebagai, Cetak, Riwayat) */}
        <div className="popover-anchor" style={{ display: 'inline-flex', alignItems: 'center' }}>
          <button
            type="button"
            className={`tb-btn ${isDirty ? 'primary' : ''}`}
            style={{ borderTopRightRadius: 4, borderBottomRightRadius: 4, paddingRight: 9 }}
            onClick={() => runAndClose(() => onSavePdf(false))}
            disabled={pages.length === 0}
            title="Simpan Perubahan PDF (Ctrl+S)"
          >
            <Save size={14} />
            <span className="tb-label">{isDirty ? 'Simpan*' : 'Simpan'}</span>
          </button>
          <button
            type="button"
            className={`tb-btn icon-only ${isDirty ? 'primary' : ''} ${openMenu === 'save' ? 'active' : ''}`}
            style={{
              borderTopLeftRadius: 4,
              borderBottomLeftRadius: 4,
              padding: '0 7px',
              marginLeft: 1,
            }}
            onClick={() => setOpenMenu((m) => (m === 'save' ? null : 'save'))}
            title="Opsi Berkas (Simpan Sebagai, Cetak, Riwayat)"
          >
            <ChevronDown size={13} />
          </button>

          {openMenu === 'save' && (
            <div className="glass-popover compact-menu" style={{ left: 0, right: 'auto' }}>
              <button
                type="button"
                className="popover-item"
                onClick={() => runAndClose(() => onSavePdf(false))}
                disabled={pages.length === 0}
              >
                <span className="popover-icon-chip sky">
                  <Save size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Simpan PDF</div>
                  <div className="popover-item-desc">Ctrl+S</div>
                </div>
              </button>
              <button
                type="button"
                className="popover-item"
                onClick={() => runAndClose(() => onSavePdf(true))}
                disabled={pages.length === 0}
              >
                <span className="popover-icon-chip mint">
                  <Download size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Simpan Sebagai...</div>
                  <div className="popover-item-desc">Simpan salinan file baru (Ctrl+Shift+S)</div>
                </div>
              </button>
              <button
                type="button"
                className="popover-item"
                onClick={() => runAndClose(onPrintPdf)}
                disabled={pages.length === 0}
              >
                <span className="popover-icon-chip sky">
                  <Printer size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Cetak Dokumen (Print)</div>
                  <div className="popover-item-desc">Buka pratinjau cetak Windows (Ctrl+P)</div>
                </div>
              </button>
              <div className="popover-sep" />
              <button
                type="button"
                className="popover-item"
                onClick={() => runAndClose(() => setHistoryModalOpen(true))}
              >
                <span className="popover-icon-chip peach">
                  <History size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Riwayat Dokumen &amp; Timeline</div>
                  <div className="popover-item-desc">File terakhir &amp; riwayat perubahan (Ctrl+H)</div>
                </div>
              </button>
              <button
                type="button"
                className="popover-item"
                onClick={() =>
                  runAndClose(() => {
                    const next = !autoRestoreSession;
                    setAutoRestoreSession(next);
                    showToast(
                      next
                        ? 'Pemulihan Sesi Tab Otomatis diaktifkan.'
                        : 'Pemulihan Sesi Tab Otomatis dinonaktifkan.',
                      'info'
                    );
                  })
                }
              >
                <span className="popover-icon-chip mint">
                  <RotateCcw size={14} />
                </span>
                <div>
                  <div className="popover-item-title">
                    Pulihkan Sesi Tab Otomatis
                    <span className="inline-mini-badge">
                      {autoRestoreSession ? 'Aktif' : 'Mati'}
                    </span>
                  </div>
                  <div className="popover-item-desc">
                    Buka kembali tab &amp; halaman terakhir saat aplikasi dinyalakan
                  </div>
                </div>
              </button>
              <button
                type="button"
                className="popover-item"
                onClick={() =>
                  runAndClose(() => {
                    const next = !autoOcrScannedPages;
                    setAutoOcrScannedPages(next);
                    showToast(
                      next
                        ? 'Auto-OCR Halaman Scan Otomatis diaktifkan.'
                        : 'Auto-OCR Halaman Scan Otomatis dinonaktifkan.',
                      'info'
                    );
                  })
                }
              >
                <span className="popover-icon-chip sky">
                  <ScanText size={14} />
                </span>
                <div>
                  <div className="popover-item-title">
                    Auto-OCR Halaman Scan
                    <span className="inline-mini-badge">
                      {autoOcrScannedPages ? 'Aktif' : 'Mati'}
                    </span>
                  </div>
                  <div className="popover-item-desc">
                    Pindai teks, Zoom, &amp; kontak otomatis pada PDF hasil scan
                  </div>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="toolbar-divider" />

      {/* TENGAH: Dua Tombol Utama yang Jelas (Edit PDF + Alat Pro Popover) */}
      <div className="toolbar-group">
        <button
          type="button"
          className={`tb-btn ${editModeOpen ? 'active' : ''}`}
          onClick={() => runAndClose(toggleEditMode)}
          disabled={pages.length === 0}
          title="Tampilkan / Sembunyikan Bilah Alat Edit (Teks, Stabilo, Bentuk, Stempel, Sensor, TTD)"
        >
          <PencilLine size={14} />
          <span className="tb-label">{editModeOpen ? 'Sedang Edit' : 'Edit PDF'}</span>
        </button>

        {/* Popover Menu Alat Pro & Konversi */}
        <div className="popover-anchor">
          <button
            type="button"
            className={`tb-btn ${openMenu === 'pro' ? 'active' : ''}`}
            onClick={() => setOpenMenu((m) => (m === 'pro' ? null : 'pro'))}
            title="Buka Menu Alat Pro: Kompres, Watermark, Konversi Word/Excel/Gambar, Proteksi, Bandingkan"
          >
            <Sparkles size={14} style={{ color: openMenu === 'pro' ? undefined : 'var(--peach-deep)' }} />
            <span className="tb-label">Alat Pro</span>
            {hasActiveProBadges && <span className="pro-active-dot" />}
            <ChevronDown size={13} />
          </button>

          {openMenu === 'pro' && (
            <div className="glass-popover pro-mega-popover">
              <div className="pro-mega-grid">
                {/* Kolom 1: Halaman & Organisasi */}
                <div className="pro-mega-col">
                  <div className="pro-mega-heading">Halaman &amp; Organisasi</div>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => runAndClose(() => onMergePdf('after-active'))}
                    disabled={pages.length === 0}
                  >
                    <span className="popover-icon-chip sky">
                      <FilePlus size={14} />
                    </span>
                    <div>
                      <div className="popover-item-title">Gabung PDF (Merge)</div>
                      <div className="popover-item-desc">Sisipkan file PDF lain (Ctrl+M)</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => runAndClose(() => setSplitModalOpen(true))}
                    disabled={pages.length === 0}
                  >
                    <span className="popover-icon-chip peach">
                      <Scissors size={14} />
                    </span>
                    <div>
                      <div className="popover-item-title">Split / Ekstrak Halaman</div>
                      <div className="popover-item-desc">Pisahkan halaman tertentu (Ctrl+Shift+E)</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => runAndClose(() => setGridModalOpen(true))}
                    disabled={pages.length === 0}
                  >
                    <span className="popover-icon-chip mint">
                      <LayoutGrid size={14} />
                    </span>
                    <div>
                      <div className="popover-item-title">Kelola Grid Halaman</div>
                      <div className="popover-item-desc">Urutkan drag-drop &amp; hapus cepat (Ctrl+G)</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => runAndClose(() => setCropModalOpen(true))}
                    disabled={pages.length === 0}
                  >
                    <span className="popover-icon-chip sky">
                      <Crop size={14} />
                    </span>
                    <div>
                      <div className="popover-item-title">Potong Margin (Crop)</div>
                      <div className="popover-item-desc">Pangkas tepi putih halaman</div>
                    </div>
                  </button>
                </div>

                {/* Kolom 2: Konversi & OCR 300 DPI */}
                <div className="pro-mega-col">
                  <div className="pro-mega-heading">Konversi &amp; OCR 300 DPI</div>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => runAndClose(() => setWordOcrModalOpen(true))}
                    disabled={pages.length === 0}
                  >
                    <span className="popover-icon-chip sky">
                      <FileText size={14} />
                    </span>
                    <div>
                      <div className="popover-item-title">PDF ke Word (.docx)</div>
                      <div className="popover-item-desc">OCR 300 DPI + tabel 2D otomatis</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => runAndClose(() => openConvertSuiteModal('excel'))}
                    disabled={pages.length === 0}
                  >
                    <span className="popover-icon-chip mint">
                      <FileSpreadsheet size={14} />
                    </span>
                    <div>
                      <div className="popover-item-title">PDF ke Excel (.xlsx)</div>
                      <div className="popover-item-desc">Ekstrak tabel angka &amp; faktur</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => runAndClose(() => openConvertSuiteModal('pdf2img'))}
                  >
                    <span className="popover-icon-chip peach">
                      <Image size={14} />
                    </span>
                    <div>
                      <div className="popover-item-title">Gambar ↔ PDF (HD)</div>
                      <div className="popover-item-desc">Ekspor PNG/JPG atau gabung foto jadi PDF</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => runAndClose(() => openConvertSuiteModal('searchable'))}
                    disabled={pages.length === 0}
                  >
                    <span className="popover-icon-chip mint">
                      <ScanText size={14} />
                    </span>
                    <div>
                      <div className="popover-item-title">Searchable OCR PDF</div>
                      <div className="popover-item-desc">Suntik teks agar PDF scan bisa dicopy</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => runAndClose(() => setExtractImagesModalOpen(true))}
                    disabled={pages.length === 0}
                  >
                    <span className="popover-icon-chip sky">
                      <ImageDown size={14} />
                    </span>
                    <div>
                      <div className="popover-item-title">Ekstrak Gambar Asli PDF</div>
                      <div className="popover-item-desc">Unduh foto/logo tertanam resolusi penuh</div>
                    </div>
                  </button>
                </div>

                {/* Kolom 3: Optimasi, Keamanan & Bandingkan */}
                <div className="pro-mega-col">
                  <div className="pro-mega-heading">Optimasi &amp; Keamanan</div>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => runAndClose(() => setCompressModalOpen(true))}
                    disabled={pages.length === 0}
                  >
                    <span className="popover-icon-chip mint">
                      <Minimize2 size={14} />
                    </span>
                    <div>
                      <div className="popover-item-title">Kompres Ukuran PDF</div>
                      <div className="popover-item-desc">Perkecil file agar ringan diunggah</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => runAndClose(() => setWatermarkModalOpen(true))}
                    disabled={pages.length === 0}
                  >
                    <span className="popover-icon-chip sky">
                      <Hash size={14} />
                    </span>
                    <div>
                      <div className="popover-item-title">
                        Watermark &amp; No. Halaman
                        {(watermarkConfig.enabled || pageNumberConfig.enabled) && (
                          <span className="inline-mini-badge">Aktif</span>
                        )}
                      </div>
                      <div className="popover-item-desc">Cap teks/logo &amp; penomoran otomatis</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => runAndClose(() => setProtectModalOpen(true))}
                    disabled={pages.length === 0}
                  >
                    <span className="popover-icon-chip peach">
                      {securityConfig.enabled ? <Lock size={14} /> : <LockOpen size={14} />}
                    </span>
                    <div>
                      <div className="popover-item-title">
                        Proteksi Password (AES-256)
                        {securityConfig.enabled && (
                          <span className="inline-mini-badge">Terkunci</span>
                        )}
                      </div>
                      <div className="popover-item-desc">Kunci, atur izin, atau hapus sandi</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => runAndClose(() => setQrModalOpen(true))}
                    disabled={pages.length === 0}
                  >
                    <span className="popover-icon-chip mint">
                      <QrCode size={14} />
                    </span>
                    <div>
                      <div className="popover-item-title">Buat &amp; Tempel QR Code</div>
                      <div className="popover-item-desc">QR 600 DPI offline untuk link/TTE</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="popover-item"
                    onClick={() => runAndClose(() => setCompareModalOpen(true))}
                  >
                    <span className="popover-icon-chip sky">
                      <Columns2 size={14} />
                    </span>
                    <div>
                      <div className="popover-item-title">Bandingkan 2 PDF</div>
                      <div className="popover-item-desc">Cek beda piksel &amp; teks (Ctrl+Shift+C)</div>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="toolbar-spacer" />

      {/* KANAN: Aksi Cepat Ctrl+K, Cari Teks Ctrl+F, Mode Fokus, Tema & Properti */}
      <div className="toolbar-group">
        <button
          type="button"
          className="cmd-trigger-pill"
          onClick={() => runAndClose(() => setCommandPaletteOpen(true))}
          title="Cari & jalankan fitur apa saja dengan cepat (Ctrl+K)"
        >
          <Command size={13} />
          <span>Cari Fitur...</span>
          <kbd className="cmd-kbd">Ctrl K</kbd>
        </button>

        <button
          type="button"
          className={`tb-btn icon-only ${searchOpen ? 'active' : ''}`}
          onClick={() => runAndClose(() => setSearchOpen(!searchOpen))}
          disabled={pages.length === 0}
          title="Cari Teks & OCR Gambar di Dokumen (Ctrl+F)"
        >
          <Search size={15} />
        </button>

        <button
          type="button"
          className={`tb-btn icon-only ${focusMode ? 'active' : ''}`}
          onClick={() => runAndClose(toggleFocusMode)}
          disabled={pages.length === 0}
          title={
            focusMode
              ? 'Keluar Mode Baca Fokus (Ctrl+Shift+F)'
              : 'Mode Baca Fokus — Sembunyikan semua panel (Ctrl+Shift+F)'
          }
        >
          {focusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>

        <button
          type="button"
          className={`tb-btn icon-only ${nightPageFilter ? 'active' : ''}`}
          onClick={() => runAndClose(toggleNightPageFilter)}
          title="Filter Kertas Nyaman Mata (Mode Malam Kertas)"
        >
          <MoonStar size={14} />
        </button>

        <button
          type="button"
          className="tb-btn icon-only"
          onClick={() => runAndClose(toggleTheme)}
          title={theme === 'dark' ? 'Ganti ke Tema Terang' : 'Ganti ke Tema Gelap'}
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
        </button>

        <button
          type="button"
          className={`tb-btn icon-only ${propertiesOpen && !focusMode ? 'active' : ''}`}
          onClick={() => runAndClose(toggleProperties)}
          disabled={pages.length === 0}
          title="Tampilkan / Sembunyikan Panel Properti (Otomatis muncul saat mengedit)"
        >
          <SlidersHorizontal size={14} />
        </button>
      </div>
    </header>
  );
};
