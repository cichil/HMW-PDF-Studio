import {
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  TextRun,
} from 'docx';
import { createWorker } from 'tesseract.js';
import type { VirtualPage } from '@/types/pdf';
import { getEffectiveRotation } from '@/lib/coordinates';
import { getCachedPdfProxy } from '@/lib/pdfLoader';

export type WordOcrMode = 'auto' | 'ocr-all' | 'digital-only';
export type WordOcrLanguage = 'ind+eng' | 'ind' | 'eng';

export interface WordTextBlock {
  kind: 'heading1' | 'heading2' | 'paragraph';
  text: string;
}

export interface WordPageContent {
  pageNumber: number;
  sourceMethod: 'digital' | 'ocr';
  ocrConfidence?: number;
  blocks: WordTextBlock[];
  snapshotPng?: {
    bytes: Uint8Array;
    widthPx: number;
    heightPx: number;
  };
}

export interface ConvertToWordProgress {
  currentPage: number;
  totalPages: number;
  percent: number;
  stageLabel: string;
}

export interface ConvertToWordOptions {
  mode: WordOcrMode;
  lang: WordOcrLanguage;
  includeUserTextAnnotations: boolean;
  includePageImages: boolean;
  documentTitle?: string;
  signal?: AbortSignal;
  onProgress?: (progress: ConvertToWordProgress) => void;
}

interface PositionedToken {
  text: string;
  vx: number;
  vy: number;
  width: number;
  fontSize: number;
}

function isPointCoveredByWhiteout(
  normX: number,
  normY: number,
  page: VirtualPage
): boolean {
  for (const ann of page.annotations) {
    if (ann.type !== 'whiteout') continue;
    if (
      normX >= ann.x &&
      normX <= ann.x + ann.width &&
      normY >= ann.y &&
      normY <= ann.y + ann.height
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Mengekstrak blok teks digital terstruktur (mendeteksi heading & paragraf sesuai urutan baca visual).
 */
export async function extractStructuredDigitalBlocks(
  page: VirtualPage,
  includeUserTextAnnotations: boolean
): Promise<{ blocks: WordTextBlock[]; totalCharCount: number }> {
  const pdfDoc = getCachedPdfProxy(page.sourceDocId);
  const tokens: PositionedToken[] = [];

  if (pdfDoc) {
    const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
    const effRot = getEffectiveRotation(page.baseRotation, page.addedRotation);
    const vp = pdfPage.getViewport({ scale: 1, rotation: effRot });
    const textContent = await pdfPage.getTextContent();

    for (const rawItem of textContent.items) {
      if (!('str' in rawItem) || !rawItem.str || !rawItem.str.trim()) continue;
      const tr = rawItem.transform as number[];
      const [vx, vy] = vp.convertToViewportPoint(tr[4] ?? 0, tr[5] ?? 0);
      const normX = vx / Math.max(1, vp.width);
      const normY = vy / Math.max(1, vp.height);

      if (isPointCoveredByWhiteout(normX, normY, page)) {
        continue;
      }

      const fontSize = Math.max(6, Math.hypot(tr[0] ?? 11, tr[1] ?? 0));
      tokens.push({
        text: rawItem.str,
        vx,
        vy,
        width: Math.max(0, rawItem.width ?? 0),
        fontSize,
      });
    }

    if (includeUserTextAnnotations) {
      for (const ann of page.annotations) {
        if (ann.type !== 'text' || !ann.text.trim()) continue;
        const lines = ann.text.split(/\r?\n/);
        lines.forEach((line, idx) => {
          if (!line.trim()) return;
          tokens.push({
            text: line.trim(),
            vx: ann.x * vp.width,
            vy: ann.y * vp.height + (idx + 1) * ann.fontSizePt * 1.25,
            width: ann.width * vp.width,
            fontSize: ann.fontSizePt,
          });
        });
      }
    }
  }

  if (tokens.length === 0) {
    return { blocks: [], totalCharCount: 0 };
  }

  // Urutkan dari atas ke bawah, lalu kiri ke kanan
  tokens.sort((a, b) => (Math.abs(a.vy - b.vy) > 3 ? a.vy - b.vy : a.vx - b.vx));

  interface VisualLine {
    vy: number;
    fontSize: number;
    tokens: PositionedToken[];
  }

  const lines: VisualLine[] = [];
  for (const tok of tokens) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(tok.vy - last.vy) <= Math.max(4, last.fontSize * 0.48)) {
      last.tokens.push(tok);
      last.fontSize = Math.max(last.fontSize, tok.fontSize);
    } else {
      lines.push({
        vy: tok.vy,
        fontSize: tok.fontSize,
        tokens: [tok],
      });
    }
  }

  const renderedLines = lines
    .map((ln) => {
      ln.tokens.sort((a, b) => a.vx - b.vx);
      let combined = '';
      for (let i = 0; i < ln.tokens.length; i++) {
        const curr = ln.tokens[i];
        if (i > 0) {
          const prev = ln.tokens[i - 1];
          const gap = curr.vx - (prev.vx + prev.width);
          if (
            gap > curr.fontSize * 0.16 &&
            !combined.endsWith(' ') &&
            !curr.text.startsWith(' ')
          ) {
            combined += ' ';
          }
        }
        combined += curr.text;
      }
      return {
        vy: ln.vy,
        fontSize: ln.fontSize,
        text: combined.replace(/\s+/g, ' ').trim(),
      };
    })
    .filter((l) => l.text.length > 0);

  if (renderedLines.length === 0) {
    return { blocks: [], totalCharCount: 0 };
  }

  const sortedSizes = [...renderedLines.map((l) => l.fontSize)].sort((a, b) => a - b);
  const medianSize = sortedSizes[Math.floor(sortedSizes.length / 2)] || 11;

  const blocks: WordTextBlock[] = [];
  let currentPara = '';
  let prevVy = renderedLines[0].vy;
  let prevSize = renderedLines[0].fontSize;

  const flushParagraph = () => {
    if (currentPara.trim()) {
      blocks.push({ kind: 'paragraph', text: currentPara.trim() });
    }
    currentPara = '';
  };

  for (const ln of renderedLines) {
    const isHeading1 = ln.fontSize >= medianSize * 1.38 && ln.text.length <= 120;
    const isHeading2 =
      !isHeading1 && ln.fontSize >= medianSize * 1.18 && ln.text.length <= 120;
    const isBullet = /^([•\-*]|\d+[.)])\s+/.test(ln.text);
    const verticalGap = ln.vy - prevVy;
    const isParagraphBreak = verticalGap > Math.max(prevSize, ln.fontSize) * 1.65;

    if (isHeading1 || isHeading2) {
      flushParagraph();
      blocks.push({
        kind: isHeading1 ? 'heading1' : 'heading2',
        text: ln.text,
      });
    } else if (isBullet || isParagraphBreak) {
      flushParagraph();
      currentPara = ln.text;
    } else {
      currentPara = currentPara ? `${currentPara} ${ln.text}` : ln.text;
    }

    prevVy = ln.vy;
    prevSize = ln.fontSize;
  }
  flushParagraph();

  const totalCharCount = blocks.reduce((sum, b) => sum + b.text.length, 0);
  return { blocks, totalCharCount };
}

