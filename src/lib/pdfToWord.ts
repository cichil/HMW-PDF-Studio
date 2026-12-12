import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type { VirtualPage } from '@/types/pdf';
import type { OcrWordBox } from '@/types/electron';
import { getEffectiveRotation } from '@/lib/coordinates';
import { getCachedPdfProxy } from '@/lib/pdfLoader';
import {
  renderPageForOcr,
  type OcrEnhancePreset,
} from '@/lib/ocrImagePreprocess';
import {
  cleanOcrLineText,
  isDecorativeNoiseLine,
  joinWrappedLinesSmart,
  ocrWordsToSpatialTokens,
  reconstructWordLayoutFromTokens,
  type SpatialWordToken,
  type WordLayoutElement,
  type WordParagraphAlignment,
  type WordTableElement,
} from '@/lib/wordLayoutBuilder';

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
  elements?: WordLayoutElement[];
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
  enhancePreset?: OcrEnhancePreset;
  preserveLayout?: boolean;
  includeUserTextAnnotations: boolean;
  includePageImages: boolean;
  documentTitle?: string;
  signal?: AbortSignal;
  onProgress?: (progress: ConvertToWordProgress) => void;
}

export interface SinglePageOcrPreviewResult {
  previewImageDataUrl: string;
  formattedText: string;
  confidence: number;
  wordCount: number;
  tablesDetected: number;
  appliedSkewDeg: number;
  effectiveDpi: number;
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

function parseTsvFallbackInBrowser(tsv: string | null | undefined): OcrWordBox[] {
  if (!tsv) return [];
  const lines = tsv.split(/\r?\n/);
  const words: OcrWordBox[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i]?.split('\t') ?? [];
    if (cols.length < 12 || cols[0] !== '5') continue;
    const text = cols.slice(11).join('\t').trim();
    const width = Number(cols[8]) || 0;
    const height = Number(cols[9]) || 0;
    const confidence = Number(cols[10]) || 0;
    if (!text || width <= 0 || height <= 0) continue;
    if (!/[\p{L}\p{N}]/u.test(text) && confidence < 25) continue;
    words.push({
      text,
      confidence,
      left: Number(cols[6]) || 0,
      top: Number(cols[7]) || 0,
      width,
      height,
      blockNum: Number(cols[2]) || 0,
      parNum: Number(cols[3]) || 0,
      lineNum: Number(cols[4]) || 0,
      wordNum: Number(cols[5]) || 0,
    });
  }
  return words;
}

/**
 * Mengekstrak token spasial 2D beserta deteksi huruf tebal/miring dari lapisan PDF digital.
 */
