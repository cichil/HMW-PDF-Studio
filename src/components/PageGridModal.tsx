import React, { useEffect, useState } from 'react';
import {
  closestCenter,
  DndContext,
  DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  rectSortingStrategy,
  SortableContext,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Copy,
  FilePlus,
  GripVertical,
  RotateCcw,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import {
  getPageThumbnailDataUrl,
  peekCachedThumbnailDataUrl,
} from '@/lib/pdfLoader';
import { getEffectiveRotation } from '@/lib/coordinates';
import type { MergePosition, VirtualPage } from '@/types/pdf';

interface GridTileProps {
  page: VirtualPage;
  index: number;
  totalPages: number;
  isSelected: boolean;
  onSelect: (e: React.MouseEvent) => void;
  onRotate: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

const SortableGridTile: React.FC<GridTileProps> = ({
  page,
  index,
  totalPages,
  isSelected,
  onSelect,
  onRotate,
  onDuplicate,
  onDelete,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: page.id });
  const [thumb, setThumb] = useState(() => peekCachedThumbnailDataUrl(page, 175));
  const effRot = getEffectiveRotation(page.baseRotation, page.addedRotation);

  useEffect(() => {
    let alive = true;
    getPageThumbnailDataUrl(page, 175).then((url) => {
      if (alive) setThumb(url);
    });
    return () => {
      alive = false;
    };
  }, [page, effRot]);

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.55 : 1,
      }}
      className={`thumb-card ${isSelected ? 'selected' : ''}`}
      onClick={onSelect}
    >
      <div
        className="thumb-quick-actions"
        style={{ opacity: 1 }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="mini-icon-btn"
          title="Geser posisi halaman"
          {...attributes}
          {...listeners}
        >
          <GripVertical size={12} />
        </button>
        <button type="button" className="mini-icon-btn" title="Putar +90°" onClick={onRotate}>
          <RotateCw size={12} />
        </button>
        <button
          type="button"
          className="mini-icon-btn"
          title="Duplikat"
          onClick={onDuplicate}
        >
          <Copy size={12} />
        </button>
        <button
          type="button"
          className="mini-icon-btn danger"
          title="Hapus"
          disabled={totalPages <= 1}
          onClick={onDelete}
        >
          <Trash2 size={12} />
        </button>
      </div>

      <div className="thumb-preview-wrap" style={{ height: 180 }}>
        {thumb ? (
          <img src={thumb} alt={`Halaman ${index + 1}`} draggable={false} />
        ) : (
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Memuat...</span>
        )}
      </div>

      <div className="thumb-meta">
        <span className="thumb-page-num">Halaman {index + 1}</span>
        {effRot !== 0 && <span>{effRot}°</span>}
      </div>
    </div>
  );
};

interface PageGridModalProps {
  onMergePdf: (position: MergePosition) => void;
}

export const PageGridModal: React.FC<PageGridModalProps> = ({ onMergePdf }) => {
  const open = useDocumentStore((s) => s.gridModalOpen);
  const setOpen = useDocumentStore((s) => s.setGridModalOpen);
  const pages = useDocumentStore((s) => s.pages);
  const selectedPageIds = useDocumentStore((s) => s.selectedPageIds);
  const setActivePage = useDocumentStore((s) => s.setActivePage);
  const selectAllPages = useDocumentStore((s) => s.selectAllPages);
  const reorderPages = useDocumentStore((s) => s.reorderPages);
  const rotatePages = useDocumentStore((s) => s.rotatePages);
  const deletePages = useDocumentStore((s) => s.deletePages);
  const duplicatePage = useDocumentStore((s) => s.duplicatePage);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  if (!open) return null;

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      reorderPages(String(active.id), String(over.id));
    }
  };

  return (
    <div className="modal-overlay" onClick={() => setOpen(false)}>
      <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <h3 style={{ fontSize: 16, fontWeight: 700 }}>
              Kelola Halaman ({pages.length} Halaman • {selectedPageIds.length} Dipilih)
            </h3>

            <button type="button" className="tb-btn" onClick={selectAllPages}>
              Pilih Semua
            </button>
            <button
              type="button"
              className="tb-btn"
              onClick={() => rotatePages(selectedPageIds, -90)}
              disabled={selectedPageIds.length === 0}
            >
              <RotateCcw size={14} />
              <span>Putar Kiri</span>
            </button>
            <button
              type="button"
              className="tb-btn"
              onClick={() => rotatePages(selectedPageIds, 90)}
              disabled={selectedPageIds.length === 0}
            >
              <RotateCw size={14} />
              <span>Putar Kanan</span>
            </button>
            <button
              type="button"
              className="tb-btn danger"
              onClick={() => deletePages(selectedPageIds)}
              disabled={selectedPageIds.length === 0 || pages.length <= 1}
            >
              <Trash2 size={14} />
              <span>Hapus Terpilih</span>
            </button>
            <button
              type="button"
              className="tb-btn primary"
              onClick={() => onMergePdf('end')}
            >
              <FilePlus size={14} />
              <span>Gabung PDF Baru</span>
            </button>
          </div>

          <button type="button" className="mini-icon-btn" onClick={() => setOpen(false)}>
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={pages.map((p) => p.id)}
              strategy={rectSortingStrategy}
            >
              <div className="page-grid-container">
                {pages.map((page, index) => (
                  <SortableGridTile
                    key={page.id}
                    page={page}
                    index={index}
                    totalPages={pages.length}
                    isSelected={selectedPageIds.includes(page.id)}
                    onSelect={(e) => {
                      const mode =
                        e.ctrlKey || e.metaKey
                          ? 'toggle'
                          : e.shiftKey
                            ? 'range'
                            : 'single';
                      setActivePage(page.id, mode);
                    }}
                    onRotate={() => rotatePages([page.id], 90)}
                    onDuplicate={() => duplicatePage(page.id)}
                    onDelete={() => deletePages([page.id])}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        </div>

        <div className="modal-footer">
          <span style={{ marginRight: 'auto', fontSize: 12, color: 'var(--text-secondary)' }}>
            Tip: Tarik ikon titik enam pada kartu untuk menyusun ulang halaman, atau gunakan
            Ctrl+Klik / Shift+Klik untuk memilih beberapa halaman.
          </span>
          <button type="button" className="tb-btn primary" onClick={() => setOpen(false)}>
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
};
