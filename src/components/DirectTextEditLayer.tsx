import React, { useEffect, useState } from 'react';
import { PenLine } from 'lucide-react';
import type { RotationAngle, TextAnnotation, VirtualPage } from '@/types/pdf';
import {
  getEditableTextLinesForPage,
  sampleCanvasPaperAndInkColors,
  type EditablePdfTextLine,
} from '@/lib/pdfDirectEditAndLinks';
import { useDocumentStore } from '@/store/useDocumentStore';

interface DirectTextEditLayerProps {
  page: VirtualPage;
  effectiveRotation: RotationAngle;
  visualWidthPx: number;
  visualHeightPx: number;
  scale: number;
  inViewportRange: boolean;
  getCanvasElement: () => HTMLCanvasElement | null;
}

function isLineAlreadyEdited(line: EditablePdfTextLine, page: VirtualPage): boolean {
  const cx = line.box.x + line.box.width * 0.5;
  const cy = line.box.y + line.box.height * 0.5;
  return page.annotations.some((ann) => {
    if (ann.type !== 'text' || !ann.isDirectEdit) return false;
    return (
      cx >= ann.x - 0.004 &&
      cx <= ann.x + ann.width + 0.004 &&
      cy >= ann.y - 0.004 &&
      cy <= ann.y + ann.height + 0.004
    );
  });
}

export const DirectTextEditLayer: React.FC<DirectTextEditLayerProps> = ({
  page,
  effectiveRotation,
  inViewportRange,
  getCanvasElement,
}) => {
  const [lines, setLines] = useState<EditablePdfTextLine[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const activeTool = useDocumentStore((s) => s.activeTool);
  const addAnnotation = useDocumentStore((s) => s.addAnnotation);
  const setSelectedAnnotation = useDocumentStore((s) => s.setSelectedAnnotation);
  const setActivePage = useDocumentStore((s) => s.setActivePage);

  const isEditMode = activeTool === 'edit-text';

  useEffect(() => {
    if (!isEditMode || !inViewportRange) {
      setLines([]);
      return;
    }
    let alive = true;
    getEditableTextLinesForPage(page, effectiveRotation).then((detected) => {
      if (alive) {
        setLines(detected);
      }
    });
    return () => {
      alive = false;
    };
  }, [isEditMode, inViewportRange, page, effectiveRotation]);

  if (!isEditMode || !inViewportRange) return null;

  const visibleLines = lines.filter((l) => !isLineAlreadyEdited(l, page));

  const handleActivateLineEdit = (line: EditablePdfTextLine, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    setActivePage(page.id, 'single');
    const canvas = getCanvasElement();
    const sampled = sampleCanvasPaperAndInkColors(canvas, line.box);

    // Beri sedikit ruang ekstra di kanan agar pengguna leluasa mengetik kata pengganti yang sedikit lebih panjang
    const minExtraWidth = Math.max(line.box.width * 1.12, line.box.width + 0.035);
    const maxAvailWidth = Math.max(0.02, 0.992 - line.box.x);
    const editWidth = Math.min(maxAvailWidth, minExtraWidth);
    const editHeight = Math.min(1 - line.box.y, Math.max(line.box.height * 1.08, 0.016));

    const newId = `ann_${crypto.randomUUID()}`;
    const directAnnot: TextAnnotation = {
      id: newId,
      type: 'text',
      x: line.box.x,
      y: line.box.y,
      width: editWidth,
      height: editHeight,
      orientation: 0,
      text: line.text,
      originalText: line.text,
      isDirectEdit: true,
      fontSizePt: line.fontSizePt,
      fontFamily: line.fontFamily,
      bold: line.bold,
      italic: line.italic,
      color: sampled.textColor,
      backgroundColor: sampled.backgroundColor,
    };

    addAnnotation(page.id, directAnnot);
    setSelectedAnnotation(newId);
  };

  return (
    <div className="direct-text-edit-layer">
      {visibleLines.length === 0 && (
        <div className="direct-edit-empty-hint">
          Halaman ini belum memiliki teks digital. Jika berupa gambar scan, klik &ldquo;Aktifkan Blok Teks OCR&rdquo; di mode Pilih terlebih dahulu.
        </div>
      )}

      {visibleLines.map((line) => {
        const isHovered = hoveredId === line.id;
        return (
          <div
            key={line.id}
            role="button"
            tabIndex={0}
            className={`direct-text-line-box ${isHovered ? 'is-hovered' : ''}`}
            style={{
              left: `${line.box.x * 100}%`,
              top: `${line.box.y * 100}%`,
              width: `${Math.max(0.012, line.box.width) * 100}%`,
              height: `${Math.max(0.013, line.box.height) * 100}%`,
            }}
            title={`Klik untuk ubah teks langsung: "${line.text}"`}
            onMouseEnter={() => setHoveredId(line.id)}
            onMouseLeave={() => setHoveredId((prev) => (prev === line.id ? null : prev))}
            onClick={(e) => handleActivateLineEdit(line, e)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                handleActivateLineEdit(line, e as unknown as React.MouseEvent);
              }
            }}
          >
            {isHovered && (
              <span className="direct-text-hover-badge">
                <PenLine size={10} />
                <span>Ubah</span>
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
};
