import React, { useEffect, useRef, useState } from 'react';
import {
  closestCenter,
  DndContext,
  DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Copy, FilePlus, GripVertical, RotateCw, Trash2 } from 'lucide-react';
import { useDocumentStore } from '@/store/useDocumentStore';
import {
  getPageThumbnailDataUrl,
  peekCachedThumbnailDataUrl,
} from '@/lib/pdfLoader';
import { getEffectiveRotation } from '@/lib/coordinates';
import type { MergePosition, PdfOutlineItem, VirtualPage } from '@/types/pdf';

interface SortableThumbCardProps {
  page: VirtualPage;
  index: number;
  totalPages: number;
  isActive: boolean;
  isSelected: boolean;
  sourceFileName: string;
  showSourceTag: boolean;
  onSelect: (e: React.MouseEvent) => void;
  onRotate: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

const SortableThumbCard: React.FC<SortableThumbCardProps> = ({
  page,
  index,
  totalPages,
  isActive,
  isSelected,
  sourceFileName,
  showSourceTag,
  onSelect,
  onRotate,
  onDuplicate,
  onDelete,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: page.id });

  const cardRef = useRef<HTMLDivElement | null>(null);
  const [thumbUrl, setThumbUrl] = useState<string>(() =>
    peekCachedThumbnailDataUrl(page, 175)
  );
  const [isVisible, setIsVisible] = useState(index < 8);
  const effectiveRotation = getEffectiveRotation(page.baseRotation, page.addedRotation);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || isVisible) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((en) => en.isIntersecting)) {
          setIsVisible(true);
          obs.disconnect();
        }
      },
      { rootMargin: '260px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [isVisible]);

  useEffect(() => {
    if (!isVisible) return;
    let alive = true;
    getPageThumbnailDataUrl(page, 175).then((url) => {
      if (alive) setThumbUrl(url);
    });
    return () => {
      alive = false;
    };
  }, [isVisible, page.sourceDocId, page.sourcePageIndex, effectiveRotation, page]);

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
    zIndex: isDragging ? 10 : 1,
  };

  return (
    <div
      ref={(node) => {
        setNodeRef(node);
        cardRef.current = node;
      }}
      style={style}
      className={`thumb-card ${isSelected ? 'selected' : ''} ${isActive ? 'active-page' : ''}`}
      onClick={onSelect}
    >
      <div className="thumb-quick-actions" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="mini-icon-btn"
          title="Geser urutan halaman"
          {...attributes}
          {...listeners}
        >
          <GripVertical size={12} />
        </button>
        <button
          type="button"
          className="mini-icon-btn"
          title="Putar +90°"
          onClick={onRotate}
        >
          <RotateCw size={12} />
        </button>
        <button
          type="button"
          className="mini-icon-btn"
          title="Duplikat halaman"
          onClick={onDuplicate}
        >
          <Copy size={12} />
        </button>
        <button
          type="button"
          className="mini-icon-btn danger"
          title="Hapus halaman"
          disabled={totalPages <= 1}
          onClick={onDelete}
        >
          <Trash2 size={12} />
        </button>
      </div>

      <div className="thumb-preview-wrap">
        {thumbUrl ? (
          <img src={thumbUrl} alt={`Halaman ${index + 1}`} draggable={false} />
        ) : (
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Memuat...</span>
        )}
      </div>

      <div className="thumb-meta">
        <span className="thumb-page-num">Hal. {index + 1}</span>
        {page.annotations.length > 0 && (
          <span
            style={{
              fontSize: 10,
              padding: '1px 5px',
              borderRadius: 999,
              background: 'var(--accent)',
              color: '#fff',
              fontWeight: 600,
            }}
          >
            {page.annotations.length} edit
          </span>
        )}
        {showSourceTag && (
          <span className="thumb-source-tag" title={sourceFileName}>
            {sourceFileName}
          </span>
        )}
      </div>
    </div>
  );
};

interface SidebarThumbnailsProps {
  onJumpToPageId: (pageId: string, multiMode?: 'single' | 'toggle' | 'range') => void;
  onMergePdf: (position: MergePosition) => void;
}

