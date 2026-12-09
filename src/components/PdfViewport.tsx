import React, { useCallback, useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import { getEffectiveRotation, getVisualPageDimensions } from '@/lib/coordinates';
import { PdfPageCanvas } from '@/components/PdfPageCanvas';

interface PdfViewportProps {
  registerPageElement: (pageId: string, el: HTMLDivElement | null) => void;
}

export const PdfViewport: React.FC<PdfViewportProps> = ({ registerPageElement }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const panDragRef = useRef<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  const pages = useDocumentStore((s) => s.pages);
  const activePageId = useDocumentStore((s) => s.activePageId);
  const zoom = useDocumentStore((s) => s.zoom);
  const fitMode = useDocumentStore((s) => s.fitMode);
  const setFitMode = useDocumentStore((s) => s.setFitMode);
  const setZoom = useDocumentStore((s) => s.setZoom);
  const activeTool = useDocumentStore((s) => s.activeTool);
  const setActiveTool = useDocumentStore((s) => s.setActiveTool);
  const pendingStampImage = useDocumentStore((s) => s.pendingStampImage);
  const setPendingStampImage = useDocumentStore((s) => s.setPendingStampImage);
  const setActivePage = useDocumentStore((s) => s.setActivePage);

  const recomputeFitZoom = useCallback(() => {
    if (fitMode === 'custom') return;
    const el = containerRef.current;
    if (!el || pages.length === 0) return;

    const targetPage = pages.find((p) => p.id === activePageId) ?? pages[0];
    const effRot = getEffectiveRotation(targetPage.baseRotation, targetPage.addedRotation);
    const { visualWidthPt, visualHeightPt } = getVisualPageDimensions(
      targetPage.widthPt,
      targetPage.heightPt,
      effRot
    );

    const availW = Math.max(240, el.clientWidth - 64);
    const availH = Math.max(240, el.clientHeight - 64);

    if (fitMode === 'fit-width') {
      const nextScale = availW / Math.max(1, visualWidthPt);
      if (Math.abs(nextScale - zoom) > 0.015) {
        setFitMode('fit-width', nextScale);
      }
    } else if (fitMode === 'fit-page') {
      const nextScale = Math.min(
        availW / Math.max(1, visualWidthPt),
        availH / Math.max(1, visualHeightPt)
      );
      if (Math.abs(nextScale - zoom) > 0.015) {
        setFitMode('fit-page', nextScale);
      }
    }
  }, [fitMode, pages, activePageId, zoom, setFitMode]);

  useEffect(() => {
    recomputeFitZoom();
  }, [recomputeFitZoom]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      recomputeFitZoom();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [recomputeFitZoom]);

  // Ctrl + Scroll untuk Zoom cepat
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
      setZoom(useDocumentStore.getState().zoom + delta);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setZoom]);

  // Sinkronisasi halaman aktif saat pengguna scroll manual
  const handleScroll = () => {
    const container = containerRef.current;
    if (!container) return;
    const centerLine = container.getBoundingClientRect().top + container.clientHeight * 0.36;
    const pageEls = container.querySelectorAll<HTMLElement>('[data-page-id]');
    let closestId: string | null = null;
    let bestDist = Infinity;

    pageEls.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top <= centerLine && rect.bottom >= centerLine) {
        closestId = el.dataset.pageId ?? null;
        bestDist = 0;
      } else {
        const dist = Math.min(
          Math.abs(rect.top - centerLine),
          Math.abs(rect.bottom - centerLine)
        );
        if (dist < bestDist) {
          bestDist = dist;
          closestId = el.dataset.pageId ?? null;
        }
      }
    });

    if (closestId && closestId !== useDocumentStore.getState().activePageId) {
      setActivePage(closestId, 'single');
    }
  };

  return (
    <main
      ref={containerRef}
      className={`pdf-viewport ${activeTool === 'pan' ? 'panning' : ''}`}
      onScroll={handleScroll}
      onPointerDown={(e) => {
        if (activeTool !== 'pan' || !containerRef.current) return;
        panDragRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          scrollLeft: containerRef.current.scrollLeft,
          scrollTop: containerRef.current.scrollTop,
        };
      }}
      onPointerMove={(e) => {
        if (!panDragRef.current || !containerRef.current) return;
        containerRef.current.scrollLeft =
          panDragRef.current.scrollLeft - (e.clientX - panDragRef.current.startX);
        containerRef.current.scrollTop =
          panDragRef.current.scrollTop - (e.clientY - panDragRef.current.startY);
      }}
      onPointerUp={() => {
        panDragRef.current = null;
      }}
    >
      {pendingStampImage && (
        <div className="stamp-placement-banner">
          <span>
            Klik pada area halaman mana saja untuk menempelkan{' '}
            {pendingStampImage.isSignature
              ? 'Tanda Tangan'
              : pendingStampImage.isStamp
                ? 'Stempel Bisnis'
                : 'Gambar'}
          </span>
          <button
            type="button"
            className="mini-icon-btn"
            onClick={() => {
              setPendingStampImage(null);
              setActiveTool('select');
            }}
            title="Batalkan"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {pages.map((page, idx) => (
        <PdfPageCanvas
          key={page.id}
          page={page}
          pageNumber={idx + 1}
          totalPages={pages.length}
          scale={zoom}
          isActive={page.id === activePageId}
          registerPageElement={registerPageElement}
        />
      ))}
    </main>
  );
};
