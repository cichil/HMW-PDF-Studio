import React, { useEffect, useRef, useState } from 'react';
import type { VirtualPage } from '@/types/pdf';
import { getEffectiveRotation, getVisualPageDimensions } from '@/lib/coordinates';
import { renderPageToCanvas } from '@/lib/pdfLoader';
import { useDocumentStore } from '@/store/useDocumentStore';
import { FormFieldsLayer } from '@/components/FormFieldsLayer';
import { AnnotationLayer } from '@/components/AnnotationLayer';
import { SearchHighlightsLayer } from '@/components/SearchHighlightsLayer';

interface PdfPageCanvasProps {
  page: VirtualPage;
  pageNumber: number;
  scale: number;
  isActive: boolean;
  registerPageElement: (pageId: string, el: HTMLDivElement | null) => void;
}

export const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  page,
  pageNumber,
  scale,
  isActive,
  registerPageElement,
}) => {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [inViewportRange, setInViewportRange] = useState(pageNumber <= 3);

  const activeTool = useDocumentStore((s) => s.activeTool);
  const nightPageFilter = useDocumentStore((s) => s.nightPageFilter);
  const setActivePage = useDocumentStore((s) => s.setActivePage);

  const effectiveRotation = getEffectiveRotation(page.baseRotation, page.addedRotation);
  const { visualWidthPt, visualHeightPt } = getVisualPageDimensions(
    page.widthPt,
    page.heightPt,
    effectiveRotation
  );

  const visualWidthPx = Math.max(1, Math.floor(visualWidthPt * scale));
  const visualHeightPx = Math.max(1, Math.floor(visualHeightPt * scale));

  useEffect(() => {
    const el = shellRef.current;
    registerPageElement(page.id, el);
    return () => registerPageElement(page.id, null);
  }, [page.id, registerPageElement]);

  useEffect(() => {
    const el = shellRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setInViewportRange(entry.isIntersecting);
        }
      },
      { rootMargin: '700px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!inViewportRange || !canvasRef.current) return;
    let cancelFn: (() => void) | null = null;
    let cancelled = false;

    renderPageToCanvas({
      sourceDocId: page.sourceDocId,
      sourcePageIndex: page.sourcePageIndex,
      effectiveRotation,
      scale,
      canvas: canvasRef.current,
    })
      .then((handle) => {
        if (cancelled) {
          handle.cancel();
          return;
        }
        cancelFn = handle.cancel;
      })
      .catch(() => {
        // Abaikan pembatalan render
      });

    return () => {
      cancelled = true;
      cancelFn?.();
    };
  }, [
    inViewportRange,
    page.sourceDocId,
    page.sourcePageIndex,
    effectiveRotation,
    scale,
  ]);

  return (
    <div
      ref={shellRef}
      data-page-id={page.id}
      className={`pdf-page-shell ${isActive ? 'is-active' : ''}`}
      style={{
        width: visualWidthPx,
        height: visualHeightPx,
      }}
      onClick={() => {
        if (!isActive) {
          setActivePage(page.id, 'single');
        }
      }}
    >
      {inViewportRange ? (
        <canvas
          ref={canvasRef}
          className={`pdf-page-canvas ${nightPageFilter ? 'night-filter' : ''}`}
          style={{ display: 'block', width: visualWidthPx, height: visualHeightPx }}
        />
      ) : (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#94a3b8',
            fontSize: 13,
          }}
        >
          Halaman {pageNumber}
        </div>
      )}

      <SearchHighlightsLayer pageId={page.id} />

      <FormFieldsLayer
        page={page}
        effectiveRotation={effectiveRotation}
        interactive={activeTool === 'select'}
      />

      <AnnotationLayer
        page={page}
        visualWidthPx={visualWidthPx}
        visualHeightPx={visualHeightPx}
        scale={scale}
      />

      <div className="page-floating-badge">
        Halaman {pageNumber} {effectiveRotation !== 0 ? `• ${effectiveRotation}°` : ''}
      </div>
    </div>
  );
};
