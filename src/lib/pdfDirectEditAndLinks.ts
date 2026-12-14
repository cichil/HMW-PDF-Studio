import type { PDFDocumentProxy } from 'pdfjs-dist';
import type {
  FontFamilyOption,
  NormalizedHighlightRect,
  RotationAngle,
  VirtualPage,
} from '@/types/pdf';
import {
  getEffectiveRotation,
  getVisualPageDimensions,
  pdfRectToVisualBox,
} from '@/lib/coordinates';
import { getCachedPdfProxy } from '@/lib/pdfLoader';
import { peekCachedPageOcrTokens } from '@/lib/smartSearch';

export interface RawPdfTextRun {
  text: string;
  box: NormalizedHighlightRect;
  fontSizePt: number;
  fontFamily: FontFamilyOption;
  bold: boolean;
  italic: boolean;
}

export interface EditablePdfTextLine {
  id: string;
  text: string;
  box: NormalizedHighlightRect;
  fontSizePt: number;
  fontFamily: FontFamilyOption;
  bold: boolean;
  italic: boolean;
  sourceKind: 'digital' | 'ocr';
}

export interface DetectedPdfLink {
  id: string;
  kind: 'external-url' | 'email' | 'internal-page';
  box: NormalizedHighlightRect;
  /** URL final siap dibuka (https://..., http://..., atau mailto:...) untuk external-url / email */
  url?: string;
  /** Teks tampilan ringkas untuk tooltip / hover preview */
  displayTarget: string;
  /** Khusus internal-page: ID dokumen sumber & indeks halaman 0-based tujuan */
  targetSourceDocId?: string;
  targetSourcePageIndex?: number;
  /** Apakah berasal dari tag /Link asli PDF atau deteksi pintar teks URL/Email */
  origin: 'pdf-annotation' | 'auto-text';
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function rgbToHex(r: number, g: number, b: number): string {
  const to2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

/**
 * Menebak keluarga font standar PDF (Helvetica / TimesRoman / Courier) beserta Bold & Italic
 * dari nama font internal PDF (mis. "BCDEEE+TimesNewRomanPS-BoldItalicMT").
 */
export function inferPdfFontStyle(
  rawFontName?: string,
  styleFamily?: string
): {
  fontFamily: FontFamilyOption;
  bold: boolean;
  italic: boolean;
} {
  const cleanName = String(rawFontName || '').replace(/^[A-Z]{6}\+/, '');
  const combined = `${cleanName} ${styleFamily || ''}`.trim();

  let fontFamily: FontFamilyOption = 'Helvetica';
  if (/courier|mono|consolas|menlo|inconsolata|fira\s*code|lucida\s*console/i.test(combined)) {
    fontFamily = 'Courier';
  } else if (
    /times|georgia|cambria|garamond|palatino|minion|baskerville|book\s*antiqua|\bserif\b/i.test(
      combined
    ) &&
    !/sans[-\s]*serif/i.test(combined)
  ) {
    fontFamily = 'TimesRoman';
  }

  const bold = /bold|black|heavy|semibold|demibold|extrabold|[-_](bd|b)\b/i.test(combined);
  const italic = /italic|oblique|slant|[-_](it|i|obl)\b/i.test(combined);

  return { fontFamily, bold, italic };
}

/**
 * Mengelompokkan potongan TextItem PDF (yang sering terpecah per kata/huruf akibat kerning)
 * menjadi blok baris/sel tabel yang siap diklik untuk Ubah Teks Langsung.
 */
export function groupRawTextRunsIntoEditableLines(
  runs: RawPdfTextRun[],
  visualWidthPt: number,
  sourceKind: 'digital' | 'ocr' = 'digital'
): EditablePdfTextLine[] {
  const valid = runs.filter((r) => r.text.length > 0 && r.box.width > 0 && r.box.height > 0);
  if (valid.length === 0) return [];

  const sorted = [...valid].sort((a, b) => {
    const tolY = Math.max(0.0045, Math.min(a.box.height, b.box.height) * 0.45);
    if (Math.abs(a.box.y - b.box.y) > tolY) {
      return a.box.y - b.box.y;
    }
    return a.box.x - b.box.x;
  });

  const safeWidthPt = Math.max(72, visualWidthPt);
  const lines: EditablePdfTextLine[] = [];

  interface Accumulator {
    text: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    fontSizeSum: number;
    weightSum: number;
    fontFamily: FontFamilyOption;
    boldCount: number;
    italicCount: number;
    runCount: number;
  }

  let acc: Accumulator | null = null;

  const flush = () => {
    if (!acc) return;
    const trimmed = acc.text.replace(/\s+/g, ' ').trim();
    if (trimmed.length > 0) {
      const avgFontPt = Math.max(
        6,
        Math.min(96, Math.round((acc.fontSizeSum / Math.max(1, acc.weightSum)) * 2) / 2)
      );
      lines.push({
        id: `line_${lines.length}_${acc.x1.toFixed(4)}_${acc.y1.toFixed(4)}`,
        text: trimmed,
        box: {
          x: clamp01(acc.x1),
          y: clamp01(acc.y1),
          width: clamp01(Math.max(0.008, acc.x2 - acc.x1)),
          height: clamp01(Math.max(0.01, acc.y2 - acc.y1)),
        },
        fontSizePt: avgFontPt,
        fontFamily: acc.fontFamily,
        bold: acc.boldCount >= Math.ceil(acc.runCount / 2),
        italic: acc.italicCount >= Math.ceil(acc.runCount / 2),
        sourceKind,
      });
    }
    acc = null;
  };

  for (const run of sorted) {
    const rX1 = run.box.x;
    const rY1 = run.box.y;
    const rX2 = run.box.x + run.box.width;
    const rY2 = run.box.y + run.box.height;
    const wLen = Math.max(1, run.text.trim().length);

    if (!acc) {
      acc = {
        text: run.text,
        x1: rX1,
        y1: rY1,
        x2: rX2,
        y2: rY2,
        fontSizeSum: run.fontSizePt * wLen,
        weightSum: wLen,
        fontFamily: run.fontFamily,
        boldCount: run.bold ? 1 : 0,
        italicCount: run.italic ? 1 : 0,
        runCount: 1,
      };
      continue;
    }

    const currH = acc.y2 - acc.y1;
    const sameBaseline = Math.abs(rY1 - acc.y1) <= Math.max(currH, run.box.height) * 0.48;
    const gapNorm = rX1 - acc.x2;
    const avgFontPt = acc.fontSizeSum / Math.max(1, acc.weightSum);
    // Pisahkan jika jarak horizontal antar kata melebihi ~1.85 em agar kolom tabel tidak menyatu
    const maxColumnGapNorm = Math.max(0.014, (avgFontPt * 1.85) / safeWidthPt);

    if (sameBaseline && gapNorm >= -0.012 && gapNorm <= maxColumnGapNorm) {
      const avgCharWidthNorm = Math.max(
        0.003,
        run.box.width / Math.max(1, run.text.length)
      );
      const needsSpace =
        gapNorm > avgCharWidthNorm * 0.24 &&
        !acc.text.endsWith(' ') &&
        !run.text.startsWith(' ');

      acc.text += (needsSpace ? ' ' : '') + run.text;
      acc.x1 = Math.min(acc.x1, rX1);
      acc.y1 = Math.min(acc.y1, rY1);
      acc.x2 = Math.max(acc.x2, rX2);
      acc.y2 = Math.max(acc.y2, rY2);
      acc.fontSizeSum += run.fontSizePt * wLen;
      acc.weightSum += wLen;
      if (run.bold) acc.boldCount += 1;
      if (run.italic) acc.italicCount += 1;
      acc.runCount += 1;
    } else {
      flush();
      acc = {
        text: run.text,
        x1: rX1,
        y1: rY1,
        x2: rX2,
        y2: rY2,
        fontSizeSum: run.fontSizePt * wLen,
        weightSum: wLen,
        fontFamily: run.fontFamily,
        boldCount: run.bold ? 1 : 0,
        italicCount: run.italic ? 1 : 0,
        runCount: 1,
      };
    }
  }

  flush();
  return lines;
}

const editableLinesCache = new Map<string, EditablePdfTextLine[]>();

export function clearDirectEditCacheForSource(sourceDocId: string): void {
  for (const key of Array.from(editableLinesCache.keys())) {
    if (key.startsWith(`${sourceDocId}:`)) {
      editableLinesCache.delete(key);
    }
  }
}

export async function getEditableTextLinesForPage(
  page: VirtualPage,
  effectiveRotation?: RotationAngle
): Promise<EditablePdfTextLine[]> {
  const effRot =
    effectiveRotation ?? getEffectiveRotation(page.baseRotation, page.addedRotation);
  const { visualWidthPt, visualHeightPt } = getVisualPageDimensions(
    page.widthPt,
    page.heightPt,
    effRot
  );
  const cacheKey = `${page.sourceDocId}:${page.sourcePageIndex}:${effRot}`;
  const cached = editableLinesCache.get(cacheKey);
  if (cached && cached.length > 0) {
    return cached;
  }

  const pdfDoc = getCachedPdfProxy(page.sourceDocId);
  if (pdfDoc) {
    try {
      const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
      const content = await pdfPage.getTextContent();
      const styles = (content.styles ?? {}) as Record<string, { fontFamily?: string }>;
      const geom = {
        widthPt: page.widthPt,
        heightPt: page.heightPt,
        cropXPt: page.cropXPt,
        cropYPt: page.cropYPt,
      };

      const runs: RawPdfTextRun[] = [];
      let allFontsResolved = true;
      for (const item of content.items) {
        if (!('str' in item) || !item.str || !item.str.trim()) continue;
        const tr = item.transform as number[];
        const tx = tr[4] ?? 0;
        const ty = tr[5] ?? 0;
        const fontH = Math.max(
          6,
          Math.hypot(tr[2] ?? 0, tr[3] ?? 0) || Math.hypot(tr[0] ?? 11, tr[1] ?? 0)
        );
        const itemW = Math.max(3, item.width || item.str.length * fontH * 0.5);

        const box = pdfRectToVisualBox(
          [tx, ty - fontH * 0.22, tx + itemW, ty + fontH * 0.88],
          geom,
          effRot
        );

        const fontName = 'fontName' in item ? String(item.fontName || '') : '';
        let resolvedPdfFontName = fontName;
        try {
          const commonObjs = (pdfPage as unknown as {
            commonObjs?: { has?: (k: string) => boolean; get?: (k: string) => { name?: string } };
          }).commonObjs;
          if (fontName && commonObjs?.has?.(fontName)) {
            const fontObj = commonObjs.get?.(fontName);
            if (fontObj?.name) {
              resolvedPdfFontName = `${fontObj.name} ${fontName}`;
            }
          } else if (fontName) {
            allFontsResolved = false;
          }
        } catch {
          // Gunakan fallback styles[fontName]
        }
        const styleMeta = inferPdfFontStyle(resolvedPdfFontName, styles[fontName]?.fontFamily);

        runs.push({
          text: item.str,
          box,
          fontSizePt: fontH,
          fontFamily: styleMeta.fontFamily,
          bold: styleMeta.bold,
          italic: styleMeta.italic,
        });
      }

      const grouped = groupRawTextRunsIntoEditableLines(runs, visualWidthPt, 'digital');
      if (grouped.length > 0) {
        if (allFontsResolved) {
          editableLinesCache.set(cacheKey, grouped);
        }
        return grouped;
      }
    } catch {
      // Fallback ke token OCR bila ada
    }
  }

  // Fallback: jika halaman berupa PDF hasil scan yang sudah dipindai OCR
  const ocrTokens = peekCachedPageOcrTokens(page, 'ind+eng');
  if (ocrTokens && ocrTokens.length > 0) {
    const ocrRuns: RawPdfTextRun[] = ocrTokens.map((t) => ({
      text: t.text,
      box: t.box,
      fontSizePt: Math.max(8, Math.round(t.box.height * visualHeightPt * 0.82)),
      fontFamily: 'Helvetica',
      bold: false,
      italic: false,
    }));
    return groupRawTextRunsIntoEditableLines(ocrRuns, visualWidthPt, 'ocr');
  }

  return [];
}

/**
 * Mengambil sampel warna kertas (latar belakang) dan warna tinta huruf langsung dari piksel <canvas>
 * halaman PDF di sekitar kotak teks agar hasil Ubah Teks menyatu mulus tanpa belang.
 */
export function sampleCanvasPaperAndInkColors(
  canvas: HTMLCanvasElement | null,
  box: NormalizedHighlightRect
): { backgroundColor: string; textColor: string } {
  const fallback = { backgroundColor: '#ffffff', textColor: '#15161b' };
  if (!canvas || canvas.width < 4 || canvas.height < 4) return fallback;

  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallback;

    const cw = canvas.width;
    const ch = canvas.height;
    const padPx = 4;
    const x0 = Math.max(0, Math.floor(box.x * cw) - padPx);
    const y0 = Math.max(0, Math.floor(box.y * ch) - padPx);
    const x1 = Math.min(cw - 1, Math.ceil((box.x + box.width) * cw) + padPx);
    const y1 = Math.min(ch - 1, Math.ceil((box.y + box.height) * ch) + padPx);
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    if (w < 3 || h < 3) return fallback;

    const img = ctx.getImageData(x0, y0, w, h).data;
    const borderSamples: Array<{ r: number; g: number; b: number; lum: number }> = [];

    const pushPx = (px: number, py: number) => {
      const idx = (py * w + px) * 4;
      const r = img[idx];
      const g = img[idx + 1];
      const b = img[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      borderSamples.push({ r, g, b, lum });
    };

    const stepX = Math.max(1, Math.floor(w / 24));
    const stepY = Math.max(1, Math.floor(h / 10));
    for (let x = 0; x < w; x += stepX) {
      pushPx(x, 0);
      pushPx(x, h - 1);
    }
    for (let y = 1; y < h - 1; y += stepY) {
      pushPx(0, y);
      pushPx(w - 1, y);
    }

    if (borderSamples.length === 0) return fallback;
    borderSamples.sort((a, b) => a.lum - b.lum);
    // Ambil persentil ke-72 dari piksel tepi agar terhindar dari bayangan huruf baris tetangga
    const bgPick = borderSamples[Math.min(borderSamples.length - 1, Math.floor(borderSamples.length * 0.72))];
    const bgColor = rgbToHex(bgPick.r, bgPick.g, bgPick.b);

    // Cari piksel tinta di bagian dalam yang memiliki kontras kuat terhadap kertas
    const inkCandidates: Array<{ r: number; g: number; b: number; dist: number }> = [];
    const inStepX = Math.max(1, Math.floor(w / 32));
    const inStepY = Math.max(1, Math.floor(h / 12));
    for (let y = 2; y < h - 2; y += inStepY) {
      for (let x = 2; x < w - 2; x += inStepX) {
        const idx = (y * w + x) * 4;
        const r = img[idx];
        const g = img[idx + 1];
        const b = img[idx + 2];
        const dist = Math.hypot(r - bgPick.r, g - bgPick.g, b - bgPick.b);
        if (dist > 65) {
          inkCandidates.push({ r, g, b, dist });
        }
      }
    }

    if (inkCandidates.length < 3) {
      return {
        backgroundColor: bgColor,
        textColor: bgPick.lum < 128 ? '#ffffff' : '#15161b',
      };
    }

    // Ambil kelompok 35% piksel dengan kontras terkuat (inti goresan huruf, bukan anti-aliasing tepi)
    inkCandidates.sort((a, b) => b.dist - a.dist);
    const coreCount = Math.max(1, Math.ceil(inkCandidates.length * 0.35));
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    for (let i = 0; i < coreCount; i++) {
      sumR += inkCandidates[i].r;
      sumG += inkCandidates[i].g;
      sumB += inkCandidates[i].b;
    }

    return {
      backgroundColor: bgColor,
      textColor: rgbToHex(sumR / coreCount, sumG / coreCount, sumB / coreCount),
    };
  } catch {
    return fallback;
  }
}

/**
 * Membersihkan & memvalidasi URL atau email dari PDF agar aman dibuka (memblokir javascript:, file:, ms-msdt:, dll).
 */
export function sanitizePdfHyperlinkUrl(rawInput: string | null | undefined): {
  url: string;
  kind: 'external-url' | 'email';
  displayTarget: string;
} | null {
  if (typeof rawInput !== 'string') return null;
  let cleaned = rawInput.trim();
  if (!cleaned || cleaned.length > 2048) return null;

  // Buang tanda baca penutup kalimat di ujung URL hasil deteksi teks (sambil menjaga kurung seimbang seperti Wikipedia)
  while (/[.,;:!?'"]$/.test(cleaned)) {
    cleaned = cleaned.slice(0, -1);
  }
  while (cleaned.endsWith(')')) {
    const openCount = (cleaned.match(/\(/g) || []).length;
    const closeCount = (cleaned.match(/\)/g) || []).length;
    if (closeCount > openCount) {
      cleaned = cleaned.slice(0, -1);
    } else {
      break;
    }
  }

  if (/^mailto:/i.test(cleaned)) {
    const addr = cleaned.slice(7).trim();
    if (/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\?[a-zA-Z0-9=&%._+-]*)?$/.test(addr)) {
      return {
        url: `mailto:${addr}`,
        kind: 'email',
        displayTarget: addr.split('?')[0],
      };
    }
    return null;
  }

  if (/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(cleaned)) {
    return {
      url: `mailto:${cleaned}`,
      kind: 'email',
      displayTarget: cleaned,
    };
  }

  if (/^www\.[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }

  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (!parsed.hostname || (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost')) {
      return null;
    }
    return {
      url: parsed.toString(),
      kind: 'external-url',
      displayTarget: parsed.toString(),
    };
  } catch {
    return null;
  }
}

const AUTO_LINK_REGEX =
  /\b(?:https?:\/\/[^\s<>()"'[\]]+|www\.[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:\/[^\s<>()"'[\]]*)?|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi;

/**
 * Mendeteksi URL (https://..., http://..., www....) dan alamat email secara otomatis
 * dari baris teks PDF meskipun dokumen tidak memiliki objek hyperlink /Subtype /Link.
 */
export function extractAutoLinksFromTextLines(
  lines: Array<{ text: string; box: NormalizedHighlightRect }>
): DetectedPdfLink[] {
  const results: DetectedPdfLink[] = [];

  lines.forEach((line, lineIdx) => {
    const text = line.text;
    if (!text || text.length < 5) return;
    AUTO_LINK_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = AUTO_LINK_REGEX.exec(text)) !== null) {
      const rawToken = match[0];
      const sanitized = sanitizePdfHyperlinkUrl(rawToken);
      if (!sanitized) continue;

      // Hitung panjang bersih tanpa tanda baca ekor yang dibuang
      let effectiveLen = rawToken.length;
      let trimmedToken = rawToken;
      while (/[.,;:!?'")]$/.test(trimmedToken) && trimmedToken.length > sanitized.displayTarget.length) {
        trimmedToken = trimmedToken.slice(0, -1);
        effectiveLen = trimmedToken.length;
      }

      const totalChars = Math.max(1, text.length);
      const fracStart = clamp01(match.index / totalChars);
      const fracWidth = clamp01(Math.max(0.015, effectiveLen / totalChars));

      results.push({
        id: `autolink_${lineIdx}_${match.index}`,
        kind: sanitized.kind,
        box: {
          x: clamp01(line.box.x + line.box.width * fracStart),
          y: line.box.y,
          width: clamp01(Math.min(1 - (line.box.x + line.box.width * fracStart), line.box.width * fracWidth)),
          height: line.box.height,
        },
        url: sanitized.url,
        displayTarget: sanitized.displayTarget,
        origin: 'auto-text',
      });
    }
  });

  return results;
}

function boxesOverlapSignificantly(a: NormalizedHighlightRect, b: NormalizedHighlightRect): boolean {
  const xOverlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const yOverlap = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  if (xOverlap <= 0 || yOverlap <= 0) return false;
  const inter = xOverlap * yOverlap;
  const minArea = Math.max(1e-6, Math.min(a.width * a.height, b.width * b.height));
  return inter / minArea >= 0.35;
}

function isBoxMaskedByUserEdits(box: NormalizedHighlightRect, page: VirtualPage): boolean {
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;
  for (const ann of page.annotations) {
    const masks =
      ann.type === 'whiteout' ||
      ann.type === 'redact' ||
      (ann.type === 'text' &&
        (ann.isDirectEdit || (Boolean(ann.backgroundColor) && ann.backgroundColor !== 'transparent')));
    if (!masks) continue;
    if (cx >= ann.x && cx <= ann.x + ann.width && cy >= ann.y && cy <= ann.y + ann.height) {
      return true;
    }
  }
  return false;
}

async function resolvePdfInternalDestPageIndex(
  pdfDoc: PDFDocumentProxy,
  rawDest: unknown
): Promise<number | null> {
  try {
    let explicit = rawDest;
    if (typeof explicit === 'string') {
      explicit = await pdfDoc.getDestination(explicit);
    }
    if (Array.isArray(explicit) && explicit.length > 0) {
      const ref = explicit[0];
      if (typeof ref === 'number' && Number.isFinite(ref)) {
        return Math.max(0, Math.min(pdfDoc.numPages - 1, ref));
      }
      if (ref && typeof ref === 'object') {
        const idx = await pdfDoc.getPageIndex(
          ref as Parameters<PDFDocumentProxy['getPageIndex']>[0]
        );
        return Math.max(0, Math.min(pdfDoc.numPages - 1, idx));
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Mengambil seluruh hyperlink aktif pada halaman:
 * 1) Tag /Subtype /Link asli PDF (URL eksternal, mailto, maupun lompatan halaman daftar isi internal)
 * 2) Auto-detect teks URL & Email pada teks PDF digital / OCR
 * 3) Auto-detect teks URL & Email pada kotak teks hasil edit pengguna
 */
export async function getDetectedLinksForPage(
  page: VirtualPage,
  effectiveRotation?: RotationAngle
): Promise<DetectedPdfLink[]> {
  const effRot =
    effectiveRotation ?? getEffectiveRotation(page.baseRotation, page.addedRotation);
  const links: DetectedPdfLink[] = [];

  const pdfDoc = getCachedPdfProxy(page.sourceDocId);
  if (pdfDoc) {
    try {
      const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
      const rawAnnots = await pdfPage.getAnnotations();
      const geom = {
        widthPt: page.widthPt,
        heightPt: page.heightPt,
        cropXPt: page.cropXPt,
        cropYPt: page.cropYPt,
      };

      for (let i = 0; i < rawAnnots.length; i++) {
        const a = rawAnnots[i] as Record<string, unknown>;
        if (a.subtype !== 'Link' || !Array.isArray(a.rect) || a.rect.length < 4) continue;

        const box = pdfRectToVisualBox(
          [
            Number(a.rect[0]) || 0,
            Number(a.rect[1]) || 0,
            Number(a.rect[2]) || 0,
            Number(a.rect[3]) || 0,
          ],
          geom,
          effRot
        );
        if (box.width <= 0.002 || box.height <= 0.002) continue;
        if (isBoxMaskedByUserEdits(box, page)) continue;

        const rawUrl =
          typeof a.url === 'string'
            ? a.url
            : typeof a.unsafeUrl === 'string'
              ? a.unsafeUrl
              : null;

        if (rawUrl) {
          const sanitized = sanitizePdfHyperlinkUrl(rawUrl);
          if (sanitized) {
            links.push({
              id: `pdflink_${i}`,
              kind: sanitized.kind,
              box,
              url: sanitized.url,
              displayTarget: sanitized.displayTarget,
              origin: 'pdf-annotation',
            });
          }
          continue;
        }

        if (a.dest) {
          const destPageIdx = await resolvePdfInternalDestPageIndex(pdfDoc, a.dest);
          if (destPageIdx !== null) {
            links.push({
              id: `pdfdest_${i}`,
              kind: 'internal-page',
              box,
              displayTarget: `Lompat ke Halaman Asli ${destPageIdx + 1}`,
              targetSourceDocId: page.sourceDocId,
              targetSourcePageIndex: destPageIdx,
              origin: 'pdf-annotation',
            });
          }
        }
      }
    } catch {
      // Lanjutkan ke auto-detect teks
    }
  }

  // Auto-detect teks URL & Email dari baris teks halaman
  const textLines = await getEditableTextLinesForPage(page, effRot);
  const unmaskedLines = textLines.filter((l) => !isBoxMaskedByUserEdits(l.box, page));
  const autoFromPdf = extractAutoLinksFromTextLines(unmaskedLines);

  for (const candidate of autoFromPdf) {
    const alreadyCovered = links.some((existing) =>
      boxesOverlapSignificantly(existing.box, candidate.box)
    );
    if (!alreadyCovered) {
      links.push(candidate);
    }
  }

  // Auto-detect teks URL & Email dari anotasi teks yang baru ditambahkan/diedit pengguna
  const userTextLines = page.annotations
    .filter((a) => a.type === 'text' && a.text.trim().length > 4)
    .map((a) => ({
      text: a.type === 'text' ? a.text : '',
      box: { x: a.x, y: a.y, width: a.width, height: a.height },
    }));

  const autoFromUserText = extractAutoLinksFromTextLines(userTextLines).map((item, idx) => ({
    ...item,
    id: `usertextlink_${idx}_${item.id}`,
  }));

  for (const candidate of autoFromUserText) {
    links.push(candidate);
  }

  return links;
}