/**
 * Mengurai teks mentah hasil OCR Tesseract menjadi daftar blok paragraf & subjudul bersih.
 */
export function parseOcrTextToBlocks(rawText: string): WordTextBlock[] {
  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .trim();

  if (!normalized) return [];

  const rawChunks = normalized.split(/\n\s*\n+/);
  const blocks: WordTextBlock[] = [];

  for (const chunk of rawChunks) {
    const lines = chunk
      .split('\n')
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    if (lines.length === 0) continue;

    // Jika 1 baris pendek huruf kapital semua, jadikan subjudul
    if (
      lines.length === 1 &&
      lines[0].length >= 4 &&
      lines[0].length <= 85 &&
      lines[0] === lines[0].toUpperCase() &&
      /[A-Z]/.test(lines[0])
    ) {
      blocks.push({ kind: 'heading2', text: lines[0] });
      continue;
    }

    let buffer = '';
    for (const ln of lines) {
      if (/^([•\-*]|\d+[.)])\s+/.test(ln)) {
        if (buffer) {
          blocks.push({ kind: 'paragraph', text: buffer });
          buffer = '';
        }
        blocks.push({ kind: 'paragraph', text: ln });
      } else if (buffer.endsWith('-') && /^[a-z]/.test(ln)) {
        buffer = buffer.slice(0, -1) + ln;
      } else {
        buffer = buffer ? `${buffer} ${ln}` : ln;
      }
    }
    if (buffer) {
      blocks.push({ kind: 'paragraph', text: buffer });
    }
  }

  return blocks;
}

