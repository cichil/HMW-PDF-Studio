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
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FilePlus,
  GripVertical,
  Pencil,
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
  const [newBookmarkTitle, setNewBookmarkTitle] = useState('');
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [editingBookmarkTitle, setEditingBookmarkTitle] = useState('');

  const pages = useDocumentStore((s) => s.pages);
  const sources = useDocumentStore((s) => s.sources);
  const activePageId = useDocumentStore((s) => s.activePageId);
  const selectedPageIds = useDocumentStore((s) => s.selectedPageIds);
  const customBookmarks = useDocumentStore((s) => s.customBookmarks);
  const reorderPages = useDocumentStore((s) => s.reorderPages);
  const rotatePages = useDocumentStore((s) => s.rotatePages);
  const deletePages = useDocumentStore((s) => s.deletePages);
  const duplicatePage = useDocumentStore((s) => s.duplicatePage);
  const selectAllPages = useDocumentStore((s) => s.selectAllPages);
  const addBookmark = useDocumentStore((s) => s.addBookmark);
  const updateBookmark = useDocumentStore((s) => s.updateBookmark);
  const deleteBookmark = useDocumentStore((s) => s.deleteBookmark);
  const moveBookmark = useDocumentStore((s) => s.moveBookmark);
  const showToast = useDocumentStore((s) => s.showToast);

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

  const activePageNumber = Math.max(
    1,
    pages.findIndex((p) => p.id === activePageId) + 1
  );

  const handleAddBookmarkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetPageId = activePageId || pages[0]?.id;
    if (!targetPageId) return;
    const title = newBookmarkTitle.trim() || `Halaman ${activePageNumber}`;
    addBookmark(title, targetPageId);
    setNewBookmarkTitle('');
    showToast(`Bookmark "${title}" ditambahkan ke Hal. ${activePageNumber}`, 'success');
  };

  const commitBookmarkRename = (id: string) => {
    const clean = editingBookmarkTitle.trim();
    if (clean) {
      updateBookmark(id, { title: clean });
    }
    setEditingBookmarkId(null);
    setEditingBookmarkTitle('');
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
          Daftar Isi{customBookmarks.length > 0 ? ` (${customBookmarks.length})` : ''}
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
        <>
          <form className="bookmark-creator-bar" onSubmit={handleAddBookmarkSubmit}>
            <input
              type="text"
              className="prop-input bookmark-title-input"
              placeholder={`Judul bab (Hal. ${activePageNumber})...`}
              value={newBookmarkTitle}
              onChange={(e) => setNewBookmarkTitle(e.target.value)}
            />
            <button
              type="submit"
              className="tb-btn primary"
              style={{ height: 28, padding: '0 9px', fontSize: 11, flexShrink: 0 }}
              title={`Tambahkan halaman aktif (Hal. ${activePageNumber}) ke Daftar Isi PDF`}
            >
              <BookmarkPlus size={12} />
              <span>+Hal.{activePageNumber}</span>
            </button>
          </form>

          <div className="sidebar-scroll">
            {customBookmarks.length === 0 ? (
              <div className="bookmark-empty-box">
                <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
                  Belum ada Daftar Isi (Bookmark)
                </div>
                <div>
                  Ketik nama bab di atas lalu klik <strong>+Hal.{activePageNumber}</strong>. Daftar
                  Isi akan tersimpan permanen di PDF (terbaca di Adobe Acrobat, Edge, &amp; Chrome).
                </div>
              </div>
            ) : (
              <div className="bookmark-list">
                {customBookmarks.map((bm, idx) => {
                  const pageIdx = pages.findIndex((p) => p.id === bm.pageId);
                  const pageNum = pageIdx >= 0 ? pageIdx + 1 : 1;
                  const isCurrent = bm.pageId === activePageId;
                  const isEditing = editingBookmarkId === bm.id;

                  return (
                    <div
                      key={bm.id}
                      className={`bookmark-item-row ${isCurrent ? 'is-current' : ''}`}
                    >
                      {isEditing ? (
                        <div className="bookmark-edit-inline">
                          <input
                            type="text"
                            className="prop-input"
                            style={{ height: 24, fontSize: 11.5, flex: 1, minWidth: 0 }}
                            value={editingBookmarkTitle}
                            autoFocus
                            onChange={(e) => setEditingBookmarkTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitBookmarkRename(bm.id);
                              if (e.key === 'Escape') setEditingBookmarkId(null);
                            }}
                          />
                          <button
                            type="button"
                            className="mini-icon-btn"
                            title="Simpan judul"
                            onClick={() => commitBookmarkRename(bm.id)}
                          >
                            <Check size={11} />
                          </button>
                          <button
                            type="button"
                            className="mini-icon-btn"
                            title="Batal"
                            onClick={() => setEditingBookmarkId(null)}
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="bookmark-jump-btn"
                            onClick={() => {
                              if (pageIdx >= 0) {
                                onJumpToPageId(bm.pageId, 'single');
                              }
                            }}
                            title={`${bm.title} (Lompat ke Halaman ${pageNum})`}
                          >
                            <span className="bookmark-item-title">{bm.title}</span>
                            <span className="bookmark-page-pill">Hal. {pageNum}</span>
                          </button>

                          <div className="bookmark-row-actions">
                            <button
                              type="button"
                              className="mini-icon-btn"
                              title="Ubah judul bookmark"
                              onClick={() => {
                                setEditingBookmarkId(bm.id);
                                setEditingBookmarkTitle(bm.title);
                              }}
                            >
                              <Pencil size={10} />
                            </button>
                            <button
                              type="button"
                              className="mini-icon-btn"
                              title="Naikkan urutan"
                              disabled={idx === 0}
                              onClick={() => moveBookmark(bm.id, -1)}
                            >
                              <ChevronUp size={11} />
                            </button>
                            <button
                              type="button"
                              className="mini-icon-btn"
                              title="Turunkan urutan"
                              disabled={idx === customBookmarks.length - 1}
                              onClick={() => moveBookmark(bm.id, 1)}
                            >
                              <ChevronDown size={11} />
                            </button>
                            <button
                              type="button"
                              className="mini-icon-btn danger"
                              title="Hapus bookmark"
                              onClick={() => deleteBookmark(bm.id)}
                            >
                              <Trash2 size={10} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
};
