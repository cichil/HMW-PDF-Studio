import React, { useEffect, useRef, useState } from 'react';
import { Link2, MessageSquare, ShieldAlert, Trash2, X } from 'lucide-react';
import type { PageAnnotation, VirtualPage } from '@/types/pdf';
import { consumePendingQuickFillText } from '@/lib/quickFillStamps';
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
  const editModeOpen = useDocumentStore((s) => s.editModeOpen);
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
    origArrow?: { startX: number; startY: number; endX: number; endY: number };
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

  const isDragBoxTool =
    activeTool === 'whiteout' ||
    activeTool === 'highlight' ||
    activeTool === 'rect' ||
    activeTool === 'ellipse' ||
    activeTool === 'arrow' ||
    activeTool === 'redact' ||
    activeTool === 'link';

  const handleLayerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setActivePage(page.id, 'single');

    // Menempel gambar, tanda tangan, simbol isi cepat (✓ / ✗ / ●), QR Code, atau stempel bisnis
    if (
      pendingStampImage &&
      (activeTool === 'image' || activeTool === 'signature' || activeTool === 'stamp')
    ) {
      e.stopPropagation();
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      const defaultW = pendingStampImage.isQuickMark
        ? 0.03
        : pendingStampImage.isQrCode
          ? 0.145
          : pendingStampImage.isStamp
            ? 0.25
            : pendingStampImage.isSignature
              ? 0.24
              : 0.28;
      const minH = pendingStampImage.isQuickMark ? 0.016 : 0.045;
      const pageAspect = Math.max(0.2, visualWidthPx / Math.max(1, visualHeightPx));
      const defaultH = Math.min(
        0.5,
        Math.max(minH, (defaultW * pageAspect) / Math.max(0.2, pendingStampImage.aspectRatio))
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
        isStamp: pendingStampImage.isStamp,
        opacity:
          pendingStampImage.isQuickMark || pendingStampImage.isQrCode
            ? 1
            : pendingStampImage.isStamp
              ? 0.92
              : 1,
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
      const quickText = consumePendingQuickFillText();
      const w = quickText ? 0.23 : 0.32;
      const h = quickText ? 0.042 : 0.065;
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
        text: quickText || 'Ketik teks di sini',
        fontSizePt: quickText ? 11.5 : toolStyles.fontSizePt,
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

    if (activeTool === 'note') {
      e.stopPropagation();
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      const w = 0.042;
      const h = 0.034;
      const x = Math.min(1 - w, Math.max(0, pt.x - w * 0.5));
      const y = Math.min(1 - h, Math.max(0, pt.y - h * 0.5));
      const newId = `ann_${crypto.randomUUID()}`;
      addAnnotation(page.id, {
        id: newId,
        type: 'note',
        x,
        y,
        width: w,
        height: h,
        orientation: 0,
        text: '',
        color: toolStyles.noteColor || '#ffd8c2',
        createdAt: Date.now(),
        isOpen: true,
      });
      setActiveTool('select');
      setSelectedAnnotation(newId);
      return;
    }

    if (isDragBoxTool) {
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
          if (prev.type === 'arrow' && ds.origArrow) {
            return {
              ...prev,
              x: nextX,
              y: nextY,
              startX: clamp01(ds.origArrow.startX + actualDx),
              startY: clamp01(ds.origArrow.startY + actualDy),
              endX: clamp01(ds.origArrow.endX + actualDx),
              endY: clamp01(ds.origArrow.endY + actualDy),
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

    if (draftBox && isDragBoxTool) {
      const x = Math.min(draftBox.startX, draftBox.currX);
      const y = Math.min(draftBox.startY, draftBox.currY);
      const width = Math.max(0.015, Math.abs(draftBox.currX - draftBox.startX));
      const height = Math.max(0.012, Math.abs(draftBox.currY - draftBox.startY));
      const { startX, startY, currX, currY } = draftBox;
      setDraftBox(null);

      if (activeTool === 'whiteout' || activeTool === 'highlight') {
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
      } else if (activeTool === 'rect' || activeTool === 'ellipse') {
        addAnnotation(page.id, {
          id: `ann_${crypto.randomUUID()}`,
          type: activeTool,
          x,
          y,
          width,
          height,
          orientation: 0,
          color: toolStyles.shapeColor,
          fillColor: toolStyles.shapeFillColor,
          strokeWidthPt: toolStyles.shapeStrokeWidthPt,
          opacity: 1,
        });
      } else if (activeTool === 'arrow') {
        const endX = Math.hypot(currX - startX, currY - startY) < 0.015 ? Math.min(1, startX + 0.08) : currX;
        const endY = Math.hypot(currX - startX, currY - startY) < 0.015 ? startY : currY;
        const bx = Math.min(startX, endX);
        const by = Math.min(startY, endY);
        addAnnotation(page.id, {
          id: `ann_${crypto.randomUUID()}`,
          type: 'arrow',
          x: bx,
          y: by,
          width: Math.max(0.02, Math.abs(endX - startX)),
          height: Math.max(0.02, Math.abs(endY - startY)),
          orientation: 0,
          startX,
          startY,
          endX,
          endY,
          color: toolStyles.shapeColor,
          strokeWidthPt: toolStyles.shapeStrokeWidthPt,
          opacity: 1,
        });
      } else if (activeTool === 'redact') {
        addAnnotation(page.id, {
          id: `ann_${crypto.randomUUID()}`,
          type: 'redact',
          x,
          y,
          width,
          height,
          orientation: 0,
          fillColor: toolStyles.redactColor || '#000000',
          overlayLabel: '',
        });
      } else if (activeTool === 'link') {
        const newId = `ann_${crypto.randomUUID()}`;
        addAnnotation(page.id, {
          id: newId,
          type: 'link',
          x,
          y,
          width: Math.max(0.05, width),
          height: Math.max(0.02, height),
          orientation: 0,
          linkKind: 'url',
          url: 'https://',
          targetPageNumber: 1,
          label: '',
          showBorder: true,
          color: '#2563eb',
        });
        setActiveTool('select');
        setSelectedAnnotation(newId);
      }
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

  const textareaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const autoFocusedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!selectedAnnotationId) return;
    if (autoFocusedIdsRef.current.has(selectedAnnotationId)) return;
    const annot = page.annotations.find((a) => a.id === selectedAnnotationId);
    if (annot && annot.type === 'text' && annot.isDirectEdit) {
      const el = textareaRefs.current.get(selectedAnnotationId);
      if (el) {
        autoFocusedIdsRef.current.add(selectedAnnotationId);
        el.focus();
        el.setSelectionRange(0, el.value.length);
      }
    }
  }, [selectedAnnotationId, page.annotations]);

  const startAnnotDrag = (
    e: React.PointerEvent,
    annot: PageAnnotation,
    mode: 'move' | 'resize'
  ) => {
    if (activeTool !== 'select' && activeTool !== 'edit-text') return;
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
      origArrow:
        annot.type === 'arrow'
          ? {
              startX: annot.startX ?? annot.x,
              startY: annot.startY ?? annot.y,
              endX: annot.endX ?? annot.x + annot.width,
              endY: annot.endY ?? annot.y + annot.height,
            }
          : undefined,
    };
  };

  const isPassThrough =
    activeTool === 'select' || activeTool === 'pan' || activeTool === 'edit-text';

  const cursorStyle =
    pendingStampImage || isDragBoxTool || activeTool === 'draw' || activeTool === 'note'
      ? 'crosshair'
      : activeTool === 'text'
        ? 'text'
        : 'default';

  const renderSvgArrow = (
    key: string,
    sxNorm: number,
    syNorm: number,
    exNorm: number,
    eyNorm: number,
    color: string,
    strokePt: number
  ) => {
    const sx = sxNorm * visualWidthPx;
    const sy = syNorm * visualHeightPx;
    const ex = exNorm * visualWidthPx;
    const ey = eyNorm * visualHeightPx;
    const sw = Math.max(1.5, strokePt * scale);
    const angle = Math.atan2(ey - sy, ex - sx);
    const headLen = Math.max(10, sw * 4.2);
    const spread = 0.48;
    const w1x = ex - headLen * Math.cos(angle - spread);
    const w1y = ey - headLen * Math.sin(angle - spread);
    const w2x = ex - headLen * Math.cos(angle + spread);
    const w2y = ey - headLen * Math.sin(angle + spread);

    return (
      <g key={key}>
        <line
          x1={sx}
          y1={sy}
          x2={ex}
          y2={ey}
          stroke={color}
          strokeWidth={sw}
          strokeLinecap="round"
        />
        <line
          x1={ex}
          y1={ey}
          x2={w1x}
          y2={w1y}
          stroke={color}
          strokeWidth={sw}
          strokeLinecap="round"
        />
        <line
          x1={ex}
          y1={ey}
          x2={w2x}
          y2={w2y}
          stroke={color}
          strokeWidth={sw}
          strokeLinecap="round"
        />
      </g>
    );
  };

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
      {/* SVG Vector Layer untuk Coretan Bebas & Panah */}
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

        {page.annotations
          .filter((a) => a.type === 'arrow')
          .map((annot) => {
            if (annot.type !== 'arrow') return null;
            return renderSvgArrow(
              annot.id,
              annot.startX ?? annot.x,
              annot.startY ?? annot.y + annot.height,
              annot.endX ?? annot.x + annot.width,
              annot.endY ?? annot.y,
              annot.color,
              annot.strokeWidthPt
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

        {draftBox &&
          activeTool === 'arrow' &&
          renderSvgArrow(
            'draft_arrow',
            draftBox.startX,
            draftBox.startY,
            draftBox.currX,
            draftBox.currY,
            toolStyles.shapeColor,
            toolStyles.shapeStrokeWidthPt
          )}
      </svg>

      {/* Draft Box Preview */}
      {draftBox && activeTool !== 'arrow' && (
        <div
          style={{
            position: 'absolute',
            left: `${Math.min(draftBox.startX, draftBox.currX) * 100}%`,
            top: `${Math.min(draftBox.startY, draftBox.currY) * 100}%`,
            width: `${Math.abs(draftBox.currX - draftBox.startX) * 100}%`,
            height: `${Math.abs(draftBox.currY - draftBox.startY) * 100}%`,
            borderRadius: activeTool === 'ellipse' ? '50%' : 2,
            background:
              activeTool === 'whiteout'
                ? toolStyles.whiteoutColor
                : activeTool === 'highlight'
                  ? toolStyles.highlightColor
                  : activeTool === 'redact'
                    ? 'rgba(220, 38, 38, 0.28)'
                    : 'transparent',
            opacity: activeTool === 'whiteout' ? 0.92 : activeTool === 'highlight' ? toolStyles.highlightOpacity : 1,
            border:
              activeTool === 'rect' || activeTool === 'ellipse'
                ? `${Math.max(1.5, toolStyles.shapeStrokeWidthPt * scale)}px solid ${toolStyles.shapeColor}`
                : activeTool === 'redact'
                  ? '2px solid #dc2626'
                  : '1px dashed #15161b',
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
          overflow: annot.type === 'note' ? 'visible' : undefined,
          zIndex: annot.type === 'note' && annot.isOpen ? 20 : undefined,
          pointerEvents: annot.type === 'link' && !editModeOpen ? 'none' : undefined,
        };

        return (
          <div
            key={annot.id}
            className={`annotation-item ${isSelected ? 'selected' : ''}`}
            style={baseStyle}
            onPointerDown={(e) => startAnnotDrag(e, annot, 'move')}
          >
            {annot.type === 'whiteout' && (
              <div style={{ width: '100%', height: '100%', background: annot.color }} />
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

            {annot.type === 'rect' && (
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  border: `${Math.max(1, annot.strokeWidthPt * scale)}px solid ${annot.color}`,
                  background:
                    annot.fillColor && annot.fillColor !== 'transparent'
                      ? `${annot.fillColor}40`
                      : 'transparent',
                  opacity: annot.opacity,
                }}
              />
            )}

            {annot.type === 'ellipse' && (
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  borderRadius: '50%',
                  border: `${Math.max(1, annot.strokeWidthPt * scale)}px solid ${annot.color}`,
                  background:
                    annot.fillColor && annot.fillColor !== 'transparent'
                      ? `${annot.fillColor}40`
                      : 'transparent',
                  opacity: annot.opacity,
                }}
              />
            )}

            {annot.type === 'redact' && (
              <div
                title="Area Sensor Permanen (True Redaction) — Teks di bawah kotak ini akan dihancurkan permanen saat disimpan"
                style={{
                  width: '100%',
                  height: '100%',
                  background:
                    'repeating-linear-gradient(-45deg, rgba(21,22,27,0.88), rgba(21,22,27,0.88) 7px, rgba(220,38,38,0.86) 7px, rgba(220,38,38,0.86) 14px)',
                  border: '2px solid #dc2626',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  color: '#ffffff',
                  fontSize: 10,
                  fontWeight: 800,
                  letterSpacing: '0.05em',
                  overflow: 'hidden',
                }}
              >
                <ShieldAlert size={12} />
                <span>SENSOR</span>
              </div>
            )}

            {annot.type === 'note' && (
              <div style={{ position: 'relative', width: '100%', height: '100%' }}>
                <button
                  type="button"
                  title="Klik untuk buka / tutup Sticky Note"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedAnnotation(annot.id);
                    updateAnnotation(page.id, annot.id, (prev) =>
                      prev.type === 'note' ? { ...prev, isOpen: !prev.isOpen } : prev
                    );
                  }}
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 9999,
                    border: '1.5px solid #15161b',
                    background: annot.color || '#ffd8c2',
                    color: '#15161b',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 6px 16px rgba(21,22,27,0.25)',
                    cursor: 'pointer',
                  }}
                >
                  <MessageSquare size={14} />
                </button>

                {annot.isOpen && (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      position: 'absolute',
                      top: 34,
                      left: annot.x > 0.68 ? 'auto' : 0,
                      right: annot.x > 0.68 ? 0 : 'auto',
                      width: 224,
                      padding: 10,
                      borderRadius: 18,
                      background: annot.color || '#ffd8c2',
                      border: '1px solid rgba(21,22,27,0.22)',
                      boxShadow: '0 18px 40px -12px rgba(21,22,27,0.38)',
                      color: '#15161b',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      zIndex: 35,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: 11,
                        fontWeight: 800,
                      }}
                    >
                      <span>Catatan Komentar</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateAnnotation(page.id, annot.id, (prev) =>
                            prev.type === 'note' ? { ...prev, isOpen: false } : prev
                          )
                        }
                        style={{
                          background: 'transparent',
                          border: 'none',
                          cursor: 'pointer',
                          color: '#15161b',
                          display: 'inline-flex',
                        }}
                      >
                        <X size={13} />
                      </button>
                    </div>
                    <textarea
                      value={annot.text}
                      placeholder="Tulis catatan di sini..."
                      onChange={(e) =>
                        updateAnnotation(page.id, annot.id, (prev) =>
                          prev.type === 'note' ? { ...prev, text: e.target.value } : prev
                        )
                      }
                      style={{
                        width: '100%',
                        minHeight: 68,
                        border: '1px solid rgba(21,22,27,0.14)',
                        borderRadius: 11,
                        background: 'rgba(255,255,255,0.62)',
                        color: '#15161b',
                        padding: '6px 8px',
                        fontSize: 12,
                        resize: 'vertical',
                        outline: 'none',
                        userSelect: 'text',
                      }}
                    />
                  </div>
                )}
              </div>
            )}

            {annot.type === 'image' && (
              <img
                src={annot.dataUrl}
                alt={annot.isSignature ? 'Tanda tangan' : annot.isStamp ? 'Stempel' : 'Gambar'}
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

            {annot.type === 'link' && (
              <div
                className="annot-link-box"
                style={{
                  width: '100%',
                  height: '100%',
                  borderBottom: annot.showBorder
                    ? `1.5px solid ${annot.color || '#2563eb'}`
                    : !editModeOpen
                      ? 'none'
                      : isSelected
                        ? '1.5px dashed #2563eb'
                        : '1px dashed rgba(37,99,235,0.45)',
                  background: !editModeOpen
                    ? 'transparent'
                    : isSelected
                      ? 'rgba(59, 130, 246, 0.14)'
                      : 'rgba(59, 130, 246, 0.06)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '0 4px',
                  fontSize: 10,
                  fontWeight: 700,
                  color: '#1d4ed8',
                  overflow: 'hidden',
                  whiteSpace: 'nowrap',
                }}
                title={
                  annot.linkKind === 'page'
                    ? `Tautan Internal → Halaman ${annot.targetPageNumber || 1}`
                    : `Tautan Web → ${annot.url || ''}`
                }
              >
                {editModeOpen && (
                  <>
                    <Link2 size={10} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {annot.linkKind === 'page'
                        ? `Hal. ${annot.targetPageNumber || 1}`
                        : annot.url && annot.url !== 'https://'
                          ? annot.url.replace(/^https?:\/\//, '')
                          : 'Isi URL di Properti →'}
                    </span>
                  </>
                )}
              </div>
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
                  boxShadow:
                    annot.isDirectEdit &&
                    annot.backgroundColor &&
                    annot.backgroundColor !== 'transparent'
                      ? `0 0 0 1.5px ${annot.backgroundColor}`
                      : undefined,
                }}
              >
                <textarea
                  ref={(el) => {
                    if (el) {
                      textareaRefs.current.set(annot.id, el);
                    } else {
                      textareaRefs.current.delete(annot.id);
                    }
                  }}
                  className={`annot-inline-textarea ${annot.isDirectEdit ? 'direct-edit' : ''}`}
                  value={annot.text}
                  placeholder={annot.isDirectEdit ? 'Kosongkan untuk menghapus teks lama...' : ''}
                  onPointerDown={(e) => {
                    if (isSelected || activeTool === 'edit-text') {
                      e.stopPropagation();
                    }
                  }}
                  onFocus={() => setSelectedAnnotation(annot.id)}
                  onChange={(e) => {
                    const nextText = e.target.value;
                    updateAnnotation(page.id, annot.id, (prev) => {
                      if (prev.type !== 'text') return prev;
                      if (!prev.isDirectEdit) {
                        return { ...prev, text: nextText };
                      }
                      const visualWidthPt = Math.max(72, visualWidthPx / Math.max(0.2, scale));
                      const visualHeightPt = Math.max(72, visualHeightPx / Math.max(0.2, scale));
                      const lines = nextText.split('\n');
                      const longestChars = Math.max(
                        1,
                        ...lines.map((l) => l.length)
                      );
                      const charFactor = prev.bold ? 0.62 : 0.56;
                      const neededWidthNorm = Math.min(
                        Math.max(0.03, 0.985 - prev.x),
                        (longestChars * prev.fontSizePt * charFactor + 8) / visualWidthPt
                      );
                      const neededHeightNorm = Math.min(
                        Math.max(0.016, 0.99 - prev.y),
                        (lines.length * prev.fontSizePt * 1.18 + 3) / visualHeightPt
                      );
                      return {
                        ...prev,
                        text: nextText,
                        width: Math.max(prev.width, neededWidthNorm),
                        height: Math.max(prev.height, neededHeightNorm),
                      };
                    });
                  }}
                  style={{
                    fontSize: `${Math.max(8, annot.fontSizePt * scale)}px`,
                    fontFamily: mapFontCssFamily(annot.fontFamily),
                    fontWeight: annot.bold ? 700 : 400,
                    fontStyle: annot.italic ? 'italic' : 'normal',
                    color: annot.color,
                    whiteSpace: annot.isDirectEdit ? 'pre' : undefined,
                  }}
                />
              </div>
            )}

            {isSelected && (activeTool === 'select' || activeTool === 'edit-text') && (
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

                {annot.type !== 'draw' && annot.type !== 'arrow' && annot.type !== 'note' && (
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
