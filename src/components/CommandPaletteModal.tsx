import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  BookmarkPlus,
  CalendarDays,
  CheckSquare,
  Columns2,
  Command,
  Crop,
  Download,
  FilePenLine,
  FilePlus,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Hash,
  Highlighter,
  History,
  Image,
  ImageDown,
  ImagePlus,
  LayoutGrid,
  Link2,
  Lock,
  Maximize2,
  MessageSquare,
  Minimize2,
  Moon,
  PenLine,
  PencilLine,
  Printer,
  QrCode,
  RotateCcw,
  RotateCw,
  Save,
  ScanText,
  Scissors,
  Search,
  ShieldAlert,
  Stamp,
  Type,
  X,
} from 'lucide-react';
import {
  buildQuickFillSymbolDataUrl,
  formatIndonesianTodayDate,
  setPendingQuickFillText,
} from '@/lib/quickFillStamps';
import { useDocumentStore } from '@/store/useDocumentStore';
import type { MergePosition } from '@/types/pdf';

interface CommandPaletteModalProps {
  onOpenPdf: () => void;
  onMergePdf: (position: MergePosition) => void;
  onSavePdf: (forceSaveAs: boolean) => void;
  onPrintPdf: () => void;
  onInsertImage: () => void;
}

export interface StudioCommandItem {
  id: string;
  title: string;
  description: string;
  category: 'Berkas' | 'Edit & Anotasi' | 'Halaman' | 'Konversi & Pro' | 'Tampilan';
  keywords: string;
  shortcut?: string;
  requiresDoc?: boolean;
  icon: React.ReactNode;
  run: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  onOpenPdf,
  onMergePdf,
  onSavePdf,
  onPrintPdf,
  onInsertImage,
}) => {
  const isOpen = useDocumentStore((s) => s.commandPaletteOpen);
  const setOpen = useDocumentStore((s) => s.setCommandPaletteOpen);
  const pages = useDocumentStore((s) => s.pages);
  const activePageId = useDocumentStore((s) => s.activePageId);
  const selectedPageIds = useDocumentStore((s) => s.selectedPageIds);

  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  const commands = useMemo<StudioCommandItem[]>(() => {
    const s = useDocumentStore.getState();
    const targetIds =
      selectedPageIds.length > 0 ? selectedPageIds : activePageId ? [activePageId] : [];

    return [
      // Berkas
      {
        id: 'open',
        title: 'Buka Dokumen PDF',
        description: 'Buka satu atau beberapa file PDF di tab baru',
        category: 'Berkas',
        keywords: 'open file buka pdf tab',
        shortcut: 'Ctrl+O',
        icon: <FolderOpen size={15} />,
        run: onOpenPdf,
      },
      {
        id: 'save',
        title: 'Simpan PDF',
        description: 'Simpan seluruh perubahan dokumen aktif',
        category: 'Berkas',
        keywords: 'save simpan export',
        shortcut: 'Ctrl+S',
        requiresDoc: true,
        icon: <Save size={15} />,
        run: () => onSavePdf(false),
      },
      {
        id: 'save-as',
        title: 'Simpan Sebagai (Save As)...',
        description: 'Simpan salinan PDF dengan nama atau folder baru',
        category: 'Berkas',
        keywords: 'save as simpan sebagai salinan',
        shortcut: 'Ctrl+Shift+S',
        requiresDoc: true,
        icon: <Download size={15} />,
        run: () => onSavePdf(true),
      },
      {
        id: 'print',
        title: 'Cetak Dokumen (Print)',
        description: 'Buka dialog cetak sistem Windows',
        category: 'Berkas',
        keywords: 'print cetak printer',
        shortcut: 'Ctrl+P',
        requiresDoc: true,
        icon: <Printer size={15} />,
        run: onPrintPdf,
      },
      {
        id: 'history',
        title: 'Riwayat Dokumen & Timeline Edit',
        description: 'Buka file terakhir atau lompat ke langkah edit sebelumnya',
        category: 'Berkas',
        keywords: 'history riwayat recent timeline undo',
        shortcut: 'Ctrl+H',
        icon: <History size={15} />,
        run: () => s.setHistoryModalOpen(true),
      },

      // Konversi & Pro
      {
        id: 'compress',
        title: 'Kompres Ukuran PDF',
        description: 'Perkecil ukuran file untuk upload portal / email',
        category: 'Konversi & Pro',
        keywords: 'compress kompres kecilkan ukuran size mb kb',
        requiresDoc: true,
        icon: <Minimize2 size={15} />,
        run: () => s.setCompressModalOpen(true),
      },
      {
        id: 'word',
        title: 'Konversi PDF ke Word (.docx / OCR 300 DPI)',
        description: 'Ubah PDF digital atau scan menjadi dokumen Word dengan tabel 2D',
        category: 'Konversi & Pro',
        keywords: 'word docx ocr konversi convert scan',
        shortcut: 'Ctrl+Shift+W',
        requiresDoc: true,
        icon: <FileText size={15} />,
        run: () => s.setWordOcrModalOpen(true),
      },
      {
        id: 'excel',
        title: 'Konversi PDF ke Excel (.xlsx)',
        description: 'Ekstrak tabel laporan/faktur menjadi angka Excel siap SUM',
        category: 'Konversi & Pro',
        keywords: 'excel xlsx spreadsheet tabel faktur invoice',
        requiresDoc: true,
        icon: <FileSpreadsheet size={15} />,
        run: () => s.openConvertSuiteModal('excel'),
      },
      {
        id: 'img2pdf',
        title: 'Gabungkan Gambar (JPG/PNG/WebP) ke PDF',
        description: 'Buat file PDF baru dari kumpulan foto atau scan',
        category: 'Konversi & Pro',
        keywords: 'gambar jpg png webp image to pdf foto',
        icon: <ImagePlus size={15} />,
        run: () => s.openConvertSuiteModal('img2pdf'),
      },
      {
        id: 'pdf2img',
        title: 'Ekspor PDF ke Gambar HD (PNG / JPG / ZIP)',
        description: 'Ubah halaman PDF menjadi gambar 150 atau 300 DPI',
        category: 'Konversi & Pro',
        keywords: 'pdf to image gambar png jpg zip hd',
        requiresDoc: true,
        icon: <Image size={15} />,
        run: () => s.openConvertSuiteModal('pdf2img'),
      },
      {
        id: 'searchable',
        title: 'Buat Searchable OCR PDF',
        description: 'Suntik lapisan teks OCR agar PDF scan bisa dicopy & dicari',
        category: 'Konversi & Pro',
        keywords: 'searchable ocr copy scan teks lapisan',
        requiresDoc: true,
        icon: <ScanText size={15} />,
        run: () => s.openConvertSuiteModal('searchable'),
      },
      {
        id: 'watermark',
        title: 'Watermark & Nomor Halaman Otomatis',
        description: 'Tambahkan cap teks/logo transparan dan penomoran header/footer',
        category: 'Konversi & Pro',
        keywords: 'watermark cap nomor halaman page number header footer',
        requiresDoc: true,
        icon: <Hash size={15} />,
        run: () => s.setWatermarkModalOpen(true),
      },
      {
        id: 'protect',
        title: 'Proteksi Password PDF (AES-256)',
        description: 'Kunci dokumen dengan sandi atau hapus proteksi',
        category: 'Konversi & Pro',
        keywords: 'password protect kunci proteksi sandi enkripsi aes',
        shortcut: 'Ctrl+Shift+P',
        requiresDoc: true,
        icon: <Lock size={15} />,
        run: () => s.setProtectModalOpen(true),
      },
      {
        id: 'compare',
        title: 'Bandingkan 2 Dokumen PDF (Split-Screen)',
        description: 'Temukan perbedaan visual dan teks antar dua versi PDF',
        category: 'Konversi & Pro',
        keywords: 'compare bandingkan diff beda revisi kontrak',
        shortcut: 'Ctrl+Shift+C',
        icon: <Columns2 size={15} />,
        run: () => s.setCompareModalOpen(true),
      },
      {
        id: 'qr-generator',
        title: 'Buat & Tempel QR Code (100% Offline)',
        description: 'Buat stempel QR Code 600 DPI untuk link Drive, WhatsApp, atau validasi TTE',
        category: 'Konversi & Pro',
        keywords: 'qr code barcode generator buat tempel tte drive whatsapp',
        requiresDoc: true,
        icon: <QrCode size={15} />,
        run: () => s.setQrModalOpen(true),
      },
      {
        id: 'extract-images',
        title: 'Ekstrak Semua Gambar Asli dari PDF',
        description: 'Unduh foto, logo, atau bagan tertanam resolusi asli dari dokumen PDF',
        category: 'Konversi & Pro',
        keywords: 'extract images ekstrak gambar foto logo asli unduh png',
        requiresDoc: true,
        icon: <ImageDown size={15} />,
        run: () => s.setExtractImagesModalOpen(true),
      },
      {
        id: 'add-bookmark',
        title: 'Tambah Halaman Aktif ke Daftar Isi (Bookmark PDF)',
        description: 'Simpan penanda bab / bagian ke struktur /Outlines PDF standar',
        category: 'Halaman',
        keywords: 'bookmark daftar isi outline bab halaman penanda',
        requiresDoc: true,
        icon: <BookmarkPlus size={15} />,
        run: () => {
          const st = useDocumentStore.getState();
          const pageNum = Math.max(
            1,
            st.pages.findIndex((p) => p.id === st.activePageId) + 1
          );
          st.addBookmark(`Halaman ${pageNum}`, st.activePageId ?? undefined);
          st.showToast(
            `Bookmark "Halaman ${pageNum}" ditambahkan ke tab Daftar Isi (panel kiri).`,
            'success'
          );
        },
      },

      // Halaman
      {
        id: 'merge',
        title: 'Gabung PDF (Merge)',
        description: 'Sisipkan halaman dari file PDF lain ke dokumen aktif',
        category: 'Halaman',
        keywords: 'merge gabung sisipkan combine',
        shortcut: 'Ctrl+M',
        requiresDoc: true,
        icon: <FilePlus size={15} />,
        run: () => onMergePdf('after-active'),
      },
      {
        id: 'split',
        title: 'Split / Ekstrak Halaman PDF',
        description: 'Pisahkan rentang halaman menjadi file PDF terpisah',
        category: 'Halaman',
        keywords: 'split pisah ekstrak extract potong',
        shortcut: 'Ctrl+Shift+E',
        requiresDoc: true,
        icon: <Scissors size={15} />,
        run: () => s.setSplitModalOpen(true),
      },
      {
        id: 'grid',
        title: 'Kelola Grid Halaman',
        description: 'Tampilan layar penuh untuk drag-drop urutan & hapus halaman',
        category: 'Halaman',
        keywords: 'grid urutkan reorder organizer halaman',
        shortcut: 'Ctrl+G',
        requiresDoc: true,
        icon: <LayoutGrid size={15} />,
        run: () => s.setGridModalOpen(true),
      },
      {
        id: 'crop',
        title: 'Potong Margin Halaman (Visual Crop)',
        description: 'Pangkas tepi kosong pada halaman terpilih atau semua halaman',
        category: 'Halaman',
        keywords: 'crop potong margin tepi pangkas',
        requiresDoc: true,
        icon: <Crop size={15} />,
        run: () => s.setCropModalOpen(true),
      },
      {
        id: 'rotate-right',
        title: 'Putar Halaman Kanan (+90°)',
        description: 'Putar halaman aktif searah jarum jam',
        category: 'Halaman',
        keywords: 'rotate putar kanan 90 landscape',
        shortcut: 'Ctrl+Shift+R',
        requiresDoc: true,
        icon: <RotateCw size={15} />,
        run: () => s.rotatePages(targetIds, 90),
      },
      {
        id: 'rotate-left',
        title: 'Putar Halaman Kiri (-90°)',
        description: 'Putar halaman aktif berlawanan jarum jam',
        category: 'Halaman',
        keywords: 'rotate putar kiri -90',
        shortcut: 'Ctrl+Shift+L',
        requiresDoc: true,
        icon: <RotateCcw size={15} />,
        run: () => s.rotatePages(targetIds, -90),
      },

      // Edit & Anotasi
      {
        id: 'toggle-edit',
        title: 'Buka / Tutup Bilah Alat Edit PDF',
        description: 'Akses Teks, Stabilo, Bentuk, Whiteout, Sensor, Stempel, & TTD',
        category: 'Edit & Anotasi',
        keywords: 'edit anotasi toolbar dock mode',
        requiresDoc: true,
        icon: <PencilLine size={15} />,
        run: () => s.toggleEditMode(),
      },
      {
        id: 'tool-edit-text',
        title: 'Ubah / Edit Teks PDF Langsung di Tempat',
        description: 'Klik kalimat asli di halaman PDF untuk langsung mengganti tulisannya',
        category: 'Edit & Anotasi',
        keywords: 'edit ubah ganti teks langsung direct inline kalimat',
        requiresDoc: true,
        icon: <FilePenLine size={15} />,
        run: () => {
          s.setEditModeOpen(true);
          s.setActiveTool('edit-text');
        },
      },
      {
        id: 'tool-text',
        title: 'Tambah Kotak Teks Baru di Halaman',
        description: 'Klik pada halaman PDF untuk mengetik teks bebas',
        category: 'Edit & Anotasi',
        keywords: 'text teks ketik tulisan baru',
        requiresDoc: true,
        icon: <Type size={15} />,
        run: () => s.setActiveTool('text'),
      },
      {
        id: 'tool-link',
        title: 'Tambah Tautan / Hyperlink Klik (URL / Halaman)',
        description: 'Buat area link web https://, email, atau lompatan halaman internal',
        category: 'Edit & Anotasi',
        keywords: 'link hyperlink url tautan email halaman goto',
        requiresDoc: true,
        icon: <Link2 size={15} />,
        run: () => {
          s.setEditModeOpen(true);
          s.setActiveTool('link');
        },
      },
      {
        id: 'tool-highlight',
        title: 'Alat Stabilo / Highlight',
        description: 'Tandai bagian teks penting dengan warna stabilo',
        category: 'Edit & Anotasi',
        keywords: 'highlight stabilo tandai kuning',
        requiresDoc: true,
        icon: <Highlighter size={15} />,
        run: () => s.setActiveTool('highlight'),
      },
      {
        id: 'tool-stamp',
        title: 'Pustaka Stempel Bisnis Instan',
        description: 'Tempel stempel LUNAS, DISETUJUI, RAHASIA, DRAFT + tanggal',
        category: 'Edit & Anotasi',
        keywords: 'stamp stempel cap lunas disetujui rahasia',
        requiresDoc: true,
        icon: <Stamp size={15} />,
        run: () => s.setStampModalOpen(true),
      },
      {
        id: 'tool-signature',
        title: 'Tanda Tangan (TTD)',
        description: 'Gambar tanda tangan baru atau gunakan TTD tersimpan',
        category: 'Edit & Anotasi',
        keywords: 'signature tanda tangan ttd paraf',
        requiresDoc: true,
        icon: <PenLine size={15} />,
        run: () => s.setSignatureModalOpen(true),
      },
      {
        id: 'tool-redact',
        title: 'Sensor Permanen (True Redaction)',
        description: 'Hancurkan teks rahasia/NIK secara permanen saat disimpan',
        category: 'Edit & Anotasi',
        keywords: 'redact sensor rahasia tutup hitam nik privasi',
        requiresDoc: true,
        icon: <ShieldAlert size={15} />,
        run: () => s.setActiveTool('redact'),
      },
      {
        id: 'tool-note',
        title: 'Tempel Catatan Komentar (Sticky Note)',
        description: 'Sisipkan catatan review pada titik tertentu di halaman',
        category: 'Edit & Anotasi',
        keywords: 'note catatan komentar sticky review',
        requiresDoc: true,
        icon: <MessageSquare size={15} />,
        run: () => s.setActiveTool('note'),
      },
      {
        id: 'tool-image',
        title: 'Sisipkan Gambar (PNG / JPG)',
        description: 'Tempel foto, logo perusahaan, atau materai ke halaman PDF',
        category: 'Edit & Anotasi',
        keywords: 'image gambar logo foto materai',
        requiresDoc: true,
        icon: <ImagePlus size={15} />,
        run: onInsertImage,
      },
      {
        id: 'quickfill-check',
        title: 'Isi Cepat: Tanda Centang (✓)',
        description: 'Tempel tanda centang tajam untuk mengisi kotak checkbox formulir PDF',
        category: 'Edit & Anotasi',
        keywords: 'centang check checkbox isi cepat formulir v',
        requiresDoc: true,
        icon: <CheckSquare size={15} />,
        run: () => {
          const built = buildQuickFillSymbolDataUrl('check', '#15161b');
          if (!built.dataUrl) return;
          s.setEditModeOpen(true);
          s.setPendingStampImage({
            dataUrl: built.dataUrl,
            mimeType: 'image/png',
            aspectRatio: 1,
            isStamp: true,
            isQuickMark: true,
          });
          s.setActiveTool('stamp');
          s.showToast('Klik pada kotak formulir di PDF untuk menempel Tanda Centang (✓).', 'info');
        },
      },
      {
        id: 'quickfill-cross',
        title: 'Isi Cepat: Tanda Silang (✗)',
        description: 'Tempel tanda silang merah pada pilihan formulir PDF',
        category: 'Edit & Anotasi',
        keywords: 'silang cross x isi cepat formulir',
        requiresDoc: true,
        icon: <X size={15} />,
        run: () => {
          const built = buildQuickFillSymbolDataUrl('cross', '#dc2626');
          if (!built.dataUrl) return;
          s.setEditModeOpen(true);
          s.setPendingStampImage({
            dataUrl: built.dataUrl,
            mimeType: 'image/png',
            aspectRatio: 1,
            isStamp: true,
            isQuickMark: true,
          });
          s.setActiveTool('stamp');
          s.showToast('Klik pada kotak formulir di PDF untuk menempel Tanda Silang (✗).', 'info');
        },
      },
      {
        id: 'quickfill-today',
        title: `Isi Cepat: Tanggal Hari Ini (${formatIndonesianTodayDate('long')})`,
        description: 'Tempel tanggal hari ini dalam Bahasa Indonesia secara otomatis',
        category: 'Edit & Anotasi',
        keywords: 'tanggal hari ini date today isi cepat surat',
        requiresDoc: true,
        icon: <CalendarDays size={15} />,
        run: () => {
          const todayStr = formatIndonesianTodayDate('long');
          setPendingQuickFillText(todayStr);
          s.setEditModeOpen(true);
          s.setActiveTool('text');
          s.showToast(`Klik pada halaman PDF untuk menempel tanggal "${todayStr}".`, 'info');
        },
      },

      // Tampilan
      {
        id: 'find',
        title: 'Cari Teks & OCR Gambar di Dokumen',
        description: 'Temukan kata pada PDF digital maupun PDF hasil scan gambar',
        category: 'Tampilan',
        keywords: 'find search cari kata teks ocr',
        shortcut: 'Ctrl+F',
        requiresDoc: true,
        icon: <Search size={15} />,
        run: () => s.setSearchOpen(true),
      },
      {
        id: 'focus',
        title: 'Mode Baca Fokus (Sembunyikan Semua Panel)',
        description: 'Maksimalkan ruang layar hanya untuk membaca dokumen PDF',
        category: 'Tampilan',
        keywords: 'focus fokus zen baca layar penuh sembunyikan',
        shortcut: 'Ctrl+Shift+F',
        requiresDoc: true,
        icon: <Maximize2 size={15} />,
        run: () => s.toggleFocusMode(),
      },
      {
        id: 'theme',
        title: 'Ganti Tema Terang / Gelap',
        description: 'Beralih antara tema terang Soft Pastel dan tema gelap Obsidian',
        category: 'Tampilan',
        keywords: 'theme tema dark light gelap terang',
        shortcut: 'Ctrl+Shift+D',
        icon: <Moon size={15} />,
        run: () => s.toggleTheme(),
      },
      {
        id: 'check-updates',
        title: 'Periksa Pembaruan Aplikasi (Check Updates)',
        description: 'Cek versi terbaru HMW PDF Studio dari GitHub Releases & update otomatis',
        category: 'Tampilan',
        keywords: 'update pembaruan versi terbaru upgrade release github',
        icon: <ArrowUpCircle size={15} />,
        run: () => {
          s.setUpdateModalOpen(true);
          void s.checkForUpdates({ silent: false });
        },
      },
    ];
  }, [activePageId, selectedPageIds, onOpenPdf, onMergePdf, onSavePdf, onPrintPdf, onInsertImage]);

  const filtered = useMemo(() => {
    const hasDoc = pages.length > 0;
    const available = commands.filter((c) => !c.requiresDoc || hasDoc);
    const q = query.trim().toLowerCase();
    if (!q) return available;

    const terms = q.split(/\s+/).filter(Boolean);
    return available.filter((item) => {
      const hay = `${item.title} ${item.description} ${item.category} ${item.keywords}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [commands, pages.length, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!isOpen) return null;

  const executeItem = (item: StudioCommandItem) => {
    setOpen(false);
    item.run();
  };

  return (
    <div
      className="modal-overlay cmd-palette-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="cmd-palette-card" onMouseDown={(e) => e.stopPropagation()}>
        <div className="cmd-search-header">
          <Command size={16} style={{ color: 'var(--sky-deep)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            className="cmd-search-input"
            placeholder='Ketik perintah... mis. "kompres", "word", "password", "stempel", "fokus"'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && filtered[activeIdx]) {
                e.preventDefault();
                executeItem(filtered[activeIdx]);
              }
            }}
          />
          <button
            type="button"
            className="mini-icon-btn"
            onClick={() => setOpen(false)}
            title="Tutup (Esc)"
          >
            <X size={13} />
          </button>
        </div>

        <div className="cmd-results-list">
          {filtered.length === 0 ? (
            <div className="cmd-empty-state">
              Tidak ditemukan fitur yang cocok dengan &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className={`cmd-result-row ${idx === activeIdx ? 'is-active' : ''}`}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => executeItem(item)}
              >
                <span className="cmd-row-icon">{item.icon}</span>
                <div className="cmd-row-text">
                  <div className="cmd-row-title">{item.title}</div>
                  <div className="cmd-row-desc">{item.description}</div>
                </div>
                <span className="cmd-row-cat">{item.category}</span>
                {item.shortcut && <kbd className="cmd-kbd">{item.shortcut}</kbd>}
              </button>
            ))
          )}
        </div>

        <div className="cmd-palette-footer">
          <span>↑↓ Navigasi • Enter Jalankan • Esc Tutup</span>
          <span>{filtered.length} fitur tersedia</span>
        </div>
      </div>
    </div>
  );
};
