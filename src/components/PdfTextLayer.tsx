import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { Check, Copy, Highlighter, Loader2, PenLine, ScanText, ShieldAlert } from 'lucide-react';
import type {
  FontFamilyOption,
  NormalizedHighlightRect,
  PageAnnotation,
  RotationAngle,
  TextAnnotation,
  VirtualPage,
} from '@/types/pdf';
import { getVisualPageDimensions } from '@/lib/coordinates';
import { getCachedPdfProxy } from '@/lib/pdfLoader';
import {
  getEditableTextLinesForPage,
  sampleCanvasPaperAndInkColors,
} from '@/lib/pdfDirectEditAndLinks';
import {
  detectIsScannedImagePdfPage,
  ensurePageOcrTokens,
  isPageOcrCached,
  peekCachedPageOcrTokens,
  scheduleBackgroundPageOcr,
} from '@/lib/smartSearch';
import {
  copyPlainTextToClipboard,
  groupOcrTokensIntoSelectableLines,
  mergeSelectionClientRectsToNormalizedBoxes,
} from '@/lib/textSelectionUtils';
import { useDocumentStore } from '@/store/useDocumentStore';

interface PdfTextLayerProps {
  page: VirtualPage;
  effectiveRotation: RotationAngle;
  scale: number;
  visualWidthPx: number;
  visualHeightPx: number;
  inViewportRange: boolean;
  interactive: boolean;
  nightPageFilter: boolean;
}

interface SelectionToolbarState {
  selectedText: string;
  anchorX: number;
  anchorY: number;
  placeBelow: boolean;
  boxes: NormalizedHighlightRect[];
}

