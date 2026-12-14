import React, { useEffect, useRef, useState } from 'react';
import type { VirtualPage } from '@/types/pdf';
import { getEffectiveRotation, getVisualPageDimensions } from '@/lib/coordinates';
import { renderPageToCanvas } from '@/lib/pdfLoader';
import {
  formatPageNumberLabelForIndex,
  hasActiveCropInsets,
  isPageInWatermarkScope,
} from '@/lib/pdfWatermarkAndNumbers';
import { useDocumentStore } from '@/store/useDocumentStore';
import { PdfTextLayer } from '@/components/PdfTextLayer';
import { PdfLinksLayer } from '@/components/PdfLinksLayer';
import { DirectTextEditLayer } from '@/components/DirectTextEditLayer';
import { FormFieldsLayer } from '@/components/FormFieldsLayer';
import { AnnotationLayer } from '@/components/AnnotationLayer';
import { SearchHighlightsLayer } from '@/components/SearchHighlightsLayer';

interface PdfPageCanvasProps {
  page: VirtualPage;
  pageNumber: number;
  totalPages: number;
  scale: number;
  isActive: boolean;
  registerPageElement: (pageId: string, el: HTMLDivElement | null) => void;
}

export const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  page,
  pageNumber,
  totalPages,
  scale,
  isActive,
  registerPageElement,
}) => {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [inViewportRange, setInViewportRange] = useState(pageNumber <= 3);
  const [canvasRenderTick, setCanvasRenderTick] = useState(0);

  const activeTool = useDocumentStore((s) => s.activeTool);
  const pendingStampImage = useDocumentStore((s) => s.pendingStampImage);
  const nightPageFilter = useDocumentStore((s) => s.nightPageFilter);
  const watermarkConfig = useDocumentStore((s) => s.watermarkConfig);
  const pageNumberConfig = useDocumentStore((s) => s.pageNumberConfig);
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
        handle.promise
          .then(() => {
            if (!cancelled) {
              setCanvasRenderTick((t) => t + 1);
            }
          })
          .catch(() => {});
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

  const pageIdx = pageNumber - 1;
  const showWatermark = isPageInWatermarkScope(pageIdx, totalPages, watermarkConfig);
  const pageNumLabel = formatPageNumberLabelForIndex(pageIdx, totalPages, pageNumberConfig);
  const hasCrop = hasActiveCropInsets(page.cropInsets);
  const crop = page.cropInsets;

  const wmAnchors =
    watermarkConfig.layout === 'tiled'
      ? [
          { x: '25%', y: '20%' },
          { x: '75%', y: '20%' },
          { x: '50%', y: '50%' },
          { x: '25%', y: '80%' },
          { x: '75%', y: '80%' },
        ]
      : [{ x: '50%', y: '50%' }];

  return (
    <div
      ref={shellRef}
      data-page-id={page.id}
      className={`pdf-page-shell ${isActive ? 'is-active' : ''}`}
      style={
        {
          width: visualWidthPx,
          height: visualHeightPx,
          '--scale-factor': String(scale),
          '--user-unit': '1',
          '--total-scale-factor': String(scale),
          '--scale-round-x': '1px',
          '--scale-round-y': '1px',
        } as React.CSSProperties
      }
      onMouseDown={() => {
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

      {/* Live Watermark Overlay */}
      {showWatermark && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            overflow: 'hidden',
            zIndex: 6,
          }}
        >
          {wmAnchors.map((anc, i) => (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: anc.x,
                top: anc.y,
                transform: `translate(-50%, -50%) rotate(${watermarkConfig.rotationDeg}deg)`,
                opacity: watermarkConfig.opacity,
                whiteSpace: 'nowrap',
              }}
            >
              {watermarkConfig.kind === 'text' ? (
                <span
                  style={{
                    fontSize: `${Math.max(
                      12,
                      (watermarkConfig.layout === 'tiled'
                        ? watermarkConfig.fontSizePt * 0.62
                        : watermarkConfig.fontSizePt) * scale
                    )}px`,
                    fontWeight: 800,
                    color: watermarkConfig.color,
                    fontFamily: 'Helvetica, Arial, sans-serif',
                    letterSpacing: '0.04em',
                  }}
                >
                  {watermarkConfig.text}
                </span>
              ) : watermarkConfig.imageDataUrl ? (
                <img
                  src={watermarkConfig.imageDataUrl}
                  alt="Watermark"
                  style={{
                    width:
                      visualWidthPx *
                      (watermarkConfig.layout === 'tiled' ? 0.22 : 0.38),
                    height: 'auto',
                  }}
                />
              ) : null}
            </div>
          ))}
        </div>
      )}

      {/* Live Automatic Page Number & Header/Footer Overlay */}
      {pageNumLabel && (
        <div
          style={{
            position: 'absolute',
            left: pageNumberConfig.position.endsWith('-left')
              ? `${pageNumberConfig.marginPt * scale}px`
              : pageNumberConfig.position.endsWith('-center')
                ? '50%'
                : 'auto',
            right: pageNumberConfig.position.endsWith('-right')
              ? `${pageNumberConfig.marginPt * scale}px`
              : 'auto',
            top: pageNumberConfig.position.startsWith('top-')
              ? `${pageNumberConfig.marginPt * scale * 0.75}px`
              : 'auto',
            bottom: pageNumberConfig.position.startsWith('bottom-')
              ? `${pageNumberConfig.marginPt * scale * 0.75}px`
              : 'auto',
            transform: pageNumberConfig.position.endsWith('-center')
              ? 'translateX(-50%)'
              : undefined,
            fontSize: `${Math.max(8, pageNumberConfig.fontSizePt * scale)}px`,
            color: pageNumberConfig.color,
            fontFamily: 'Helvetica, Arial, sans-serif',
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
            zIndex: 6,
          }}
        >
          {pageNumLabel}
        </div>
      )}

      <SearchHighlightsLayer pageId={page.id} />

      <PdfTextLayer
        page={page}
        effectiveRotation={effectiveRotation}
        scale={scale}
        visualWidthPx={visualWidthPx}
        visualHeightPx={visualHeightPx}
        inViewportRange={inViewportRange}
        interactive={activeTool === 'select' && !pendingStampImage}
        nightPageFilter={nightPageFilter}
      />

      <PdfLinksLayer
        page={page}
        effectiveRotation={effectiveRotation}
        inViewportRange={inViewportRange}
        interactive={activeTool === 'select' && !pendingStampImage}
        canvasRenderTick={canvasRenderTick}
        getCanvasElement={() => canvasRef.current}
      />

      <FormFieldsLayer
        page={page}
        effectiveRotation={effectiveRotation}
        interactive={activeTool === 'select'}
      />

      <DirectTextEditLayer
        page={page}
        effectiveRotation={effectiveRotation}
        visualWidthPx={visualWidthPx}
        visualHeightPx={visualHeightPx}
        scale={scale}
        inViewportRange={inViewportRange}
        getCanvasElement={() => canvasRef.current}
      />

      <AnnotationLayer
        page={page}
        visualWidthPx={visualWidthPx}
        visualHeightPx={visualHeightPx}
        scale={scale}
      />

      {/* Live Visual Crop Margin Overlay */}
      {hasCrop && crop && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 16,
          }}
        >
          {/* Empat sisi margin terpotong */}
          {crop.top > 0 && (
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: `${crop.top * 100}%`,
                background: 'rgba(21, 22, 27, 0.36)',
              }}
            />
          )}
          {crop.bottom > 0 && (
            <div
              style={{
                position: 'absolute',
                bottom: 0,
                left: 0,
                right: 0,
                height: `${crop.bottom * 100}%`,
                background: 'rgba(21, 22, 27, 0.36)',
              }}
            />
          )}
          {crop.left > 0 && (
            <div
              style={{
                position: 'absolute',
                top: `${crop.top * 100}%`,
                bottom: `${crop.bottom * 100}%`,
                left: 0,
                width: `${crop.left * 100}%`,
                background: 'rgba(21, 22, 27, 0.36)',
              }}
            />
          )}
          {crop.right > 0 && (
            <div
              style={{
                position: 'absolute',
                top: `${crop.top * 100}%`,
                bottom: `${crop.bottom * 100}%`,
                right: 0,
                width: `${crop.right * 100}%`,
                background: 'rgba(21, 22, 27, 0.36)',
              }}
            />
          )}
          <div
            style={{
              position: 'absolute',
              top: `${crop.top * 100}%`,
              left: `${crop.left * 100}%`,
              right: `${crop.right * 100}%`,
              bottom: `${crop.bottom * 100}%`,
              border: '1.5px dashed #3fae7a',
            }}
          />
        </div>
      )}

      <div className="page-floating-badge">
        Halaman {pageNumber}
        {effectiveRotation !== 0 ? ` • ${effectiveRotation}°` : ''}
        {hasCrop ? ' • Crop Aktif' : ''}
      </div>
    </div>
  );
};