async function renderVirtualPageToPngBytes(
  page: VirtualPage,
  includeUserEdits: boolean,
  scale = 2.0
): Promise<{ bytes: Uint8Array; widthPx: number; heightPx: number }> {
  const pdfDoc = getCachedPdfProxy(page.sourceDocId);
  if (!pdfDoc) {
    throw new Error('Dokumen sumber PDF tidak tersedia di memori.');
  }

  const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
  const effRot = getEffectiveRotation(page.baseRotation, page.addedRotation);
  const viewport = pdfPage.getViewport({ scale, rotation: effRot });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Gagal membuat canvas offscreen untuk OCR.');
  }

  await pdfPage.render({
    canvas,
    canvasContext: ctx,
    viewport,
  }).promise;

  // Terapkan kotak Whiteout & Teks tambahan pengguna agar hasil OCR sesuai editan layar
  if (includeUserEdits) {
    for (const ann of page.annotations) {
      if (ann.type === 'whiteout') {
        ctx.fillStyle = ann.color || '#ffffff';
        ctx.fillRect(
          ann.x * canvas.width,
          ann.y * canvas.height,
          ann.width * canvas.width,
          ann.height * canvas.height
        );
      } else if (ann.type === 'text' && ann.text.trim()) {
        if (ann.backgroundColor && ann.backgroundColor !== 'transparent') {
          ctx.fillStyle = ann.backgroundColor;
          ctx.fillRect(
            ann.x * canvas.width,
            ann.y * canvas.height,
            ann.width * canvas.width,
            ann.height * canvas.height
          );
        }
        ctx.fillStyle = ann.color || '#111827';
        const pxSize = Math.round(ann.fontSizePt * scale);
        ctx.font = `${ann.italic ? 'italic ' : ''}${ann.bold ? 'bold ' : ''}${pxSize}px Arial, sans-serif`;
        const lines = ann.text.split(/\r?\n/);
        lines.forEach((line, idx) => {
          ctx.fillText(
            line,
            ann.x * canvas.width + 4,
            ann.y * canvas.height + pxSize + idx * pxSize * 1.25
          );
        });
      }
    }
  }

  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Gagal membuat PNG OCR.'))), 'image/png');
  });

  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    widthPx: canvas.width,
    heightPx: canvas.height,
  };
}

async function runOcrOnPngBytes(
  imageBytes: Uint8Array,
  lang: WordOcrLanguage
): Promise<{ text: string; confidence: number }> {
  if (window.electronAPI) {
    return window.electronAPI.recognizeOcr({ imageBytes, lang });
  }

  // Fallback jika dibuka di browser biasa di luar Electron
  const worker = await createWorker(lang.split('+'));
  try {
    const blob = new Blob([imageBytes.slice()], { type: 'image/png' });
    const res = await worker.recognize(blob);
    return {
      text: res.data.text ?? '',
      confidence: res.data.confidence ?? 0,
    };
  } finally {
    await worker.terminate();
  }
}

/**
 * Menyusun dokumen Microsoft Word (.docx) valid dari hasil ekstraksi/OCR lintas halaman.
 */
