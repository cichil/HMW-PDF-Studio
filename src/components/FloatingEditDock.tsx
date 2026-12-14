import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  CheckSquare,
  ChevronDown,
  Circle,
  CircleDot,
  Eraser,
  FilePenLine,
  Hand,
  Highlighter,
  ImagePlus,
  Link2,
  MessageSquare,
  MousePointer,
  PenLine,
  PenTool,
  QrCode,
  Redo2,
  ShieldAlert,
  Square,
  Stamp,
  Type,
  Undo2,
  X as XIcon,
} from 'lucide-react';
import {
  buildQuickFillSymbolDataUrl,
  formatIndonesianTodayDate,
  setPendingQuickFillText,
  type QuickFillSymbolKind,
} from '@/lib/quickFillStamps';
import { useDocumentStore } from '@/store/useDocumentStore';
import type { ToolMode } from '@/types/pdf';

interface FloatingEditDockProps {
  onInsertImage: () => void;
}

type DockMenuId = 'shapes' | 'mask' | 'insert' | 'quickfill' | null;

export const FloatingEditDock: React.FC<FloatingEditDockProps> = ({ onInsertImage }) => {
  const activeTool = useDocumentStore((s) => s.activeTool);
  const setActiveTool = useDocumentStore((s) => s.setActiveTool);
  const setEditModeOpen = useDocumentStore((s) => s.setEditModeOpen);
  const setSignatureModalOpen = useDocumentStore((s) => s.setSignatureModalOpen);
  const setStampModalOpen = useDocumentStore((s) => s.setStampModalOpen);
  const setQrModalOpen = useDocumentStore((s) => s.setQrModalOpen);
  const setPendingStampImage = useDocumentStore((s) => s.setPendingStampImage);
  const showToast = useDocumentStore((s) => s.showToast);
  const undo = useDocumentStore((s) => s.undo);
  const redo = useDocumentStore((s) => s.redo);
  const past = useDocumentStore((s) => s.past);
  const future = useDocumentStore((s) => s.future);

  const [openMenu, setOpenMenu] = useState<DockMenuId>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const pickTool = (tool: ToolMode) => {
    setOpenMenu(null);
    if (tool === 'image') {
      onInsertImage();
      return;
    }
    if (tool === 'signature') {
      setSignatureModalOpen(true);
      return;
    }
    if (tool === 'stamp') {
      setStampModalOpen(true);
      return;
    }
    setActiveTool(tool);
  };

  const pickQuickFillSymbol = (kind: QuickFillSymbolKind, color: string, label: string) => {
    setOpenMenu(null);
    const built = buildQuickFillSymbolDataUrl(kind, color);
    if (!built.dataUrl) return;
    setPendingStampImage({
      dataUrl: built.dataUrl,
      mimeType: 'image/png',
      aspectRatio: 1,
      isStamp: true,
      isQuickMark: true,
    });
    setActiveTool('stamp');
    showToast(`Klik pada kotak formulir di PDF untuk menempel ${label}.`, 'info');
  };

  const pickQuickFillTodayDate = () => {
    setOpenMenu(null);
    const todayStr = formatIndonesianTodayDate('long');
    setPendingQuickFillText(todayStr);
    setActiveTool('text');
    showToast(`Klik pada halaman PDF untuk menempel tanggal "${todayStr}".`, 'info');
  };

  const isShapeActive =
    activeTool === 'draw' ||
    activeTool === 'rect' ||
    activeTool === 'ellipse' ||
    activeTool === 'arrow';
  const isMaskActive = activeTool === 'whiteout' || activeTool === 'redact';
  const isInsertActive =
    activeTool === 'stamp' ||
    activeTool === 'signature' ||
    activeTool === 'image' ||
    activeTool === 'link';

  const shapeLabel =
    activeTool === 'draw'
      ? 'Coretan'
      : activeTool === 'rect'
        ? 'Kotak'
        : activeTool === 'ellipse'
          ? 'Lingkaran'
          : activeTool === 'arrow'
            ? 'Panah'
            : 'Bentuk & Coret';

  const maskLabel =
    activeTool === 'whiteout'
      ? 'Whiteout'
      : activeTool === 'redact'
        ? 'Sensor'
        : 'Tutup & Sensor';

  return (
    <div ref={dockRef} className="floating-edit-dock-wrap">
      <div className="floating-edit-dock">
        {/* Undo / Redo */}
        <div className="toolbar-group">
          <button
            type="button"
            className="tb-btn"
            onClick={undo}
            disabled={past.length === 0}
            title="Urungkan (Ctrl+Z)"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            className="tb-btn"
            onClick={redo}
            disabled={future.length === 0}
            title="Ulangi (Ctrl+Y)"
          >
            <Redo2 size={14} />
          </button>
        </div>

        <div className="toolbar-divider" />

        {/* Alat Dasar: Pilih/Blok, Geser, Teks, Stabilo, Catatan */}
        <div className="toolbar-group">
          <button
            type="button"
            className={`tb-btn ${activeTool === 'select' ? 'active' : ''}`}
            onClick={() => pickTool('select')}
            title="Blok & Salin Teks, Pilih Anotasi, atau Isi Formulir"
          >
            <MousePointer size={14} />
            <span className="tb-label">Pilih</span>
          </button>

          <button
            type="button"
            className={`tb-btn ${activeTool === 'pan' ? 'active' : ''}`}
            onClick={() => pickTool('pan')}
            title="Geser Halaman (Pan)"
          >
            <Hand size={14} />
          </button>

          <button
            type="button"
            className={`tb-btn ${activeTool === 'edit-text' ? 'active' : ''}`}
            onClick={() => pickTool('edit-text')}
            title="Ubah / Edit Teks Asli PDF Secara Langsung di Tempat"
          >
            <FilePenLine size={14} />
            <span className="tb-label">Ubah Teks</span>
          </button>

          <button
            type="button"
            className={`tb-btn ${activeTool === 'text' ? 'active' : ''}`}
            onClick={() => pickTool('text')}
            title="Tambah Kotak Teks Baru di Halaman"
          >
            <Type size={14} />
            <span className="tb-label">Tambah Teks</span>
          </button>

          <button
            type="button"
            className={`tb-btn ${activeTool === 'highlight' ? 'active' : ''}`}
            onClick={() => pickTool('highlight')}
            title="Stabilo / Highlight Teks"
          >
            <Highlighter size={14} />
            <span className="tb-label">Stabilo</span>
          </button>

          <button
            type="button"
            className={`tb-btn ${activeTool === 'note' ? 'active' : ''}`}
            onClick={() => pickTool('note')}
            title="Tempel Catatan Komentar (Sticky Note)"
          >
            <MessageSquare size={14} />
            <span className="tb-label">Catatan</span>
          </button>
        </div>

        <div className="toolbar-divider" />

        {/* Dropdown Kelompok 1: Bentuk & Coretan */}
        <div className="popover-anchor">
          <button
            type="button"
            className={`tb-btn ${isShapeActive || openMenu === 'shapes' ? 'active' : ''}`}
            onClick={() => setOpenMenu((m) => (m === 'shapes' ? null : 'shapes'))}
            title="Coretan Bebas, Kotak, Lingkaran, dan Panah"
          >
            {activeTool === 'rect' ? (
              <Square size={14} />
            ) : activeTool === 'ellipse' ? (
              <Circle size={14} />
            ) : activeTool === 'arrow' ? (
              <ArrowUpRight size={14} />
            ) : (
              <PenTool size={14} />
            )}
            <span className="tb-label">{shapeLabel}</span>
            <ChevronDown size={12} />
          </button>

          {openMenu === 'shapes' && (
            <div className="glass-popover compact-menu">
              <button
                type="button"
                className={`popover-item ${activeTool === 'draw' ? 'is-selected' : ''}`}
                onClick={() => pickTool('draw')}
              >
                <span className="popover-icon-chip sky">
                  <PenTool size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Coretan Bebas (Pena)</div>
                  <div className="popover-item-desc">Gambar garis bebas dengan mouse</div>
                </div>
              </button>
              <button
                type="button"
                className={`popover-item ${activeTool === 'rect' ? 'is-selected' : ''}`}
                onClick={() => pickTool('rect')}
              >
                <span className="popover-icon-chip sky">
                  <Square size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Kotak Vektor</div>
                  <div className="popover-item-desc">Tandai area atau kolom penting</div>
                </div>
              </button>
              <button
                type="button"
                className={`popover-item ${activeTool === 'ellipse' ? 'is-selected' : ''}`}
                onClick={() => pickTool('ellipse')}
              >
                <span className="popover-icon-chip mint">
                  <Circle size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Lingkaran / Oval</div>
                  <div className="popover-item-desc">Lingkari angka atau bagian kunci</div>
                </div>
              </button>
              <button
                type="button"
                className={`popover-item ${activeTool === 'arrow' ? 'is-selected' : ''}`}
                onClick={() => pickTool('arrow')}
              >
                <span className="popover-icon-chip peach">
                  <ArrowUpRight size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Panah Penunjuk</div>
                  <div className="popover-item-desc">Arahkan perhatian ke poin tertentu</div>
                </div>
              </button>
            </div>
          )}
        </div>

        {/* Dropdown Kelompok 2: Tutup & Sensor Permanen */}
        <div className="popover-anchor">
          <button
            type="button"
            className={`tb-btn ${isMaskActive || openMenu === 'mask' ? 'active' : ''}`}
            onClick={() => setOpenMenu((m) => (m === 'mask' ? null : 'mask'))}
            title="Whiteout atau Sensor Permanen (True Redaction)"
          >
            {activeTool === 'redact' ? <ShieldAlert size={14} /> : <Eraser size={14} />}
            <span className="tb-label">{maskLabel}</span>
            <ChevronDown size={12} />
          </button>

          {openMenu === 'mask' && (
            <div className="glass-popover compact-menu">
              <button
                type="button"
                className={`popover-item ${activeTool === 'whiteout' ? 'is-selected' : ''}`}
                onClick={() => pickTool('whiteout')}
              >
                <span className="popover-icon-chip sky">
                  <Eraser size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Whiteout (Tutup Area)</div>
                  <div className="popover-item-desc">Tutup tulisan lama dengan blok warna kertas</div>
                </div>
              </button>
              <button
                type="button"
                className={`popover-item ${activeTool === 'redact' ? 'is-selected' : ''}`}
                onClick={() => pickTool('redact')}
              >
                <span className="popover-icon-chip peach">
                  <ShieldAlert size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Sensor Permanen (True Redaction)</div>
                  <div className="popover-item-desc">Bakar &amp; musnahkan teks rahasia saat disimpan</div>
                </div>
              </button>
            </div>
          )}
        </div>

        {/* Dropdown Kelompok 3: Stempel, Tanda Tangan & Gambar */}
        <div className="popover-anchor">
          <button
            type="button"
            className={`tb-btn ${isInsertActive || openMenu === 'insert' ? 'active' : ''}`}
            onClick={() => setOpenMenu((m) => (m === 'insert' ? null : 'insert'))}
            title="Sisipkan Stempel Bisnis, Tanda Tangan, atau Gambar"
          >
            <Stamp size={14} />
            <span className="tb-label">Sisipkan</span>
            <ChevronDown size={12} />
          </button>

          {openMenu === 'insert' && (
            <div className="glass-popover compact-menu">
              <button
                type="button"
                className="popover-item"
                onClick={() => pickTool('stamp')}
              >
                <span className="popover-icon-chip peach">
                  <Stamp size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Stempel Bisnis Instan</div>
                  <div className="popover-item-desc">LUNAS, DISETUJUI, RAHASIA + tanggal otomatis</div>
                </div>
              </button>
              <button
                type="button"
                className="popover-item"
                onClick={() => pickTool('signature')}
              >
                <span className="popover-icon-chip mint">
                  <PenLine size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Tanda Tangan (TTD)</div>
                  <div className="popover-item-desc">Gambar langsung atau pakai TTD tersimpan</div>
                </div>
              </button>
              <button
                type="button"
                className="popover-item"
                onClick={() => pickTool('image')}
              >
                <span className="popover-icon-chip sky">
                  <ImagePlus size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Sisipkan Gambar</div>
                  <div className="popover-item-desc">Tempel logo, materai, atau foto (PNG/JPG)</div>
                </div>
              </button>
              <button
                type="button"
                className="popover-item"
                onClick={() => {
                  setOpenMenu(null);
                  setQrModalOpen(true);
                }}
              >
                <span className="popover-icon-chip mint">
                  <QrCode size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Buat &amp; Tempel QR Code</div>
                  <div className="popover-item-desc">QR 600 DPI offline untuk link Drive, WA, atau TTE</div>
                </div>
              </button>
              <button
                type="button"
                className={`popover-item ${activeTool === 'link' ? 'is-selected' : ''}`}
                onClick={() => pickTool('link')}
              >
                <span className="popover-icon-chip sky">
                  <Link2 size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Tambah Link Klik (URL / Halaman)</div>
                  <div className="popover-item-desc">Buat area hyperlink web, email, atau lompat halaman</div>
                </div>
              </button>
            </div>
          )}
        </div>

        {/* Dropdown Kelompok 4: Isi Cepat Formulir (Centang, Silang, Titik, Tanggal Hari Ini) */}
        <div className="popover-anchor">
          <button
            type="button"
            className={`tb-btn ${openMenu === 'quickfill' ? 'active' : ''}`}
            onClick={() => setOpenMenu((m) => (m === 'quickfill' ? null : 'quickfill'))}
            title="Isi Cepat Formulir: Tanda Centang (✓), Silang (✗), Titik (●), dan Tanggal Hari Ini"
          >
            <CheckSquare size={14} />
            <span className="tb-label">Isi Cepat</span>
            <ChevronDown size={12} />
          </button>

          {openMenu === 'quickfill' && (
            <div className="glass-popover compact-menu">
              <button
                type="button"
                className="popover-item"
                onClick={() => pickQuickFillSymbol('check', '#15161b', 'Tanda Centang (✓)')}
              >
                <span className="popover-icon-chip mint">
                  <Check size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Tanda Centang (✓)</div>
                  <div className="popover-item-desc">Isi kotak checkbox formulir PDF dengan rapi</div>
                </div>
              </button>
              <button
                type="button"
                className="popover-item"
                onClick={() => pickQuickFillSymbol('cross', '#dc2626', 'Tanda Silang (✗)')}
              >
                <span className="popover-icon-chip peach">
                  <XIcon size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Tanda Silang (✗)</div>
                  <div className="popover-item-desc">Tandai pilihan silang merah tajam</div>
                </div>
              </button>
              <button
                type="button"
                className="popover-item"
                onClick={() => pickQuickFillSymbol('dot', '#15161b', 'Titik Pilihan (●)')}
              >
                <span className="popover-icon-chip sky">
                  <CircleDot size={14} />
                </span>
                <div>
                  <div className="popover-item-title">Titik Bulat Pilihan (●)</div>
                  <div className="popover-item-desc">Isi lingkaran radio button formulir</div>
                </div>
              </button>
              <div className="popover-sep" />
              <button
                type="button"
                className="popover-item"
                onClick={pickQuickFillTodayDate}
              >
                <span className="popover-icon-chip sky">
                  <CalendarDays size={14} />
                </span>
                <div>
                  <div className="popover-item-title">
                    Tanggal Hari Ini ({formatIndonesianTodayDate('short')})
                  </div>
                  <div className="popover-item-desc">Tempel tanggal resmi Bahasa Indonesia otomatis</div>
                </div>
              </button>
            </div>
          )}
        </div>

        <div className="toolbar-divider" />

        <button
          type="button"
          className="tb-btn edit-done-btn"
          onClick={() => setEditModeOpen(false)}
          title="Selesai mengedit dan kembali ke mode baca lega"
        >
          <Check size={14} />
          <span className="tb-label">Selesai</span>
        </button>
      </div>
    </div>
  );
};