export async function extractSpatialDigitalTokens(
  page: VirtualPage,
  includeUserTextAnnotations: boolean
): Promise<{
  tokens: SpatialWordToken[];
  totalCharCount: number;
  pageWidthPt: number;
  pageHeightPt: number;
}> {
  const pdfDoc = getCachedPdfProxy(page.sourceDocId);
  const tokens: SpatialWordToken[] = [];
  let totalCharCount = 0;
  let pageWidthPt = page.widthPt || 595.28;
  let pageHeightPt = page.heightPt || 841.89;

  if (pdfDoc) {
    const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
    const effRot = getEffectiveRotation(page.baseRotation, page.addedRotation);
    const vp = pdfPage.getViewport({ scale: 1, rotation: effRot });
    pageWidthPt = Math.max(72, vp.width);
    pageHeightPt = Math.max(72, vp.height);

    const textContent = await pdfPage.getTextContent();
    const stylesRecord = (textContent.styles ?? {}) as Record<
      string,
      { fontFamily?: string } | undefined
    >;

    for (const rawItem of textContent.items) {
      if (!('str' in rawItem) || !rawItem.str || !rawItem.str.trim()) continue;
      const tr = rawItem.transform as number[];
      const [vx, vy] = vp.convertToViewportPoint(tr[4] ?? 0, tr[5] ?? 0);
      const fontSize = Math.max(
        6.5,
        Math.hypot(tr[2] ?? 0, tr[3] ?? 0) || Math.hypot(tr[0] ?? 11, tr[1] ?? 0)
      );
      const itemW = Math.max(4, rawItem.width || rawItem.str.length * fontSize * 0.48);

      // Baseline vy pada PDF berada di bagian bawah huruf; geser ke puncak kotak huruf
      const topPx = Math.max(0, vy - fontSize * 0.86);
      const normX = Math.min(1, Math.max(0, vx / pageWidthPt));
      const normY = Math.min(1, Math.max(0, topPx / pageHeightPt));
      const normW = Math.min(1 - normX, Math.max(0.003, itemW / pageWidthPt));
      const normH = Math.min(1, Math.max(0.006, (fontSize * 1.12) / pageHeightPt));

      if (isPointCoveredByWhiteout(normX + normW * 0.5, normY + normH * 0.5, page)) {
        continue;
      }

      const fontName = 'fontName' in rawItem ? String(rawItem.fontName ?? '') : '';
      const familyName = stylesRecord[fontName]?.fontFamily ?? '';
      const combinedFontMeta = `${fontName} ${familyName}`.toLowerCase();
      const isBold = /bold|black|heavy|demi|semibold/.test(combinedFontMeta);
      const isItalic = /italic|oblique/.test(combinedFontMeta);

      // Jika satu item teks berisi beberapa kolom yang dipisah >= 3 spasi, pecah proporsional
      const rawStr = rawItem.str;
      if (/\S\s{3,}\S/.test(rawStr)) {
        const subRegex = /\S+(?:\s{1,2}\S+)*/g;
        let m: RegExpExecArray | null;
        const totalLen = Math.max(1, rawStr.length);
        while ((m = subRegex.exec(rawStr)) !== null) {
          const subText = m[0].trim();
          if (!subText) continue;
          const fracStart = m.index / totalLen;
          const fracWidth = Math.max(0.02, m[0].length / totalLen);
          tokens.push({
            text: subText,
            x: Math.min(1, normX + normW * fracStart),
            y: normY,
            width: Math.min(1, normW * fracWidth),
            height: normH,
            fontSizePt: fontSize,
            bold: isBold,
            italic: isItalic,
          });
          totalCharCount += subText.length;
        }
      } else {
        const trimmed = rawStr.trim();
        tokens.push({
          text: trimmed,
          x: normX,
          y: normY,
          width: normW,
          height: normH,
          fontSizePt: fontSize,
          bold: isBold,
          italic: isItalic,
        });
        totalCharCount += trimmed.length;
      }
    }

    if (includeUserTextAnnotations) {
      for (const ann of page.annotations) {
        if (ann.type !== 'text' || !ann.text.trim()) continue;
        const lines = ann.text.split(/\r?\n/);
        lines.forEach((line, idx) => {
          const clean = line.trim();
          if (!clean) return;
          const lineHNorm = (ann.fontSizePt * 1.2) / pageHeightPt;
          tokens.push({
            text: clean,
            x: ann.x,
            y: Math.min(0.98, ann.y + idx * lineHNorm * 1.15),
            width: Math.max(0.04, ann.width),
            height: Math.max(0.01, lineHNorm),
            fontSizePt: ann.fontSizePt,
            bold: ann.bold,
            italic: ann.italic,
          });
          totalCharCount += clean.length;
        });
      }
    }
  }

  return { tokens, totalCharCount, pageWidthPt, pageHeightPt };
}

/**
 * Mengekstrak blok teks digital terstruktur (kompatibel penuh dengan antarmuka WordTextBlock).
 */
export async function extractStructuredDigitalBlocks(
  page: VirtualPage,
  includeUserTextAnnotations: boolean
): Promise<{
  blocks: WordTextBlock[];
  elements: WordLayoutElement[];
  totalCharCount: number;
}> {
  const { tokens, totalCharCount } = await extractSpatialDigitalTokens(
    page,
    includeUserTextAnnotations
  );
  if (tokens.length === 0) {
    return { blocks: [], elements: [], totalCharCount: 0 };
  }

  const elements = reconstructWordLayoutFromTokens(tokens, { preserveLayout: true });
  const blocks = convertLayoutElementsToLegacyBlocks(elements);

  return { blocks, elements, totalCharCount };
}

