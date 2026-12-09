import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  FilePlus,
  FolderOpen,
  Hand,
  Highlighter,
  History,
  ImagePlus,
  LayoutGrid,
  Lock,
  LockOpen,
  Maximize2,
  Minimize2,
  Moon,
  MoonStar,
  MousePointer,
  PanelLeft,
  PanelRight,
  PenLine,
  PenTool,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  ScanText,
  Scissors,
  Search,
  Sun,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import type { MergePosition, ToolMode } from '@/types/pdf';
import hmwIconUrl from '@/assets/hmw-icon.png';

interface TopToolbarProps {
  onOpenPdf: () => void;
  onMergePdf: (position: MergePosition) => void;
  onSavePdf: (forceSaveAs: boolean) => void;
  onInsertImage: () => void;
  onJumpToPageIndex: (zeroBasedIdx: number) => void;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  onOpenPdf,
  onMergePdf,
  onSavePdf,
  onInsertImage,
  onJumpToPageIndex,
}) => {
  const pages = useDocumentStore((s) => s.pages);
  const activePageId = useDocumentStore((s) => s.activePageId);
  const selectedPageIds = useDocumentStore((s) => s.selectedPageIds);
  const isDirty = useDocumentStore((s) => s.isDirty);
  const past = useDocumentStore((s) => s.past);
  const future = useDocumentStore((s) => s.future);

  const activeTool = useDocumentStore((s) => s.activeTool);
  const setActiveTool = useDocumentStore((s) => s.setActiveTool);
  const undo = useDocumentStore((s) => s.undo);
  const redo = useDocumentStore((s) => s.redo);

  const rotatePages = useDocumentStore((s) => s.rotatePages);
  const deletePages = useDocumentStore((s) => s.deletePages);

  const zoom = useDocumentStore((s) => s.zoom);
  const fitMode = useDocumentStore((s) => s.fitMode);
  const zoomIn = useDocumentStore((s) => s.zoomIn);
  const zoomOut = useDocumentStore((s) => s.zoomOut);
  const setFitMode = useDocumentStore((s) => s.setFitMode);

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
  const setSignatureModalOpen = useDocumentStore((s) => s.setSignatureModalOpen);
  const setSplitModalOpen = useDocumentStore((s) => s.setSplitModalOpen);
  const setGridModalOpen = useDocumentStore((s) => s.setGridModalOpen);
  const setWordOcrModalOpen = useDocumentStore((s) => s.setWordOcrModalOpen);
  const setProtectModalOpen = useDocumentStore((s) => s.setProtectModalOpen);
  const setHistoryModalOpen = useDocumentStore((s) => s.setHistoryModalOpen);
  const securityConfig = useDocumentStore((s) => s.securityConfig);

  const activeIndex = Math.max(
    0,
    pages.findIndex((p) => p.id === activePageId)
  );
  const [pageInput, setPageInput] = useState(String(activeIndex + 1));

  useEffect(() => {
    setPageInput(String(activeIndex + 1));
  }, [activeIndex]);

  const targetPageIds =
    selectedPageIds.length > 0 ? selectedPageIds : activePageId ? [activePageId] : [];

  const handleSelectTool = (tool: ToolMode) => {
    if (tool === 'image') {
      onInsertImage();
      return;
    }
    if (tool === 'signature') {
      setSignatureModalOpen(true);
      return;
    }
    setActiveTool(tool);
  };

  const commitPageInput = () => {
    const parsed = parseInt(pageInput, 10);
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= pages.length) {
      onJumpToPageIndex(parsed - 1);
    } else {
      setPageInput(String(activeIndex + 1));
    }
  };

  return (
    <header className="top-toolbar">
      {/* Brand Chip + Panel & File Actions */}
      <div className="toolbar-group">
        <div
          title="HMW PDF Studio — by HMW Studios"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 7,
            padding: '0 10px 0 4px',
            height: 32,
            borderRadius: 9999,
            background: 'var(--bg-input-glass)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-primary)',
            fontWeight: 900,
            fontSize: 11.5,
            letterSpacing: '-0.02em',
            marginRight: 3,
          }}
        >
          <span
            style={{
              width: 24,
              height: 24,
              borderRadius: 9999,
              background: '#15161b',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <img
              src={hmwIconUrl}
              alt="HMW"
              style={{ width: 17, height: 17, objectFit: 'contain' }}
            />
          </span>
          <span>HMW PDF</span>
          <span
            style={{
              fontSize: 10,
              fontWeight: 800,
              color: '#15161b',
              background: '#ffd8c2',
              padding: '1px 7px',
              borderRadius: 9999,
            }}
          >
            v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.3.0'}
          </span>
        </div>

        <button
          type="button"
          className={`tb-btn ${sidebarOpen ? 'active' : ''}`}
          onClick={toggleSidebar}
          title="Tampilkan / Sembunyikan Panel Halaman"
        >
          <PanelLeft size={16} />
        </button>

        <button
          type="button"
          className="tb-btn"
          onClick={onOpenPdf}
          title="Buka Dokumen PDF (Ctrl+O)"
        >
          <FolderOpen size={16} />
          <span className="tb-label">Buka</span>
        </button>

        <button
          type="button"
          className="tb-btn"
          onClick={() => setHistoryModalOpen(true)}
          title="Buka Riwayat Dokumen & Riwayat Edit (Ctrl+H)"
        >
          <History size={16} />
          <span className="tb-label">Riwayat</span>
        </button>

        <button
          type="button"
          className="tb-btn"
          onClick={() => onMergePdf('after-active')}
          title="Gabungkan PDF lain setelah halaman aktif (Ctrl+M)"
        >
          <FilePlus size={16} />
          <span className="tb-label">Gabung PDF</span>
        </button>

        <button
          type="button"
          className="tb-btn"
          onClick={() => setSplitModalOpen(true)}
          disabled={pages.length === 0}
          title="Split atau Ekstrak Halaman PDF (Ctrl+Shift+E)"
        >
          <Scissors size={16} />
          <span className="tb-label">Split</span>
        </button>

        <button
          type="button"
          className="tb-btn"
          onClick={() => setWordOcrModalOpen(true)}
          disabled={pages.length === 0}
          title="Konversi PDF ke Microsoft Word (.docx) dengan OCR Offline (Ctrl+Shift+W)"
        >
          <ScanText size={16} />
          <span className="tb-label">Ke Word (OCR)</span>
        </button>

        <button
          type="button"
          className={`tb-btn ${securityConfig.enabled ? 'active' : ''}`}
          onClick={() => setProtectModalOpen(true)}
          disabled={pages.length === 0}
          title="Kunci PDF dengan Password atau Buka Kunci Password (Ctrl+Shift+P)"
        >
          {securityConfig.enabled ? <Lock size={15} /> : <LockOpen size={15} />}
          <span className="tb-label">
            {securityConfig.enabled ? 'Terkunci' : 'Proteksi'}
          </span>
        </button>

        <button
          type="button"
          className={`tb-btn ${isDirty ? 'primary' : ''}`}
          onClick={() => onSavePdf(false)}
          disabled={pages.length === 0}
          title="Simpan PDF (Ctrl+S)"
        >
          <Save size={16} />
          <span className="tb-label">Simpan</span>
        </button>

        <button
          type="button"
          className="tb-btn"
          onClick={() => onSavePdf(true)}
          disabled={pages.length === 0}
          title="Simpan Sebagai File Baru (Ctrl+Shift+S)"
        >
          <Download size={16} />
        </button>
      </div>

      <div className="toolbar-divider" />

      {/* Undo / Redo */}
      <div className="toolbar-group">
        <button
          type="button"
          className="tb-btn"
          onClick={undo}
          disabled={past.length === 0}
          title="Urungkan / Undo (Ctrl+Z)"
        >
          <Undo2 size={16} />
        </button>
        <button
          type="button"
          className="tb-btn"
          onClick={redo}
          disabled={future.length === 0}
          title="Ulangi / Redo (Ctrl+Y)"
        >
          <Redo2 size={16} />
        </button>
      </div>

      <div className="toolbar-divider" />

      {/* Edit & Annotation Tools */}
      <div className="toolbar-group">
        <button
          type="button"
          className={`tb-btn ${activeTool === 'select' ? 'active' : ''}`}
          onClick={() => handleSelectTool('select')}
          title="Pilih Anotasi & Isi Formulir PDF"
        >
          <MousePointer size={15} />
          <span className="tb-label">Pilih / Form</span>
        </button>

        <button
          type="button"
          className={`tb-btn ${activeTool === 'pan' ? 'active' : ''}`}
          onClick={() => handleSelectTool('pan')}
          title="Geser Halaman (Pan)"
        >
          <Hand size={15} />
        </button>

        <button
          type="button"
          className={`tb-btn ${activeTool === 'text' ? 'active' : ''}`}
          onClick={() => handleSelectTool('text')}
          title="Tambah Teks Baru"
        >
          <Type size={15} />
          <span className="tb-label">Teks</span>
        </button>

        <button
          type="button"
          className={`tb-btn ${activeTool === 'whiteout' ? 'active' : ''}`}
          onClick={() => handleSelectTool('whiteout')}
          title="Whiteout (Tutup Teks / Area Lama)"
        >
          <Eraser size={15} />
          <span className="tb-label">Whiteout</span>
        </button>

        <button
          type="button"
          className={`tb-btn ${activeTool === 'highlight' ? 'active' : ''}`}
          onClick={() => handleSelectTool('highlight')}
          title="Stabilo / Highlight"
        >
          <Highlighter size={15} />
          <span className="tb-label">Highlight</span>
        </button>

        <button
          type="button"
          className={`tb-btn ${activeTool === 'draw' ? 'active' : ''}`}
          onClick={() => handleSelectTool('draw')}
          title="Coretan Bebas (Freehand)"
        >
          <PenTool size={15} />
          <span className="tb-label">Coret</span>
        </button>

        <button
          type="button"
          className={`tb-btn ${activeTool === 'image' ? 'active' : ''}`}
          onClick={() => handleSelectTool('image')}
          title="Sisipkan Gambar (PNG/JPG)"
        >
          <ImagePlus size={15} />
          <span className="tb-label">Gambar</span>
        </button>

        <button
          type="button"
          className={`tb-btn ${activeTool === 'signature' ? 'active' : ''}`}
          onClick={() => handleSelectTool('signature')}
          title="Buat atau Tempel Tanda Tangan"
        >
          <PenLine size={15} />
          <span className="tb-label">Tanda Tangan</span>
        </button>
      </div>

      <div className="toolbar-divider" />

      {/* Page Operations: Rotate, Delete, Grid */}
      <div className="toolbar-group">
        <button
          type="button"
          className="tb-btn"
          onClick={() => rotatePages(targetPageIds, -90)}
          disabled={targetPageIds.length === 0}
          title="Putar Halaman Kiri (-90°)"
        >
          <RotateCcw size={15} />
        </button>
        <button
          type="button"
          className="tb-btn"
          onClick={() => rotatePages(targetPageIds, 90)}
          disabled={targetPageIds.length === 0}
          title="Putar Halaman Kanan (+90°)"
        >
          <RotateCw size={15} />
        </button>
        <button
          type="button"
          className="tb-btn danger"
          onClick={() => deletePages(targetPageIds)}
          disabled={targetPageIds.length === 0 || pages.length <= 1}
          title="Hapus Halaman Terpilih"
        >
          <Trash2 size={15} />
        </button>
        <button
          type="button"
          className="tb-btn"
          onClick={() => setGridModalOpen(true)}
          disabled={pages.length === 0}
          title="Kelola Halaman dalam Tampilan Grid Penuh (Ctrl+G)"
        >
          <LayoutGrid size={15} />
          <span className="tb-label">Grid</span>
        </button>
      </div>

      <div className="toolbar-spacer" />

      {/* Page Navigation & Zoom */}
      <div className="toolbar-group">
        <button
          type="button"
          className="tb-btn"
          onClick={() => onJumpToPageIndex(Math.max(0, activeIndex - 1))}
          disabled={activeIndex <= 0}
          title="Halaman Sebelumnya"
        >
          <ChevronLeft size={15} />
        </button>

        <div className="page-jump-box">
          <input
            type="text"
            className="page-jump-input"
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            onBlur={commitPageInput}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitPageInput();
            }}
            aria-label="Nomor halaman"
          />
          <span style={{ color: 'var(--text-muted)' }}>/ {pages.length}</span>
        </div>

        <button
          type="button"
          className="tb-btn"
          onClick={() => onJumpToPageIndex(Math.min(pages.length - 1, activeIndex + 1))}
          disabled={activeIndex >= pages.length - 1}
          title="Halaman Berikutnya"
        >
          <ChevronRight size={15} />
        </button>
      </div>

      <div className="toolbar-divider" />

      <div className="toolbar-group">
        <button type="button" className="tb-btn" onClick={zoomOut} title="Perkecil (Ctrl+-)">
          <ZoomOut size={15} />
        </button>
        <span className="zoom-badge">{Math.round(zoom * 100)}%</span>
        <button type="button" className="tb-btn" onClick={zoomIn} title="Perbesar (Ctrl++)">
          <ZoomIn size={15} />
        </button>
        <button
          type="button"
          className={`tb-btn ${fitMode === 'fit-width' ? 'active' : ''}`}
          onClick={() => setFitMode('fit-width')}
          title="Pas Lebar Layar"
        >
          <Maximize2 size={14} />
        </button>
        <button
          type="button"
          className={`tb-btn ${fitMode === 'fit-page' ? 'active' : ''}`}
          onClick={() => setFitMode('fit-page')}
          title="Pas Satu Halaman"
        >
          <Minimize2 size={14} />
        </button>
      </div>

      <div className="toolbar-divider" />

      {/* Search, Night Reading, Theme, Properties */}
      <div className="toolbar-group">
        <button
          type="button"
          className={`tb-btn ${searchOpen ? 'active' : ''}`}
          onClick={() => setSearchOpen(!searchOpen)}
          title="Cari Teks di Dokumen (Ctrl+F)"
        >
          <Search size={15} />
        </button>

        <button
          type="button"
          className={`tb-btn ${nightPageFilter ? 'active' : ''}`}
          onClick={toggleNightPageFilter}
          title="Mode Baca Malam (Balik Warna Kertas PDF)"
        >
          <MoonStar size={15} />
        </button>

        <button
          type="button"
          className="tb-btn"
          onClick={toggleTheme}
          title="Ganti Tema Aplikasi Gelap / Terang"
        >
          {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>

        <button
          type="button"
          className={`tb-btn ${propertiesOpen ? 'active' : ''}`}
          onClick={toggleProperties}
          title="Tampilkan / Sembunyikan Panel Properti"
        >
          <PanelRight size={16} />
        </button>
      </div>
    </header>
  );
};
