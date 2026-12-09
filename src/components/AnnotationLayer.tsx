import React, { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { PageAnnotation, VirtualPage } from '@/types/pdf';
import { useDocumentStore } from '@/store/useDocumentStore';

interface AnnotationLayerProps {
  page: VirtualPage;
  visualWidthPx: number;
  visualHeightPx: number;
  scale: number;
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

function mapFontCssFamily(family: string): string {
  if (family === 'TimesRoman') return '"Times New Roman", Georgia, serif';
  if (family === 'Courier') return '"Courier New", Consolas, monospace';
  return 'Helvetica, Arial, "Segoe UI", sans-serif';
}

export const AnnotationLayer: React.FC<AnnotationLayerProps> = ({
  page,
  visualWidthPx,
  visualHeightPx,
  scale,
}) => {
  const layerRef = useRef<HTMLDivElement | null>(null);

  const activeTool = useDocumentStore((s) => s.activeTool);
  const toolStyles = useDocumentStore((s) => s.toolStyles);
  const pendingStampImage = useDocumentStore((s) => s.pendingStampImage);
  const setPendingStampImage = useDocumentStore((s) => s.setPendingStampImage);
  const setActiveTool = useDocumentStore((s) => s.setActiveTool);

  const selectedAnnotationId = useDocumentStore((s) => s.selectedAnnotationId);
  const setSelectedAnnotation = useDocumentStore((s) => s.setSelectedAnnotation);
  const addAnnotation = useDocumentStore((s) => s.addAnnotation);
  const updateAnnotation = useDocumentStore((s) => s.updateAnnotation);
  const deleteAnnotation = useDocumentStore((s) => s.deleteAnnotation);
  const commitHistoryCheckpoint = useDocumentStore((s) => s.commitHistoryCheckpoint);
  const setActivePage = useDocumentStore((s) => s.setActivePage);

  const [draftBox, setDraftBox] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);

  const [draftPath, setDraftPath] = useState<Array<{ x: number; y: number }> | null>(null);

  const dragStateRef = useRef<{
    mode: 'move' | 'resize';
    annotId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    origPoints?: Array<{ x: number; y: number }>;
  } | null>(null);

  const getNormalizedPoint = (clientX: number, clientY: number) => {
    const rect = layerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return { x: 0, y: 0 };
    }
    return {
      x: clamp01((clientX - rect.left) / rect.width),
      y: clamp01((clientY - rect.top) / rect.height),
    };
  };

  const handleLayerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setActivePage(page.id, 'single');

    // Jika pengguna sedang menempel gambar atau tanda tangan
    if (pendingStampImage && (activeTool === 'image' || activeTool === 'signature')) {
      e.stopPropagation();
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      const defaultW = pendingStampImage.isSignature ? 0.24 : 0.28;
      const pageAspect = Math.max(0.2, visualWidthPx / Math.max(1, visualHeightPx));
      const defaultH = Math.min(
        0.5,
        Math.max(0.05, (defaultW * pageAspect) / Math.max(0.2, pendingStampImage.aspectRatio))
      );
      const x = clamp01(Math.min(1 - defaultW, Math.max(0, pt.x - defaultW / 2)));
      const y = clamp01(Math.min(1 - defaultH, Math.max(0, pt.y - defaultH / 2)));

      addAnnotation(page.id, {
        id: `ann_${crypto.randomUUID()}`,
        type: 'image',
        x,
        y,
        width: defaultW,
        height: defaultH,
        orientation: 0,
        dataUrl: pendingStampImage.dataUrl,
        mimeType: pendingStampImage.mimeType,
        isSignature: pendingStampImage.isSignature,
        opacity: 1,
      });
      setPendingStampImage(null);
      setActiveTool('select');
      return;
    }

    if (activeTool === 'select') {
      if (e.target === layerRef.current) {
        setSelectedAnnotation(null);
      }
      return;
    }

    if (activeTool === 'pan') return;

    if (activeTool === 'text') {
      e.stopPropagation();
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      const w = 0.32;
      const h = 0.065;
      const x = Math.min(1 - w, pt.x);
      const y = Math.min(1 - h, pt.y);
      const newId = `ann_${crypto.randomUUID()}`;
      addAnnotation(page.id, {
        id: newId,
        type: 'text',
        x,
        y,
        width: w,
        height: h,
        orientation: 0,
        text: 'Ketik teks di sini',
        fontSizePt: toolStyles.fontSizePt,
        fontFamily: toolStyles.fontFamily,
        bold: toolStyles.bold,
        italic: toolStyles.italic,
        color: toolStyles.textColor,
        backgroundColor: toolStyles.textBgColor,
      });
      setActiveTool('select');
      setSelectedAnnotation(newId);
      return;
    }

    if (activeTool === 'whiteout' || activeTool === 'highlight') {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      setDraftBox({ startX: pt.x, startY: pt.y, currX: pt.x, currY: pt.y });
      return;
    }

    if (activeTool === 'draw') {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      setDraftPath([pt]);
    }
  };

  const handleLayerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current) {
      const ds = dragStateRef.current;
      const dx = (e.clientX - ds.startClientX) / Math.max(1, visualWidthPx);
      const dy = (e.clientY - ds.startClientY) / Math.max(1, visualHeightPx);

      if (ds.mode === 'move') {
        const nextX = Math.min(1 - ds.origW, Math.max(0, ds.origX + dx));
        const nextY = Math.min(1 - ds.origH, Math.max(0, ds.origY + dy));
        const actualDx = nextX - ds.origX;
        const actualDy = nextY - ds.origY;

        updateAnnotation(page.id, ds.annotId, (prev) => {
          if (prev.type === 'draw' && ds.origPoints) {
            return {
              ...prev,
              x: nextX,
              y: nextY,
              points: ds.origPoints.map((p) => ({
                x: clamp01(p.x + actualDx),
                y: clamp01(p.y + actualDy),
              })),
            };
          }
          return { ...prev, x: nextX, y: nextY };
        });
      } else {
        const nextW = Math.min(1 - ds.origX, Math.max(0.025, ds.origW + dx));
        const nextH = Math.min(1 - ds.origY, Math.max(0.02, ds.origH + dy));
        updateAnnotation(page.id, ds.annotId, (prev) => ({
          ...prev,
          width: nextW,
          height: nextH,
        }));
      }
      return;
    }

    if (draftBox) {
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      setDraftBox((prev) => (prev ? { ...prev, currX: pt.x, currY: pt.y } : null));
      return;
    }

    if (draftPath) {
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      setDraftPath((prev) => {
        if (!prev || prev.length === 0) return [pt];
        const last = prev[prev.length - 1];
        if (Math.hypot(pt.x - last.x, pt.y - last.y) < 0.0025) return prev;
        return [...prev, pt];
      });
    }
  };

  const handleLayerPointerUp = () => {
    if (dragStateRef.current) {
      dragStateRef.current = null;
      return;
    }

    if (draftBox && (activeTool === 'whiteout' || activeTool === 'highlight')) {
      const x = Math.min(draftBox.startX, draftBox.currX);
      const y = Math.min(draftBox.startY, draftBox.currY);
      const width = Math.max(0.015, Math.abs(draftBox.currX - draftBox.startX));
      const height = Math.max(0.012, Math.abs(draftBox.currY - draftBox.startY));
      setDraftBox(null);

      addAnnotation(page.id, {
        id: `ann_${crypto.randomUUID()}`,
        type: activeTool,
        x,
        y,
        width,
        height,
        orientation: 0,
        color:
          activeTool === 'whiteout'
            ? toolStyles.whiteoutColor
            : toolStyles.highlightColor,
        opacity: activeTool === 'whiteout' ? 1 : toolStyles.highlightOpacity,
      });
      return;
    }

    if (draftPath && activeTool === 'draw') {
      const pts = draftPath;
      setDraftPath(null);
      if (pts.length >= 2) {
        const xs = pts.map((p) => p.x);
        const ys = pts.map((p) => p.y);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);

        addAnnotation(page.id, {
          id: `ann_${crypto.randomUUID()}`,
          type: 'draw',
          x: minX,
          y: minY,
          width: Math.max(0.005, maxX - minX),
          height: Math.max(0.005, maxY - minY),
          orientation: 0,
          points: pts,
          color: toolStyles.drawColor,
          strokeWidthPt: toolStyles.drawStrokeWidthPt,
          opacity: 1,
        });
      }
    }
  };

  const startAnnotDrag = (
    e: React.PointerEvent,
    annot: PageAnnotation,
    mode: 'move' | 'resize'
  ) => {
    if (activeTool !== 'select') return;
    e.stopPropagation();
    setActivePage(page.id, 'single');
    setSelectedAnnotation(annot.id);
    commitHistoryCheckpoint();

    dragStateRef.current = {
      mode,
      annotId: annot.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: annot.x,
      origY: annot.y,
      origW: annot.width,
      origH: annot.height,
      origPoints: annot.type === 'draw' ? annot.points.map((p) => ({ ...p })) : undefined,
    };
  };

  // Saat mode 'select', layer utama pass-through agar form field PDF tetap bisa diklik,
  // sementara setiap .annotation-item tetap memiliki pointer-events: auto.
  const isPassThrough = activeTool === 'select' || activeTool === 'pan';

  const cursorStyle =
    pendingStampImage || activeTool === 'whiteout' || activeTool === 'highlight' || activeTool === 'draw'
      ? 'crosshair'
      : activeTool === 'text'
        ? 'text'
        : 'default';

  return (
    <div
      ref={layerRef}
      className={`annotation-layer ${isPassThrough && !dragStateRef.current ? 'pass-through' : ''}`}
      style={{
        cursor: cursorStyle,
        pointerEvents:
          !isPassThrough || Boolean(dragStateRef.current) ? 'auto' : 'none',
      }}
      onPointerDown={handleLayerPointerDown}
      onPointerMove={handleLayerPointerMove}
      onPointerUp={handleLayerPointerUp}
    >
      {/* SVG Vector Layer untuk Coretan Bebas */}
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${Math.max(1, visualWidthPx)} ${Math.max(1, visualHeightPx)}`}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        {page.annotations
          .filter((a) => a.type === 'draw')
          .map((annot) => {
            if (annot.type !== 'draw' || annot.points.length < 2) return null;
            const d = annot.points
              .map(
                (p, idx) =>
                  `${idx === 0 ? 'M' : 'L'} ${(p.x * visualWidthPx).toFixed(1)} ${(
                    p.y * visualHeightPx
                  ).toFixed(1)}`
              )
              .join(' ');
            return (
              <path
                key={annot.id}
                d={d}
                fill="none"
                stroke={annot.color}
                strokeWidth={Math.max(1, annot.strokeWidthPt * scale)}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={annot.opacity}
              />
            );
          })}

        {draftPath && draftPath.length >= 2 && (
          <path
            d={draftPath
              .map(
                (p, idx) =>
                  `${idx === 0 ? 'M' : 'L'} ${(p.x * visualWidthPx).toFixed(1)} ${(
                    p.y * visualHeightPx
                  ).toFixed(1)}`
              )
              .join(' ')}
            fill="none"
            stroke={toolStyles.drawColor}
            strokeWidth={Math.max(1, toolStyles.drawStrokeWidthPt * scale)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>

      {/* Draft Box Preview (Whiteout / Highlight) */}
      {draftBox && (
        <div
          style={{
            position: 'absolute',
            left: `${Math.min(draftBox.startX, draftBox.currX) * 100}%`,
            top: `${Math.min(draftBox.startY, draftBox.currY) * 100}%`,
            width: `${Math.abs(draftBox.currX - draftBox.startX) * 100}%`,
            height: `${Math.abs(draftBox.currY - draftBox.startY) * 100}%`,
            background:
              activeTool === 'whiteout'
                ? toolStyles.whiteoutColor
                : toolStyles.highlightColor,
            opacity: activeTool === 'whiteout' ? 0.92 : toolStyles.highlightOpacity,
            border: '1px dashed #2563eb',
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Interactive Annotation Elements */}
      {page.annotations.map((annot) => {
        const isSelected = selectedAnnotationId === annot.id;

        const baseStyle: React.CSSProperties = {
          left: `${annot.x * 100}%`,
          top: `${annot.y * 100}%`,
          width: `${annot.width * 100}%`,
          height: `${annot.height * 100}%`,
          cursor: activeTool === 'select' ? 'move' : 'default',
        };

        return (
          <div
            key={annot.id}
            className={`annotation-item ${isSelected ? 'selected' : ''}`}
            style={baseStyle}
            onPointerDown={(e) => startAnnotDrag(e, annot, 'move')}
          >
            {annot.type === 'whiteout' && (
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  background: annot.color,
                }}
              />
            )}

            {annot.type === 'highlight' && (
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  background: annot.color,
                  opacity: annot.opacity,
                  mixBlendMode: 'multiply',
                }}
              />
            )}

            {annot.type === 'image' && (
              <img
                src={annot.dataUrl}
                alt={annot.isSignature ? 'Tanda tangan' : 'Gambar'}
                draggable={false}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'fill',
                  opacity: annot.opacity,
                  transform:
                    annot.orientation !== 0 ? `rotate(${annot.orientation}deg)` : undefined,
                }}
              />
            )}

            {annot.type === 'text' && (
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  background:
                    annot.backgroundColor && annot.backgroundColor !== 'transparent'
                      ? annot.backgroundColor
                      : 'transparent',
                }}
              >
                <textarea
                  className="annot-inline-textarea"
                  value={annot.text}
                  onPointerDown={(e) => {
                    if (isSelected) {
                      e.stopPropagation();
                    }
                  }}
                  onFocus={() => setSelectedAnnotation(annot.id)}
                  onChange={(e) =>
                    updateAnnotation(page.id, annot.id, (prev) =>
                      prev.type === 'text' ? { ...prev, text: e.target.value } : prev
                    )
                  }
                  style={{
                    fontSize: `${Math.max(8, annot.fontSizePt * scale)}px`,
                    fontFamily: mapFontCssFamily(annot.fontFamily),
                    fontWeight: annot.bold ? 700 : 400,
                    fontStyle: annot.italic ? 'italic' : 'normal',
                    color: annot.color,
                  }}
                />
              </div>
            )}

            {isSelected && activeTool === 'select' && (
              <>
                <button
                  type="button"
                  className="annot-delete-pill"
                  title="Hapus anotasi ini (Delete)"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteAnnotation(page.id, annot.id);
                  }}
                >
                  <Trash2 size={12} />
                </button>

                {annot.type !== 'draw' && (
                  <div
                    className="annot-resize-handle"
                    title="Tarik untuk mengubah ukuran"
                    onPointerDown={(e) => startAnnotDrag(e, annot, 'resize')}
                  />
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
};