function convertLayoutElementsToLegacyBlocks(
  elements: WordLayoutElement[]
): WordTextBlock[] {
  const blocks: WordTextBlock[] = [];
  for (const el of elements) {
    if (el.type === 'paragraph') {
      blocks.push({
        kind:
          el.kind === 'heading1'
            ? 'heading1'
            : el.kind === 'heading2'
              ? 'heading2'
              : 'paragraph',
        text: el.text,
      });
    } else {
      for (const row of el.rows) {
        const line = row
          .map((c) => c.text.trim())
          .filter(Boolean)
          .join('  |  ');
        if (line) {
          blocks.push({ kind: 'paragraph', text: line });
        }
      }
    }
  }
  return blocks;
}

/**
 * Mengurai teks mentah hasil OCR Tesseract (fallback teks datar) menjadi daftar blok paragraf & subjudul bersih.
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
      .map((l) => cleanOcrLineText(l))
      .filter((l) => l.length > 0 && !isDecorativeNoiseLine(l));

    if (lines.length === 0) continue;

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
      const isBulletOrKeyVal =
        /^([•\-*]|\d+[.)])\s+/.test(ln) ||
        /^[\p{L}\p{N} ./()-]{2,26}\s*:\s+.+$/u.test(ln);

      if (isBulletOrKeyVal) {
        if (buffer) {
          blocks.push({ kind: 'paragraph', text: buffer });
          buffer = '';
        }
        blocks.push({ kind: 'paragraph', text: ln });
      } else {
        buffer = buffer ? joinWrappedLinesSmart(buffer, ln) : ln;
      }
    }
    if (buffer) {
      blocks.push({ kind: 'paragraph', text: buffer });
    }
  }

  return blocks;
}

/**
 * Mengubah daftar WordLayoutElement menjadi teks terformat bersih untuk pratinjau & fitur Salin Teks.
 */
export function formatLayoutElementsAsPlainText(
  elements: WordLayoutElement[]
): string {
  const sections: string[] = [];

  for (const el of elements) {
    if (el.type === 'paragraph') {
      sections.push(el.text);
    } else {
      const tableLines = el.rows.map((row) =>
        row
          .map((c) => c.text.trim())
          .join(el.borderStyle === 'none' ? '\t' : '  |  ')
          .trimEnd()
      );
      sections.push(tableLines.join('\n'));
    }
  }

  return sections.join('\n\n').trim();
}

async function runOcrWithWordsOnPngBytes(
  imageBytes: Uint8Array,
  lang: WordOcrLanguage,
  effectiveDpi = 300
): Promise<{ text: string; confidence: number; words: OcrWordBox[] }> {
  if (window.electronAPI) {
    return window.electronAPI.recognizeOcr({
      imageBytes,
      lang,
      includeWordBoxes: true,
      dpi: effectiveDpi,
    });
  }

  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker(lang.split('+'));
  try {
    await worker.setParameters({
      user_defined_dpi: String(effectiveDpi),
      preserve_interword_spaces: '1',
    });
    const blob = new Blob([imageBytes.slice()], { type: 'image/png' });
    const res = await worker.recognize(blob, {}, { text: true, tsv: true });
    return {
      text: res.data.text ?? '',
      confidence: res.data.confidence ?? 0,
      words: parseTsvFallbackInBrowser(res.data.tsv),
    };
  } finally {
    await worker.terminate();
  }
}

/**
 * Menjalankan pratinjau OCR 300 DPI cepat untuk 1 halaman aktif (menampilkan gambar hasil pembersihan
 * bayangan/pelurusan miring beserta hasil rekonstruksi teks dan tabel).
 */