export async function buildDocxBytesFromPages(
  pagesContent: WordPageContent[],
  options: { documentTitle?: string; includePageImages?: boolean } = {}
): Promise<Uint8Array> {
  const children: Paragraph[] = [];

  pagesContent.forEach((pc, idx) => {
    if (idx > 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }

    if (options.includePageImages && pc.snapshotPng) {
      const maxDocWidthPx = 580;
      const ratio = pc.snapshotPng.heightPx / Math.max(1, pc.snapshotPng.widthPx);
      const targetW = Math.min(maxDocWidthPx, pc.snapshotPng.widthPx);
      const targetH = Math.max(1, Math.round(targetW * ratio));

      children.push(
        new Paragraph({
          spacing: { after: 180 },
          children: [
            new ImageRun({
              type: 'png',
              data: pc.snapshotPng.bytes,
              transformation: {
                width: targetW,
                height: targetH,
              },
            }),
          ],
        })
      );
    }

    if (pc.blocks.length === 0 && !options.includePageImages) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: `[Halaman ${pc.pageNumber}: Tidak ada teks yang terdeteksi]`,
              italics: true,
              color: '64748B',
              font: 'Calibri',
              size: 21,
            }),
          ],
        })
      );
      return;
    }

    for (const block of pc.blocks) {
      if (block.kind === 'heading1') {
        children.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 220, after: 120 },
            children: [
              new TextRun({
                text: block.text,
                bold: true,
                font: 'Calibri',
                size: 30,
                color: '0F172A',
              }),
            ],
          })
        );
      } else if (block.kind === 'heading2') {
        children.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 180, after: 90 },
            children: [
              new TextRun({
                text: block.text,
                bold: true,
                font: 'Calibri',
                size: 26,
                color: '1E293B',
              }),
            ],
          })
        );
      } else {
        children.push(
          new Paragraph({
            spacing: { after: 140, line: 276 },
            children: [
              new TextRun({
                text: block.text,
                font: 'Calibri',
                size: 22,
                color: '111827',
              }),
            ],
          })
        );
      }
    }
  });

  const doc = new Document({
    creator: 'HMW PDF Studio — HMW Studios',
    title: options.documentTitle || 'Hasil Konversi HMW PDF Studio',
    description: 'Dikonversi ke Microsoft Word (.docx) menggunakan HMW PDF Studio',
    sections: [
      {
        properties: {},
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Pipeline utama: mengonversi daftar VirtualPage menjadi file Word (.docx) menggunakan
 * mode Hybrid Otomatis, OCR Penuh, atau Teks Digital Cepat.
 */
export async function convertVirtualPagesToWordDocx(
  pages: VirtualPage[],
  options: ConvertToWordOptions
): Promise<{
  docxBytes: Uint8Array;
  ocrPagesCount: number;
  digitalPagesCount: number;
}> {
  if (pages.length === 0) {
    throw new Error('Tidak ada halaman PDF untuk dikonversi ke Word.');
  }

  const results: WordPageContent[] = [];
  let ocrPagesCount = 0;
  let digitalPagesCount = 0;

  for (let i = 0; i < pages.length; i++) {
    if (options.signal?.aborted) {
      throw new Error('Konversi Word dibatalkan oleh pengguna.');
    }

    const vp = pages[i];
    const pageNum = i + 1;

    let useOcrForPage = options.mode === 'ocr-all';
    let digitalBlocks: WordTextBlock[] = [];

    if (options.mode !== 'ocr-all') {
      options.onProgress?.({
        currentPage: pageNum,
        totalPages: pages.length,
        percent: Math.round((i / pages.length) * 100),
        stageLabel: `Menganalisis lapisan teks Halaman ${pageNum}/${pages.length}...`,
      });

      const extracted = await extractStructuredDigitalBlocks(
        vp,
        options.includeUserTextAnnotations
      );
      digitalBlocks = extracted.blocks;

      // Pada mode otomatis, jika karakter digital < 25 (misal dokumen hasil scan), jalankan OCR
      if (options.mode === 'auto' && extracted.totalCharCount < 25) {
        useOcrForPage = true;
      }
    }

    let snapshotPng: WordPageContent['snapshotPng'] | undefined;

    if (useOcrForPage) {
      options.onProgress?.({
        currentPage: pageNum,
        totalPages: pages.length,
        percent: Math.round(((i + 0.25) / pages.length) * 100),
        stageLabel: `Menjalankan OCR (${options.lang}) pada Halaman ${pageNum}/${pages.length}...`,
      });

      const rendered = await renderVirtualPageToPngBytes(
        vp,
        options.includeUserTextAnnotations,
        2.0
      );
      if (options.includePageImages) {
        snapshotPng = rendered;
      }

      if (options.signal?.aborted) {
        throw new Error('Konversi Word dibatalkan oleh pengguna.');
      }

      const ocrResult = await runOcrOnPngBytes(rendered.bytes, options.lang);
      const ocrBlocks = parseOcrTextToBlocks(ocrResult.text);
      ocrPagesCount++;

      results.push({
        pageNumber: pageNum,
        sourceMethod: 'ocr',
        ocrConfidence: ocrResult.confidence,
        blocks: ocrBlocks,
        snapshotPng,
      });
    } else {
      if (options.includePageImages) {
        snapshotPng = await renderVirtualPageToPngBytes(
          vp,
          options.includeUserTextAnnotations,
          1.5
        );
      }
      digitalPagesCount++;

      results.push({
        pageNumber: pageNum,
        sourceMethod: 'digital',
        blocks: digitalBlocks,
        snapshotPng,
      });
    }
  }

  options.onProgress?.({
    currentPage: pages.length,
    totalPages: pages.length,
    percent: 96,
    stageLabel: 'Menyusun dokumen Microsoft Word (.docx)...',
  });

  const docxBytes = await buildDocxBytesFromPages(results, {
    documentTitle: options.documentTitle,
    includePageImages: options.includePageImages,
  });

  options.onProgress?.({
    currentPage: pages.length,
    totalPages: pages.length,
    percent: 100,
    stageLabel: 'Selesai!',
  });

  return {
    docxBytes,
    ocrPagesCount,
    digitalPagesCount,
  };
}