export const SidebarThumbnails: React.FC<SidebarThumbnailsProps> = ({
  onJumpToPageId,
  onMergePdf,
}) => {
  const [tab, setTab] = useState<'pages' | 'outline'>('pages');
  const pages = useDocumentStore((s) => s.pages);
  const sources = useDocumentStore((s) => s.sources);
  const activePageId = useDocumentStore((s) => s.activePageId);
  const selectedPageIds = useDocumentStore((s) => s.selectedPageIds);
  const reorderPages = useDocumentStore((s) => s.reorderPages);
  const rotatePages = useDocumentStore((s) => s.rotatePages);
  const deletePages = useDocumentStore((s) => s.deletePages);
  const duplicatePage = useDocumentStore((s) => s.duplicatePage);
  const selectAllPages = useDocumentStore((s) => s.selectAllPages);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      reorderPages(String(active.id), String(over.id));
    }
  };

  const allOutlines: PdfOutlineItem[] = [];
  for (const src of sources.values()) {
    if (src.outline.length > 0) {
      allOutlines.push(...src.outline);
    }
  }

  const handleOutlineClick = (item: PdfOutlineItem) => {
    const matching = pages.find(
      (p) => p.sourceDocId === item.sourceDocId && p.sourcePageIndex === item.sourcePageIndex
    );
    if (matching) {
      onJumpToPageId(matching.id, 'single');
    }
  };

  const renderOutlineTree = (items: PdfOutlineItem[], depth = 0): React.ReactNode => {
    return items.map((item, idx) => (
      <div key={`${item.sourceDocId}_${item.sourcePageIndex}_${idx}`}>
        <button
          type="button"
          className="tb-btn"
          style={{
            width: '100%',
            justifyContent: 'flex-start',
            paddingLeft: 8 + depth * 12,
            height: 28,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
          onClick={() => handleOutlineClick(item)}
          title={item.title}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.title}</span>
        </button>
        {item.items.length > 0 && renderOutlineTree(item.items, depth + 1)}
      </div>
    ));
  };

  return (
    <aside className="sidebar-left">
      <div className="sidebar-tabs">
        <button
          type="button"
          className={`sidebar-tab ${tab === 'pages' ? 'active' : ''}`}
          onClick={() => setTab('pages')}
        >
          Halaman ({pages.length})
        </button>
        <button
          type="button"
          className={`sidebar-tab ${tab === 'outline' ? 'active' : ''}`}
          onClick={() => setTab('outline')}
        >
          Daftar Isi
        </button>
      </div>

      {tab === 'pages' ? (
        <>
          <div className="sidebar-actions-bar">
            <span>{selectedPageIds.length} dipilih</span>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className="tb-btn"
                style={{ height: 24, padding: '0 6px', fontSize: 11 }}
                onClick={selectAllPages}
                title="Pilih semua halaman"
              >
                Pilih Semua
              </button>
              <button
                type="button"
                className="tb-btn"
                style={{ height: 24, padding: '0 6px', fontSize: 11 }}
                onClick={() => onMergePdf('end')}
                title="Tambah / Gabung PDF di akhir"
              >
                <FilePlus size={12} />
                <span>Tambah</span>
              </button>
            </div>
          </div>

          <div className="sidebar-scroll">
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={pages.map((p) => p.id)}
                strategy={verticalListSortingStrategy}
              >
                {pages.map((page, index) => {
                  const srcName = sources.get(page.sourceDocId)?.fileName ?? 'PDF';
                  return (
                    <SortableThumbCard
                      key={page.id}
                      page={page}
                      index={index}
                      totalPages={pages.length}
                      isActive={page.id === activePageId}
                      isSelected={selectedPageIds.includes(page.id)}
                      sourceFileName={srcName}
                      showSourceTag={sources.size > 1}
                      onSelect={(e) => {
                        const mode =
                          e.ctrlKey || e.metaKey
                            ? 'toggle'
                            : e.shiftKey
                              ? 'range'
                              : 'single';
                        onJumpToPageId(page.id, mode);
                      }}
                      onRotate={() => rotatePages([page.id], 90)}
                      onDuplicate={() => duplicatePage(page.id)}
                      onDelete={() => deletePages([page.id])}
                    />
                  );
                })}
              </SortableContext>
            </DndContext>
          </div>
        </>
      ) : (
        <div className="sidebar-scroll">
          {allOutlines.length === 0 ? (
            <div
              style={{
                padding: 16,
                textAlign: 'center',
                color: 'var(--text-muted)',
                fontSize: 12,
              }}
            >
              Dokumen ini tidak memiliki Daftar Isi (Bookmark).
            </div>
          ) : (
            renderOutlineTree(allOutlines)
          )}
        </div>
      )}
    </aside>
  );
};