export async function previewSinglePageOcr(
  page: VirtualPage,
  options: {
    lang: WordOcrLanguage;
    enhancePreset?: OcrEnhancePreset;
    preserveLayout?: boolean;
    includeUserTextAnnotations?: boolean;
  }
): Promise<SinglePageOcrPreviewResult> {
  const rendered = await renderPageForOcr({
    page,
    includeUserEdits: options.includeUserTextAnnotations !== false,
    targetDpi: 300,
    preset: options.enhancePreset ?? 'auto-enhance',
    enableDeskew: true,
    includeDataUrl: true,
  });

  const ocrRes = await runOcrWithWordsOnPngBytes(
    rendered.bytes,
    options.lang,
    rendered.effectiveDpi
  );

  const effRot = getEffectiveRotation(page.baseRotation, page.addedRotation);
  const isRotated90 = effRot === 90 || effRot === 270;
  const pageWidthPt = isRotated90 ? page.heightPt : page.widthPt;
  const pageHeightPt = isRotated90 ? page.widthPt : page.heightPt;

  let formattedText = '';
  let tablesDetected = 0;

  if (ocrRes.words.length > 0) {
    const tokens = ocrWordsToSpatialTokens(
      ocrRes.words,
      rendered.widthPx,
      rendered.heightPx,
      pageWidthPt || 595.28,
      pageHeightPt || 841.89
    );
    const elements = reconstructWordLayoutFromTokens(tokens, {
      preserveLayout: options.preserveLayout !== false,
    });
    tablesDetected = elements.filter((e) => e.type === 'table').length;
    formattedText = formatLayoutElementsAsPlainText(elements);
  } else {
    const fallbackBlocks = parseOcrTextToBlocks(ocrRes.text);
    formattedText = fallbackBlocks.map((b) => b.text).join('\n\n');
  }

  return {
    previewImageDataUrl: rendered.dataUrl ?? '',
    formattedText,
    confidence: Math.round(ocrRes.confidence * 10) / 10,
    wordCount: ocrRes.words.length,
    tablesDetected,
    appliedSkewDeg: rendered.appliedSkewDeg,
    effectiveDpi: rendered.effectiveDpi,
  };
}

function mapDocxAlignment(align: WordParagraphAlignment) {
  switch (align) {
    case 'center':
      return AlignmentType.CENTER;
    case 'right':
      return AlignmentType.RIGHT;
    case 'justified':
      return AlignmentType.JUSTIFIED;
    default:
      return AlignmentType.LEFT;
  }
}