export const PdfTextLayer: React.FC<PdfTextLayerProps> = ({
  page,
  effectiveRotation,
  scale,
  visualWidthPx,
  visualHeightPx,
  inViewportRange,
  interactive,
  nightPageFilter,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const nativeContainerRef = useRef<HTMLDivElement | null>(null);
  const ocrContainerRef = useRef<HTMLDivElement | null>(null);

  const [isSelecting, setIsSelecting] = useState(false);
  const [isScannedWithoutText, setIsScannedWithoutText] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrTokens, setOcrTokens] = useState<
    Array<{ text: string; box: NormalizedHighlightRect }>
  >([]);
  const [selectionBar, setSelectionBar] = useState<SelectionToolbarState | null>(null);
  const [justCopied, setJustCopied] = useState(false);

  const toolStyles = useDocumentStore((s) => s.toolStyles);
  const activePageId = useDocumentStore((s) => s.activePageId);
  const autoOcrScannedPages = useDocumentStore((s) => s.autoOcrScannedPages);
  const addAnnotation = useDocumentStore((s) => s.addAnnotation);
  const addAnnotationsBatch = useDocumentStore((s) => s.addAnnotationsBatch);
  const setEditModeOpen = useDocumentStore((s) => s.setEditModeOpen);
  const setActiveTool = useDocumentStore((s) => s.setActiveTool);
  const setSelectedAnnotation = useDocumentStore((s) => s.setSelectedAnnotation);
  const setActivePage = useDocumentStore((s) => s.setActivePage);
  const showToast = useDocumentStore((s) => s.showToast);

  // Sinkronisasi otomatis jika halaman selesai dipindai OCR dari proses latar belakang / Ctrl+F
  useEffect(() => {
    const onOcrUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ sourceDocId?: string; sourcePageIndex?: number }>).detail;
      if (
        !detail ||
        (detail.sourceDocId === page.sourceDocId &&
          detail.sourcePageIndex === page.sourcePageIndex)
      ) {
        const latest = peekCachedPageOcrTokens(page, 'ind+eng');
        if (latest) {
          setOcrTokens(latest);
          setIsScannedWithoutText(false);
          setOcrLoading(false);
        }
      }
    };
    window.addEventListener('hmw:ocr-page-updated', onOcrUpdated);
    return () => window.removeEventListener('hmw:ocr-page-updated', onOcrUpdated);
  }, [page]);

  // Render pdfjs-dist TextLayer untuk halaman PDF digital, atau deteksi halaman scan gambar
  useEffect(() => {
    const container = nativeContainerRef.current;
    if (!inViewportRange || !container) {
      if (container) {
        container.innerHTML = '';
        container.removeAttribute('data-main-rotation');
      }
      return;
    }

    let cancelled = false;
    let activeTextLayer: pdfjsLib.TextLayer | null = null;

    const run = async () => {
      const pdfDoc = getCachedPdfProxy(page.sourceDocId);
      if (!pdfDoc) return;

      try {
        const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
        if (cancelled) return;

        const textContent = await pdfPage.getTextContent();
        if (cancelled) return;

        let printableChars = 0;
        for (const item of textContent.items) {
          if ('str' in item && typeof item.str === 'string') {
            printableChars += item.str.trim().length;
            if (printableChars >= 50) break;
          }
        }

        const isScannedPage = await detectIsScannedImagePdfPage(pdfPage, printableChars);
        if (cancelled) return;

        if (isScannedPage) {
          // Halaman ini adalah PDF hasil scan / gambar (minim/tanpa teks digital bawaan)
          container.innerHTML = '';
          container.removeAttribute('data-main-rotation');

          if (isPageOcrCached(page, 'ind+eng')) {
            const cachedOcr = peekCachedPageOcrTokens(page, 'ind+eng') ?? [];
            setOcrTokens(cachedOcr);
            setIsScannedWithoutText(false);
          } else {
            setOcrTokens([]);
            setIsScannedWithoutText(true);
          }
          return;
        }

        setIsScannedWithoutText(false);
        setOcrTokens([]);

        const viewport = pdfPage.getViewport({
          scale,
          rotation: effectiveRotation,
        });

        container.innerHTML = '';
        container.style.setProperty('--total-scale-factor', String(viewport.scale));
        container.style.setProperty('--scale-round-x', '1px');
        container.style.setProperty('--scale-round-y', '1px');

        activeTextLayer = new pdfjsLib.TextLayer({
          textContentSource: textContent,
          container,
          viewport,
        });

        await activeTextLayer.render();
        if (cancelled) return;

        const endOfContent = document.createElement('div');
        endOfContent.className = 'endOfContent';
        container.appendChild(endOfContent);
      } catch {
        // Abaikan pembatalan saat zoom/rotasi berubah cepat
      }
    };

    void run();

    return () => {
      cancelled = true;
      try {
        activeTextLayer?.cancel();
      } catch {
        // Abaikan
      }
    };
  }, [
    inViewportRange,
    page.sourceDocId,
    page.sourcePageIndex,
    effectiveRotation,
    scale,
  ]);

  // Auto-OCR Latar Belakang Otomatis pada halaman PDF hasil scan (prioritaskan halaman aktif lebih dulu)
  useEffect(() => {
    if (!inViewportRange || !isScannedWithoutText || !autoOcrScannedPages) {
      return;
    }
    if (isPageOcrCached(page, 'ind+eng')) {
      setOcrTokens(peekCachedPageOcrTokens(page, 'ind+eng') ?? []);
      setIsScannedWithoutText(false);
      return;
    }

    let alive = true;
    const priorityDelayMs = page.id === activePageId ? 100 : 480;
    const timer = window.setTimeout(() => {
      if (!alive) return;
      setOcrLoading(true);
      scheduleBackgroundPageOcr(page, 'ind+eng', () => alive)
        .then((tokens) => {
          if (!alive) return;
          setOcrTokens(tokens);
          setIsScannedWithoutText(false);
          setOcrLoading(false);
        })
        .catch(() => {
          if (alive) setOcrLoading(false);
        });
    }, priorityDelayMs);

    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [inViewportRange, isScannedWithoutText, autoOcrScannedPages, page, activePageId]);

  const ocrLines = useMemo(
    () => groupOcrTokensIntoSelectableLines(ocrTokens),
    [ocrTokens]
  );

  // Skala horizontal span OCR agar lebar blok seleksi pas dari huruf pertama hingga terakhir
  useLayoutEffect(() => {
    const ocrEl = ocrContainerRef.current;
    if (!ocrEl || ocrLines.length === 0) return;

    const spans = ocrEl.querySelectorAll<HTMLSpanElement>('span[data-target-w]');
    spans.forEach((sp) => {
      sp.style.transform = 'none';
      const targetW = Number(sp.dataset.targetW) || 0;
      const naturalW = sp.offsetWidth;
      if (targetW > 1 && naturalW > 1) {
        const ratio = Math.min(3.4, Math.max(0.35, targetW / naturalW));
        sp.style.transform = `scaleX(${ratio.toFixed(3)})`;
      }
    });
  }, [ocrLines, visualWidthPx, visualHeightPx]);

  const handleEnableOcrTextSelection = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (ocrLoading) return;

    setOcrLoading(true);
    try {
      const tokens = await ensurePageOcrTokens(page, 'ind+eng');
      if (tokens.length > 0) {
        setOcrTokens(tokens);
        setIsScannedWithoutText(false);
        showToast(
          `Blok teks OCR aktif (${tokens.length} kata terdeteksi). Silakan blok teks & tekan Ctrl+C.`,
          'success'
        );
      } else {
        setIsScannedWithoutText(false);
        showToast('Tidak ditemukan teks yang dapat dipindai pada halaman ini.', 'info');
      }
    } catch {
      showToast('Gagal menjalankan OCR pada halaman ini.', 'error');
    } finally {
      setOcrLoading(false);
    }
  };

  const evaluatePageSelection = useCallback(() => {
    const host = hostRef.current;
    if (!host || !interactive) {
      setSelectionBar(null);
      return;
    }

    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setSelectionBar(null);
      return;
    }

    const anchorInside = Boolean(sel.anchorNode && host.contains(sel.anchorNode));
    const focusInside = Boolean(sel.focusNode && host.contains(sel.focusNode));
    if (!anchorInside && !focusInside) {
      setSelectionBar(null);
      return;
    }

    const rawText = sel.toString().replace(/\u00a0/g, ' ');
    if (!rawText.trim()) {
      setSelectionBar(null);
      return;
    }

    const range = sel.getRangeAt(0);
    const bound = range.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    if (bound.width <= 0 && bound.height <= 0) {
      setSelectionBar(null);
      return;
    }

    const clientRects = Array.from(range.getClientRects());
    const boxes = mergeSelectionClientRectsToNormalizedBoxes(clientRects, hostRect);

    const relCenterX = bound.left - hostRect.left + bound.width * 0.5;
    const clampedX = Math.min(
      Math.max(108, relCenterX),
      Math.max(108, visualWidthPx - 108)
    );
    const relTop = bound.top - hostRect.top;
    const relBottom = bound.bottom - hostRect.top;
    const placeBelow = relTop < 48;
    const anchorY = placeBelow
      ? Math.min(visualHeightPx - 8, relBottom + 8)
      : Math.max(6, relTop - 44);

    setJustCopied(false);
    setSelectionBar({
      selectedText: rawText,
      anchorX: clampedX,
      anchorY,
      placeBelow,
      boxes,
    });
  }, [interactive, visualWidthPx, visualHeightPx]);

  useEffect(() => {
    if (!interactive) {
      setSelectionBar(null);
      return;
    }

    const onSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        setSelectionBar(null);
      }
    };

    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  }, [interactive]);

  const handleMouseDown = () => {
    if (!interactive) return;
    setIsSelecting(true);
    setSelectionBar(null);

    const onWindowMouseUp = () => {
      window.removeEventListener('mouseup', onWindowMouseUp, true);
      setIsSelecting(false);
      window.requestAnimationFrame(() => {
        evaluatePageSelection();
      });
    };

    window.addEventListener('mouseup', onWindowMouseUp, true);
  };

  const handleCopySelection = async () => {
    const liveSel = window.getSelection()?.toString().replace(/\u00a0/g, ' ');
    const textToCopy = (liveSel && liveSel.trim() ? liveSel : selectionBar?.selectedText) ?? '';
    if (!textToCopy.trim()) return;

    const ok = await copyPlainTextToClipboard(textToCopy);
    if (ok) {
      setJustCopied(true);
      showToast(
        `Teks disalin ke clipboard (${textToCopy.trim().length} karakter)`,
        'success'
      );
    } else {
      showToast('Gagal menyalin teks ke clipboard.', 'error');
    }
  };

  const handleEditSelectedText = async () => {
    if (!selectionBar || selectionBar.boxes.length === 0) return;
    const rawText = selectionBar.selectedText.replace(/\u00a0/g, ' ').trim();
    if (!rawText) return;

    const minX = Math.min(...selectionBar.boxes.map((b) => b.x));
    const minY = Math.min(...selectionBar.boxes.map((b) => b.y));
    const maxX = Math.max(...selectionBar.boxes.map((b) => b.x + b.width));
    const maxY = Math.max(...selectionBar.boxes.map((b) => b.y + b.height));
    const unionBox: NormalizedHighlightRect = {
      x: minX,
      y: minY,
      width: Math.max(0.015, maxX - minX),
      height: Math.max(0.014, maxY - minY),
    };

    const { visualHeightPt } = getVisualPageDimensions(
      page.widthPt,
      page.heightPt,
      effectiveRotation
    );

    let fontSizePt = Math.max(
      7,
      Math.min(72, Math.round((selectionBar.boxes[0].height * visualHeightPt * 0.86) * 2) / 2)
    );
    let fontFamily: FontFamilyOption = 'Helvetica';
    let bold = false;
    let italic = false;

    try {
      const lines = await getEditableTextLinesForPage(page, effectiveRotation);
      const cx = unionBox.x + unionBox.width * 0.5;
      const cy = unionBox.y + unionBox.height * 0.5;
      const matchedLine = lines.find(
        (l) =>
          cx >= l.box.x - 0.015 &&
          cx <= l.box.x + l.box.width + 0.015 &&
          cy >= l.box.y - 0.01 &&
          cy <= l.box.y + l.box.height + 0.01
      );
      if (matchedLine) {
        fontSizePt = matchedLine.fontSizePt;
        fontFamily = matchedLine.fontFamily;
        bold = matchedLine.bold;
        italic = matchedLine.italic;
      }
    } catch {
      // Gunakan ukuran estimasi kotak seleksi
    }

    const pageShell = hostRef.current?.closest('.pdf-page-shell');
    const canvas =
      pageShell?.querySelector<HTMLCanvasElement>('canvas.pdf-page-canvas') ?? null;
    const sampled = sampleCanvasPaperAndInkColors(canvas, unionBox);

    const editWidth = Math.min(
      0.992 - unionBox.x,
      Math.max(unionBox.width * 1.12, unionBox.width + 0.035)
    );
    const newId = `ann_${crypto.randomUUID()}`;
    const directAnnot: TextAnnotation = {
      id: newId,
      type: 'text',
      x: unionBox.x,
      y: unionBox.y,
      width: editWidth,
      height: Math.min(1 - unionBox.y, Math.max(unionBox.height * 1.08, 0.016)),
      orientation: 0,
      text: rawText,
      originalText: rawText,
      isDirectEdit: true,
      fontSizePt,
      fontFamily,
      bold,
      italic,
      color: sampled.textColor,
      backgroundColor: sampled.backgroundColor,
    };

    window.getSelection()?.removeAllRanges();
    setSelectionBar(null);
    setActivePage(page.id, 'single');
    setEditModeOpen(true);
    setActiveTool('edit-text');
    addAnnotation(page.id, directAnnot);
    setSelectedAnnotation(newId);
    showToast('Mode Ubah Teks Langsung aktif — ketik perubahan Anda di halaman.', 'info');
  };

  const handleHighlightSelection = () => {
    if (!selectionBar || selectionBar.boxes.length === 0) return;
    const annots: PageAnnotation[] = selectionBar.boxes.map((b) => ({
      id: `ann_${crypto.randomUUID()}`,
      type: 'highlight',
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      orientation: 0,
      color: toolStyles.highlightColor,
      opacity: toolStyles.highlightOpacity,
    }));
    addAnnotationsBatch(page.id, annots, 'Stabilo Teks Terpilih');
    window.getSelection()?.removeAllRanges();
    setSelectionBar(null);
    showToast('Stabilo ditambahkan pada teks terpilih.', 'success');
  };

  const handleRedactSelection = () => {
    if (!selectionBar || selectionBar.boxes.length === 0) return;
    const annots: PageAnnotation[] = selectionBar.boxes.map((b) => ({
      id: `ann_${crypto.randomUUID()}`,
      type: 'redact',
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      orientation: 0,
      fillColor: toolStyles.redactColor || '#000000',
      overlayLabel: '',
    }));
    addAnnotationsBatch(page.id, annots, 'Sensor Teks Terpilih');
    window.getSelection()?.removeAllRanges();
    setSelectionBar(null);
    showToast(
      'Area sensor permanen ditambahkan. Simpan PDF untuk membakar sensor.',
      'info'
    );
  };

  return (
    <div
      ref={hostRef}
      className={`pdf-text-layer-host ${interactive ? 'interactive' : 'disabled'} ${
        nightPageFilter ? 'night-mode' : ''
      }`}
      onMouseDown={handleMouseDown}
      onKeyUp={evaluatePageSelection}
    >
      {/* Native PDF.js Selectable Text Layer */}
      <div
        ref={nativeContainerRef}
        className={`textLayer ${isSelecting ? 'selecting' : ''}`}
      />

      {/* OCR Selectable Word Layer (untuk PDF Gambar / Hasil Scan) */}
      {ocrLines.length > 0 && (
        <div
          ref={ocrContainerRef}
          className={`ocr-selectable-layer ${isSelecting ? 'selecting' : ''}`}
        >
          {ocrLines.map((line, lineIdx) => (
            <React.Fragment key={lineIdx}>
              {line.words.map((w, wordIdx) => {
                const isLast = wordIdx === line.words.length - 1;
                const targetWidthPx = Math.max(
                  4,
                  (w.box.width + (isLast ? 0 : 0.004)) * visualWidthPx
                );
                const fontSizePx = Math.max(7, w.box.height * visualHeightPx * 0.84);
                return (
                  <span
                    key={`${lineIdx}_${wordIdx}`}
                    className="ocr-selectable-span"
                    data-target-w={targetWidthPx.toFixed(1)}
                    style={{
                      left: `${w.box.x * 100}%`,
                      top: `${w.box.y * 100}%`,
                      fontSize: `${fontSizePx.toFixed(1)}px`,
                    }}
                  >
                    {w.text}
                    {isLast ? '' : ' '}
                  </span>
                );
              })}
              <br />
            </React.Fragment>
          ))}
          <div className="endOfContent" />
        </div>
      )}

      {/* Lencana Status Auto-OCR / Tombol Aktifkan OCR jika halaman berupa Gambar / Scan */}
      {interactive && isScannedWithoutText && ocrLines.length === 0 && (
        <button
          type="button"
          className="ocr-enable-select-pill"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={handleEnableOcrTextSelection}
          disabled={ocrLoading}
          title="Halaman ini berupa gambar/scan. OCR offline memindai teks, link Zoom, & nomor kontak secara otomatis."
        >
          {ocrLoading ? (
            <>
              <Loader2 size={12} className="spin-icon" />
              <span>Memindai Teks &amp; Link OCR...</span>
            </>
          ) : (
            <>
              <ScanText size={12} />
              <span>Halaman Scan • Aktifkan Blok Teks OCR</span>
            </>
          )}
        </button>
      )}

      {/* Floating Glassmorphism Quick-Action Bar saat Teks Diblok */}
      {interactive && selectionBar && !isSelecting && (
        <div
          className="text-selection-toolbar"
          style={{
            left: selectionBar.anchorX,
            top: selectionBar.anchorY,
          }}
          onMouseDown={(e) => {
            // Cegah browser menghapus blok seleksi teks saat tombol diklik
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="text-sel-action-btn primary"
            onClick={() => void handleCopySelection()}
            title="Salin teks yang diblok (Ctrl+C)"
          >
            {justCopied ? <Check size={12} /> : <Copy size={12} />}
            <span>{justCopied ? 'Tersalin!' : 'Salin'}</span>
          </button>

          {selectionBar.boxes.length > 0 && (
            <>
              <button
                type="button"
                className="text-sel-action-btn"
                onClick={() => void handleEditSelectedText()}
                title="Ubah / edit teks PDF ini secara langsung di tempat"
              >
                <PenLine size={12} />
                <span>Ubah Teks</span>
              </button>

              <button
                type="button"
                className="text-sel-action-btn"
                onClick={handleHighlightSelection}
                title="Beri Stabilo (Highlight) pada teks terpilih"
              >
                <Highlighter size={12} />
                <span>Stabilo</span>
              </button>

              <button
                type="button"
                className="text-sel-action-btn danger"
                onClick={handleRedactSelection}
                title="Tandai Sensor Permanen pada teks terpilih"
              >
                <ShieldAlert size={12} />
                <span>Sensor</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
