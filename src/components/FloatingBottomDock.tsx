import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Maximize2,
  Minimize2,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';

interface FloatingBottomDockProps {
  onJumpToPageIndex: (zeroBasedIdx: number) => void;
}

export const FloatingBottomDock: React.FC<FloatingBottomDockProps> = ({
  onJumpToPageIndex,
}) => {
  const pages = useDocumentStore((s) => s.pages);
  const activePageId = useDocumentStore((s) => s.activePageId);
  const selectedPageIds = useDocumentStore((s) => s.selectedPageIds);
  const zoom = useDocumentStore((s) => s.zoom);
  const fitMode = useDocumentStore((s) => s.fitMode);
  const focusMode = useDocumentStore((s) => s.focusMode);

  const zoomIn = useDocumentStore((s) => s.zoomIn);
  const zoomOut = useDocumentStore((s) => s.zoomOut);
  const setFitMode = useDocumentStore((s) => s.setFitMode);
  const rotatePages = useDocumentStore((s) => s.rotatePages);
  const setGridModalOpen = useDocumentStore((s) => s.setGridModalOpen);
  const setFocusMode = useDocumentStore((s) => s.setFocusMode);

  const activeIndex = Math.max(
    0,
    pages.findIndex((p) => p.id === activePageId)
  );
  const [pageInput, setPageInput] = useState(String(activeIndex + 1));

  useEffect(() => {
    setPageInput(String(activeIndex + 1));
  }, [activeIndex]);

  if (pages.length === 0) return null;

  const targetPageIds =
    selectedPageIds.length > 0 ? selectedPageIds : activePageId ? [activePageId] : [];

  const commitPageInput = () => {
    const parsed = parseInt(pageInput, 10);
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= pages.length) {
      onJumpToPageIndex(parsed - 1);
    } else {
      setPageInput(String(activeIndex + 1));
    }
  };

  return (
    <div className="floating-bottom-dock-wrap">
      <div className="floating-bottom-dock">
        {/* Navigasi Halaman */}
        <div className="toolbar-group">
          <button
            type="button"
            className="dock-icon-btn"
            onClick={() => onJumpToPageIndex(Math.max(0, activeIndex - 1))}
            disabled={activeIndex <= 0}
            title="Halaman Sebelumnya"
          >
            <ChevronLeft size={15} />
          </button>

          <div className="dock-page-box">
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
            <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>
              / {pages.length}
            </span>
          </div>

          <button
            type="button"
            className="dock-icon-btn"
            onClick={() => onJumpToPageIndex(Math.min(pages.length - 1, activeIndex + 1))}
            disabled={activeIndex >= pages.length - 1}
            title="Halaman Berikutnya"
          >
            <ChevronRight size={15} />
          </button>
        </div>

        <div className="toolbar-divider" />

        {/* Zoom & Fit Mode */}
        <div className="toolbar-group">
          <button
            type="button"
            className="dock-icon-btn"
            onClick={zoomOut}
            title="Perkecil (Ctrl+-)"
          >
            <ZoomOut size={14} />
          </button>

          <span className="zoom-badge" style={{ minWidth: 44 }}>
            {Math.round(zoom * 100)}%
          </span>

          <button
            type="button"
            className="dock-icon-btn"
            onClick={zoomIn}
            title="Perbesar (Ctrl++)"
          >
            <ZoomIn size={14} />
          </button>

          <button
            type="button"
            className={`dock-icon-btn ${fitMode === 'fit-width' ? 'active' : ''}`}
            onClick={() => setFitMode('fit-width')}
            title="Pas Lebar Halaman (Ctrl+1)"
          >
            <Maximize2 size={13} />
          </button>

          <button
            type="button"
            className={`dock-icon-btn ${fitMode === 'fit-page' ? 'active' : ''}`}
            onClick={() => setFitMode('fit-page')}
            title="Pas Satu Halaman (Ctrl+0)"
          >
            <Minimize2 size={13} />
          </button>
        </div>

        <div className="toolbar-divider" />

        {/* Putar Cepat & Grid */}
        <div className="toolbar-group">
          <button
            type="button"
            className="dock-icon-btn"
            onClick={() => rotatePages(targetPageIds, -90)}
            disabled={targetPageIds.length === 0}
            title="Putar Kiri (-90°)"
          >
            <RotateCcw size={13} />
          </button>
          <button
            type="button"
            className="dock-icon-btn"
            onClick={() => rotatePages(targetPageIds, 90)}
            disabled={targetPageIds.length === 0}
            title="Putar Kanan (+90°)"
          >
            <RotateCw size={13} />
          </button>
          <button
            type="button"
            className="dock-icon-btn"
            onClick={() => setGridModalOpen(true)}
            title="Kelola Grid Halaman (Ctrl+G)"
          >
            <LayoutGrid size={14} />
          </button>
        </div>

        {focusMode && (
          <>
            <div className="toolbar-divider" />
            <button
              type="button"
              className="tb-btn active"
              style={{ height: 28, padding: '0 11px', fontSize: 11.5 }}
              onClick={() => setFocusMode(false)}
              title="Keluar dari Mode Baca Fokus (Ctrl+Shift+F)"
            >
              <span>Keluar Fokus</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};