function buildDocxTableFromElement(tableEl: WordTableElement): Table {
  // Lebar konten halaman A4 (11906 twips) dikurangi margin kiri+kanan (2 x 1080 twips) = 9746 twips
  const totalBodyTwips = 9740;
  const colTwips = tableEl.columnWidthsPct.map((pct) =>
    Math.max(680, Math.round((pct / 100) * totalBodyTwips))
  );

  const subtleBorder =
    tableEl.borderStyle === 'grid'
      ? { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' }
      : { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };

  const bordersConfig = {
    top: subtleBorder,
    bottom: subtleBorder,
    left: subtleBorder,
    right: subtleBorder,
    insideHorizontal: subtleBorder,
    insideVertical: subtleBorder,
  };

  return new Table({
    layout: TableLayoutType.FIXED,
    width: { size: totalBodyTwips, type: WidthType.DXA },
    columnWidths: colTwips,
    borders: bordersConfig,
    rows: tableEl.rows.map((row, rowIdx) => {
      const isHeader = tableEl.hasHeaderRow && rowIdx === 0;
      return new TableRow({
        tableHeader: isHeader,
        children: row.map((cell, colIdx) => {
          const cellWidth = colTwips[colIdx] ?? Math.floor(totalBodyTwips / Math.max(1, row.length));
          return new TableCell({
            width: { size: cellWidth, type: WidthType.DXA },
            shading: isHeader
              ? { type: ShadingType.CLEAR, fill: 'F1F5F9', color: 'auto' }
              : undefined,
            margins: {
              top: tableEl.borderStyle === 'grid' ? 75 : 35,
              bottom: tableEl.borderStyle === 'grid' ? 75 : 35,
              left: tableEl.borderStyle === 'grid' ? 110 : 40,
              right: tableEl.borderStyle === 'grid' ? 110 : 80,
            },
            children: [
              new Paragraph({
                alignment:
                  cell.alignment === 'right'
                    ? AlignmentType.RIGHT
                    : cell.alignment === 'center'
                      ? AlignmentType.CENTER
                      : AlignmentType.LEFT,
                spacing: { after: 0, line: 250 },
                children: [
                  new TextRun({
                    text: cell.text,
                    bold: Boolean(cell.bold || isHeader),
                    font: 'Calibri',
                    size: 21, // 10.5 pt agar tabel muat proporsional
                    color: '0F172A',
                  }),
                ],
              }),
            ],
          });
        }),
      });
    }),
  });
}

/**
 * Menyusun dokumen Microsoft Word (.docx) valid dari hasil ekstraksi/OCR lintas halaman,
 * lengkap dengan dukungan Tabel, Kolom Formulir, Perataan Tengah/Kanan/Justify, dan Ukuran Font.
 */
export async function buildDocxBytesFromPages(
  pagesContent: WordPageContent[],
  options: { documentTitle?: string; includePageImages?: boolean } = {}
): Promise<Uint8Array> {
  const children: Array<Paragraph | Table> = [];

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

    const hasRichElements = pc.elements && pc.elements.length > 0;
    const hasLegacyBlocks = pc.blocks && pc.blocks.length > 0;

    if (!hasRichElements && !hasLegacyBlocks && !options.includePageImages) {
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

    if (hasRichElements && pc.elements) {
      for (const el of pc.elements) {
        if (el.type === 'table') {
          children.push(buildDocxTableFromElement(el));
          children.push(new Paragraph({ spacing: { after: 100 }, children: [] }));
        } else {
          const halfPtSize = Math.max(17, Math.min(48, Math.round(el.fontSizePt * 2)));
          children.push(
            new Paragraph({
              heading:
                el.kind === 'heading1'
                  ? HeadingLevel.HEADING_1
                  : el.kind === 'heading2'
                    ? HeadingLevel.HEADING_2
                    : undefined,
              alignment: mapDocxAlignment(el.alignment),
              indent: el.indentLeftTwips ? { left: el.indentLeftTwips } : undefined,
              spacing: {
                before: el.kind === 'heading1' ? 180 : el.kind === 'heading2' ? 140 : 0,
                after: el.spaceAfterTwips ?? 120,
                line: 268,
              },
              children: [
                new TextRun({
                  text: el.text,
                  bold: Boolean(el.bold),
                  italics: Boolean(el.italic),
                  font: 'Calibri',
                  size: halfPtSize,
                  color:
                    el.kind === 'heading1'
                      ? '0F172A'
                      : el.kind === 'heading2'
                        ? '1E293B'
                        : '111827',
                }),
              ],
            })
          );
        }
      }
      return;
    }

    // Fallback kompatibilitas untuk blocks sederhana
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
        properties: {
          page: {
            margin: {
              top: 1080, // 0.75 inci
              bottom: 1080,
              left: 1080,
              right: 1080,
            },
          },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Pipeline utama: mengonversi daftar VirtualPage menjadi file Word (.docx) menggunakan
 * pra-pemrosesan 300 DPI + Auto-Deskew + Rekonstruksi Tata Letak Spasial 2D & Tabel.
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
  const enhancePreset = options.enhancePreset ?? 'auto-enhance';
  const preserveLayout = options.preserveLayout !== false;

  for (let i = 0; i < pages.length; i++) {
    if (options.signal?.aborted) {
      throw new Error('Konversi Word dibatalkan oleh pengguna.');
    }

    const vp = pages[i];
    const pageNum = i + 1;

    let useOcrForPage = options.mode === 'ocr-all';
    let digitalBlocks: WordTextBlock[] = [];
    let digitalElements: WordLayoutElement[] = [];

    if (options.mode !== 'ocr-all') {
      options.onProgress?.({
        currentPage: pageNum,
        totalPages: pages.length,
        percent: Math.round((i / pages.length) * 100),
        stageLabel: `Menganalisis tata letak teks Halaman ${pageNum}/${pages.length}...`,
      });

      const extracted = await extractSpatialDigitalTokens(
        vp,
        options.includeUserTextAnnotations
      );

      if (extracted.tokens.length > 0) {
        digitalElements = reconstructWordLayoutFromTokens(extracted.tokens, {
          preserveLayout,
        });
        digitalBlocks = convertLayoutElementsToLegacyBlocks(digitalElements);
      }

      if (options.mode === 'auto' && extracted.totalCharCount < 25) {
        useOcrForPage = true;
      }
    }

    let snapshotPng: WordPageContent['snapshotPng'] | undefined;

    if (useOcrForPage) {
      options.onProgress?.({
        currentPage: pageNum,
        totalPages: pages.length,
        percent: Math.round(((i + 0.15) / pages.length) * 100),
        stageLabel: `Menajamkan gambar 300 DPI & meluruskan scan Halaman ${pageNum}/${pages.length}...`,
      });

      const rendered = await renderPageForOcr({
        page: vp,
        includeUserEdits: options.includeUserTextAnnotations,
        targetDpi: 300,
        preset: enhancePreset,
        enableDeskew: true,
      });

      if (options.includePageImages) {
        // Gunakan resolusi visual bersih 150 DPI untuk lampiran gambar agar ukuran file .docx tetap hemat
        const visualSnap = await renderPageForOcr({
          page: vp,
          includeUserEdits: options.includeUserTextAnnotations,
          targetDpi: 150,
          preset: 'clean-300dpi',
          enableDeskew: false,
        });
        snapshotPng = {
          bytes: visualSnap.bytes,
          widthPx: visualSnap.widthPx,
          heightPx: visualSnap.heightPx,
        };
      }

      if (options.signal?.aborted) {
        throw new Error('Konversi Word dibatalkan oleh pengguna.');
      }

      options.onProgress?.({
        currentPage: pageNum,
        totalPages: pages.length,
        percent: Math.round(((i + 0.45) / pages.length) * 100),
        stageLabel: `Mengenali teks & tabel OCR (${options.lang}) Halaman ${pageNum}/${pages.length}...`,
      });

      const ocrResult = await runOcrWithWordsOnPngBytes(
        rendered.bytes,
        options.lang,
        rendered.effectiveDpi
      );

      const effRot = getEffectiveRotation(vp.baseRotation, vp.addedRotation);
      const isRot90 = effRot === 90 || effRot === 270;
      const pWidthPt = (isRot90 ? vp.heightPt : vp.widthPt) || 595.28;
      const pHeightPt = (isRot90 ? vp.widthPt : vp.heightPt) || 841.89;

      let ocrElements: WordLayoutElement[] = [];
      let ocrBlocks: WordTextBlock[] = [];

      if (ocrResult.words.length > 0) {
        const spatialTokens = ocrWordsToSpatialTokens(
          ocrResult.words,
          rendered.widthPx,
          rendered.heightPx,
          pWidthPt,
          pHeightPt
        );
        ocrElements = reconstructWordLayoutFromTokens(spatialTokens, {
          preserveLayout,
        });
        ocrBlocks = convertLayoutElementsToLegacyBlocks(ocrElements);
      } else {
        ocrBlocks = parseOcrTextToBlocks(ocrResult.text);
      }

      ocrPagesCount++;

      results.push({
        pageNumber: pageNum,
        sourceMethod: 'ocr',
        ocrConfidence: ocrResult.confidence,
        blocks: ocrBlocks,
        elements: ocrElements.length > 0 ? ocrElements : undefined,
        snapshotPng,
      });
    } else {
      if (options.includePageImages) {
        const visualSnap = await renderPageForOcr({
          page: vp,
          includeUserEdits: options.includeUserTextAnnotations,
          targetDpi: 150,
          preset: 'clean-300dpi',
          enableDeskew: false,
        });
        snapshotPng = {
          bytes: visualSnap.bytes,
          widthPx: visualSnap.widthPx,
          heightPx: visualSnap.heightPx,
        };
      }
      digitalPagesCount++;

      results.push({
        pageNumber: pageNum,
        sourceMethod: 'digital',
        blocks: digitalBlocks,
        elements: digitalElements.length > 0 ? digitalElements : undefined,
        snapshotPng,
      });
    }
  }

  options.onProgress?.({
    currentPage: pages.length,
    totalPages: pages.length,
    percent: 96,
    stageLabel: 'Menyusun tabel & tata letak Microsoft Word (.docx)...',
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
