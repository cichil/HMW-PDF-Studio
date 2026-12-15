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
import {
  extractGoogleMeetAndTeamsMeetings,
  extractIndonesianMeetingSchedule,
  extractSmartActionEntities,
  isGoogleMeetUrl,
  isMicrosoftTeamsUrl,
  type DetectedOnlineMeeting,
  type SmartActionEntity,
} from '@/lib/smartOfficeIntelligence';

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

export interface DetectedZoomMeeting {
  id: string;
  /** URL resmi untuk bergabung ke Zoom (URL asli dokumen atau https://zoom.us/j/<digits>) */
  joinUrl: string;
  /** Meeting ID terformat rapi (mis. "812 3456 7890") */
  meetingIdFormatted?: string;
  /** Meeting ID murni angka 9-11 digit (mis. "81234567890") */
  meetingIdDigits?: string;
  /** Passcode / Password rapat Zoom (mis. "TKDN2026" atau "123456") */
  passcode?: string;
  /** Apakah URL sudah menyertakan parameter ?pwd=... */
  hasEmbeddedUrlPwd?: boolean;
  /** Daftar kotak interaktif di halaman (pada URL Zoom, Meeting ID, dan Passcode) */
  hotspots: Array<{
    role: 'zoom-url' | 'meeting-id' | 'passcode';
    box: NormalizedHighlightRect;
    label: string;
  }>;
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
      const digitalChars = grouped.reduce((sum, l) => sum + l.text.trim().length, 0);
      if (grouped.length > 0 && digitalChars >= 42) {
        if (allFontsResolved) {
          editableLinesCache.set(cacheKey, grouped);
        }
        return grouped;
      }

      // Jika teks digital sangat minim (< 42 karakter, mis. hanya watermark scanner) dan ada token OCR, gabungkan dengan OCR
      const ocrTokensWithStub = peekCachedPageOcrTokens(page, 'ind+eng');
      if (ocrTokensWithStub && ocrTokensWithStub.length > 0) {
        const ocrRuns: RawPdfTextRun[] = ocrTokensWithStub.map((t) => ({
          text: t.text,
          box: t.box,
          fontSizePt: Math.max(8, Math.round(t.box.height * visualHeightPt * 0.82)),
          fontFamily: 'Helvetica',
          bold: false,
          italic: false,
        }));
        return [...grouped, ...groupRawTextRunsIntoEditableLines(ocrRuns, visualWidthPt, 'ocr')];
      }

      if (grouped.length > 0) {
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
  } else if (
    /^(?:(?:[a-z0-9-]+\.)?zoom\.(?:us|gov|com\.cn)|meet\.google\.com|(?:[a-z0-9-]+\.)?teams\.(?:microsoft|live)\.com)\//i.test(
      cleaned
    )
  ) {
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
  /\b(?:https?:\/\/[^\s<>()"'[\]]+|www\.[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:\/[^\s<>()"'[\]]*)?|(?:(?:[a-z0-9-]+\.)?zoom\.(?:us|gov|com\.cn)|meet\.google\.com|(?:[a-z0-9-]+\.)?teams\.(?:microsoft|live)\.com)\/[^\s<>()"'[\]]+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi;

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

export function formatZoomMeetingId(digitsOnly: string): string {
  const d = digitsOnly.replace(/\D/g, '');
  if (d.length === 11) {
    return `${d.slice(0, 3)} ${d.slice(3, 7)} ${d.slice(7)}`;
  }
  if (d.length === 10) {
    return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
  }
  if (d.length === 9) {
    return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
  }
  return d;
}

export function isZoomUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'zoom.us' ||
      host.endsWith('.zoom.us') ||
      host === 'zoom.gov' ||
      host.endsWith('.zoom.gov') ||
      host === 'zoom.com.cn' ||
      host.endsWith('.zoom.com.cn')
    );
  } catch {
    return false;
  }
}

interface StitchedVisualRow {
  text: string;
  y: number;
  height: number;
  segments: Array<{
    start: number;
    end: number;
    box: NormalizedHighlightRect;
  }>;
}

function stitchLinesIntoVisualRows(
  lines: Array<{ text: string; box: NormalizedHighlightRect }>
): StitchedVisualRow[] {
  const valid = lines.filter((l) => l.text.trim().length > 0 && l.box.width > 0);
  if (valid.length === 0) return [];

  const sorted = [...valid].sort((a, b) => {
    const tolY = Math.max(0.0055, Math.min(a.box.height, b.box.height) * 0.55);
    if (Math.abs(a.box.y - b.box.y) > tolY) {
      return a.box.y - b.box.y;
    }
    return a.box.x - b.box.x;
  });

  const rows: Array<Array<{ text: string; box: NormalizedHighlightRect }>> = [];
  for (const item of sorted) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow) {
      rows.push([item]);
      continue;
    }
    const anchor = lastRow[0];
    const tolY = Math.max(0.0055, Math.min(anchor.box.height, item.box.height) * 0.55);
    if (Math.abs(item.box.y - anchor.box.y) <= tolY) {
      lastRow.push(item);
    } else {
      rows.push([item]);
    }
  }

  return rows.map((cells) => {
    cells.sort((a, b) => a.box.x - b.box.x);
    let combined = '';
    const segments: StitchedVisualRow['segments'] = [];
    let minY = cells[0].box.y;
    let maxY = cells[0].box.y + cells[0].box.height;

    for (let i = 0; i < cells.length; i++) {
      if (i > 0) combined += ' ';
      const start = combined.length;
      const cellText = cells[i].text.trim();
      combined += cellText;
      const end = combined.length;
      segments.push({ start, end, box: cells[i].box });
      minY = Math.min(minY, cells[i].box.y);
      maxY = Math.max(maxY, cells[i].box.y + cells[i].box.height);
    }

    return {
      text: combined,
      y: minY,
      height: Math.max(0.012, maxY - minY),
      segments,
    };
  });
}

function resolveSpanBoxInRow(
  row: StitchedVisualRow,
  matchStart: number,
  matchEnd: number
): NormalizedHighlightRect {
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  let hit = false;

  for (const seg of row.segments) {
    if (seg.end <= matchStart || seg.start >= matchEnd) continue;
    const segLen = Math.max(1, seg.end - seg.start);
    const localStart = Math.max(0, matchStart - seg.start) / segLen;
    const localEnd = Math.min(segLen, matchEnd - seg.start) / segLen;
    const sx1 = seg.box.x + seg.box.width * localStart;
    const sx2 = seg.box.x + seg.box.width * Math.max(localStart + 0.05, localEnd);
    minX = Math.min(minX, sx1);
    maxX = Math.max(maxX, sx2);
    minY = Math.min(minY, seg.box.y);
    maxY = Math.max(maxY, seg.box.y + seg.box.height);
    hit = true;
  }

  if (!hit) {
    const fallbackBox = row.segments[0]?.box ?? { x: 0.1, y: row.y, width: 0.3, height: row.height };
    return fallbackBox;
  }

  return {
    x: clamp01(minX),
    y: clamp01(minY),
    width: clamp01(Math.max(0.015, maxX - minX)),
    height: clamp01(Math.max(0.012, maxY - minY)),
  };
}

/**
 * Mengekstrak undangan Rapat Zoom lengkap (Link Zoom, Meeting ID 9-11 digit, serta Passcode / Password)
 * termasuk format tabel Nota Dinas / Surat Undangan Rapat 2 kolom maupun surat tanpa link URL.
 */
export function extractZoomMeetingsFromTextLines(
  lines: Array<{ text: string; box: NormalizedHighlightRect }>,
  detectedLinks: DetectedPdfLink[] = []
): DetectedZoomMeeting[] {
  const rows = stitchLinesIntoVisualRows(lines);
  if (rows.length === 0 && detectedLinks.length === 0) return [];

  const fullPageText = rows.map((r) => r.text).join('\n');
  const mentionsZoomOnPage = /\bzoom\b/i.test(fullPageText);

  interface UrlSignal {
    url: string;
    digits?: string;
    hasEmbeddedPwd: boolean;
    box: NormalizedHighlightRect;
    y: number;
  }
  interface IdSignal {
    digits: string;
    formatted: string;
    box: NormalizedHighlightRect;
    y: number;
  }
  interface PasscodeSignal {
    passcode: string;
    box: NormalizedHighlightRect;
    y: number;
  }

  const urlSignals: UrlSignal[] = [];
  const idSignals: IdSignal[] = [];
  const passcodeSignals: PasscodeSignal[] = [];

  for (const link of detectedLinks) {
    if (link.url && isZoomUrl(link.url)) {
      const idMatch = link.url.match(/\/(?:j|wc\/join|w|s)\/(\d{9,11})\b/i);
      const hasEmbeddedPwd = /[?&]pwd=[^&#\s]+/i.test(link.url);
      urlSignals.push({
        url: link.url,
        digits: idMatch?.[1],
        hasEmbeddedPwd,
        box: link.box,
        y: link.box.y,
      });
    }
  }

  const MEETING_ID_INLINE_RE =
    /\b(?:m[e3]{1,2}t[iIl1|]ng\s*[iIl1|]d|z[o0]{2}m\s*[iIl1|]d|[iIl1|]d\s*(?:m[e3]{1,2}t[iIl1|]ng|rapat|z[o0]{2}m)|no(?:mor|\.)?\s*m[e3]{1,2}t[iIl1|]ng)\s*(?:[:=;-]\s*|\s+)([0-9Oo]{3,4}(?:[\s.-]?[0-9Oo]{3,4}){1,2})\b/gi;
  const MEETING_ID_LABEL_ONLY_RE =
    /\b(?:m[e3]{1,2}t[iIl1|]ng\s*[iIl1|]d|z[o0]{2}m\s*[iIl1|]d|[iIl1|]d\s*(?:m[e3]{1,2}t[iIl1|]ng|rapat|z[o0]{2}m)|no(?:mor|\.)?\s*m[e3]{1,2}t[iIl1|]ng)\s*[:=;-]?\s*$/i;
  const BARE_ID_VALUE_RE = /^[:=;-]?\s*([0-9Oo]{3,4}(?:[\s.-]?[0-9Oo]{3,4}){1,2})\b/;

  const PASSCODE_INLINE_RE =
    /\b(?:pass\s*c[o0]de|passc[o0]de|passw[o0]rd|k[o0]de\s*(?:sandi|akses|passc[o0]de)|kata\s*sandi|sandi(?:\s+(?:rapat|z[o0]{2}m|m[e3]{1,2}t[iIl1|]ng))?|pwd)\s*(?:[:=;-]\s*|\s+)([A-Za-z0-9@#$%&*!._+-]{2,28}(?:\s+\d{2,4}){0,2})/gi;
  const PASSCODE_LABEL_ONLY_RE =
    /\b(?:pass\s*c[o0]de|passc[o0]de|passw[o0]rd|k[o0]de\s*(?:sandi|akses|passc[o0]de)|kata\s*sandi|sandi(?:\s+(?:rapat|z[o0]{2}m|m[e3]{1,2}t[iIl1|]ng))?)\s*[:=;-]?\s*$/i;
  const BARE_PASSCODE_VALUE_RE = /^[:=;-]?\s*([A-Za-z0-9@#$%&*!._+-]{2,28})\b/;

  const STOP_WORDS = new Set([
    'tidak',
    'tanpa',
    'menyusul',
    'none',
    'nil',
    'meeting',
    'zoom',
    'id',
    'agenda',
    'waktu',
    'hari',
    'tanggal',
    'pukul',
    'tempat',
  ]);

  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const row = rows[rIdx];
    MEETING_ID_INLINE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    let foundIdOnRow = false;

    while ((m = MEETING_ID_INLINE_RE.exec(row.text)) !== null) {
      const digits = m[1].replace(/[Oo]/g, '0').replace(/\D/g, '');
      if (digits.length >= 9 && digits.length <= 11) {
        foundIdOnRow = true;
        idSignals.push({
          digits,
          formatted: formatZoomMeetingId(digits),
          box: resolveSpanBoxInRow(row, m.index, m.index + m[0].length),
          y: row.y,
        });
      }
    }

    if (!foundIdOnRow && MEETING_ID_LABEL_ONLY_RE.test(row.text) && rows[rIdx + 1]) {
      const nextRow = rows[rIdx + 1];
      const bm = nextRow.text.match(BARE_ID_VALUE_RE);
      if (bm) {
        const digits = bm[1].replace(/[Oo]/g, '0').replace(/\D/g, '');
        if (digits.length >= 9 && digits.length <= 11) {
          idSignals.push({
            digits,
            formatted: formatZoomMeetingId(digits),
            box: resolveSpanBoxInRow(nextRow, 0, bm[0].length),
            y: nextRow.y,
          });
        }
      }
    }
  }

  const hasZoomContext = mentionsZoomOnPage || urlSignals.length > 0 || idSignals.length > 0;

  if (hasZoomContext) {
    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const row = rows[rIdx];
      PASSCODE_INLINE_RE.lastIndex = 0;
      let pm: RegExpExecArray | null;
      let foundPassOnRow = false;

      while ((pm = PASSCODE_INLINE_RE.exec(row.text)) !== null) {
        let candidate = pm[1].trim();
        // Jika token pertama bukan murni angka pendek, ambil token pertama saja agar kata berikutnya tidak terbawa
        const parts = candidate.split(/\s+/);
        if (parts.length > 1 && !/^\d{2,4}$/.test(parts[0])) {
          candidate = parts[0];
        }
        candidate = candidate.replace(/[.,;)]+$/, '');
        if (
          candidate.length >= 2 &&
          candidate !== '-' &&
          !STOP_WORDS.has(candidate.toLowerCase())
        ) {
          foundPassOnRow = true;
          const endPos = pm.index + pm[0].indexOf(pm[1]) + candidate.length;
          passcodeSignals.push({
            passcode: candidate,
            box: resolveSpanBoxInRow(row, pm.index, endPos),
            y: row.y,
          });
        }
      }

      if (!foundPassOnRow && PASSCODE_LABEL_ONLY_RE.test(row.text) && rows[rIdx + 1]) {
        const nextRow = rows[rIdx + 1];
        const bpm = nextRow.text.match(BARE_PASSCODE_VALUE_RE);
        if (bpm) {
          const candidate = bpm[1].replace(/[.,;)]+$/, '');
          if (
            candidate.length >= 2 &&
            candidate !== '-' &&
            !STOP_WORDS.has(candidate.toLowerCase())
          ) {
            passcodeSignals.push({
              passcode: candidate,
              box: resolveSpanBoxInRow(nextRow, 0, bpm[0].length),
              y: nextRow.y,
            });
          }
        }
      }
    }
  }

  if (urlSignals.length === 0 && idSignals.length === 0) {
    return [];
  }

  const meetings: DetectedZoomMeeting[] = [];
  const usedIdIndices = new Set<number>();
  const usedPassIndices = new Set<number>();

  // 1) Rangkai mulai dari setiap URL Zoom yang ditemukan
  urlSignals.forEach((uSig, uIdx) => {
    let matchedIdIdx = -1;
    if (uSig.digits) {
      matchedIdIdx = idSignals.findIndex(
        (idS, idx) => !usedIdIndices.has(idx) && idS.digits === uSig.digits
      );
    } else if (urlSignals.length === 1 && idSignals.length === 1 && !usedIdIndices.has(0)) {
      matchedIdIdx = 0;
    }

    const idSig = matchedIdIdx >= 0 ? idSignals[matchedIdIdx] : undefined;
    if (matchedIdIdx >= 0) usedIdIndices.add(matchedIdIdx);

    const anchorY = idSig ? idSig.y : uSig.y;
    let bestPassIdx = -1;
    let bestDist = Infinity;
    passcodeSignals.forEach((pSig, pIdx) => {
      if (usedPassIndices.has(pIdx)) return;
      const dist = Math.abs(pSig.y - anchorY);
      if (dist <= 0.3 && dist < bestDist) {
        bestDist = dist;
        bestPassIdx = pIdx;
      }
    });
    if (bestPassIdx < 0 && passcodeSignals.length === 1 && !usedPassIndices.has(0)) {
      bestPassIdx = 0;
    }
    const passSig = bestPassIdx >= 0 ? passcodeSignals[bestPassIdx] : undefined;
    if (bestPassIdx >= 0) usedPassIndices.add(bestPassIdx);

    const digits = idSig?.digits ?? uSig.digits;
    const hotspots: DetectedZoomMeeting['hotspots'] = [
      {
        role: 'zoom-url',
        box: uSig.box,
        label: 'Tautan Rapat Zoom',
      },
    ];
    if (idSig) {
      hotspots.push({
        role: 'meeting-id',
        box: idSig.box,
        label: `Meeting ID: ${idSig.formatted}`,
      });
    }
    if (passSig) {
      hotspots.push({
        role: 'passcode',
        box: passSig.box,
        label: `Passcode: ${passSig.passcode}`,
      });
    }

    meetings.push({
      id: `zoom_url_${uIdx}_${digits || 'room'}`,
      joinUrl: uSig.url,
      meetingIdDigits: digits,
      meetingIdFormatted: digits ? formatZoomMeetingId(digits) : undefined,
      passcode: passSig?.passcode,
      hasEmbeddedUrlPwd: uSig.hasEmbeddedPwd,
      hotspots,
    });
  });

  // 2) Rangkai Meeting ID mandiri (Nota Dinas yang hanya menulis Meeting ID & Passcode tanpa URL!)
  idSignals.forEach((idSig, idx) => {
    if (usedIdIndices.has(idx)) return;
    usedIdIndices.add(idx);

    let bestPassIdx = -1;
    let bestDist = Infinity;
    passcodeSignals.forEach((pSig, pIdx) => {
      if (usedPassIndices.has(pIdx)) return;
      const dist = Math.abs(pSig.y - idSig.y);
      if (dist <= 0.3 && dist < bestDist) {
        bestDist = dist;
        bestPassIdx = pIdx;
      }
    });
    if (bestPassIdx < 0 && passcodeSignals.length === 1 && !usedPassIndices.has(0)) {
      bestPassIdx = 0;
    }
    const passSig = bestPassIdx >= 0 ? passcodeSignals[bestPassIdx] : undefined;
    if (bestPassIdx >= 0) usedPassIndices.add(bestPassIdx);

    const hotspots: DetectedZoomMeeting['hotspots'] = [
      {
        role: 'meeting-id',
        box: idSig.box,
        label: `Meeting ID: ${idSig.formatted}`,
      },
    ];
    if (passSig) {
      hotspots.push({
        role: 'passcode',
        box: passSig.box,
        label: `Passcode: ${passSig.passcode}`,
      });
    }

    meetings.push({
      id: `zoom_id_${idx}_${idSig.digits}`,
      joinUrl: `https://zoom.us/j/${idSig.digits}`,
      meetingIdDigits: idSig.digits,
      meetingIdFormatted: idSig.formatted,
      passcode: passSig?.passcode,
      hasEmbeddedUrlPwd: false,
      hotspots,
    });
  });

  return meetings;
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

/**
 * Mengambil baik hyperlink umum maupun undangan Rapat Zoom lengkap (Link + Meeting ID + Passcode)
 * pada halaman aktif, sekaligus mendeduplikasi tautan URL Zoom agar ditangani oleh kartu Rapat Zoom.
 */
export async function getDetectedLinksAndZoomForPage(
  page: VirtualPage,
  effectiveRotation?: RotationAngle,
  documentTitle?: string
): Promise<{
  links: DetectedPdfLink[];
  zoomMeetings: DetectedOnlineMeeting[];
  smartEntities: SmartActionEntity[];
}> {
  const effRot =
    effectiveRotation ?? getEffectiveRotation(page.baseRotation, page.addedRotation);
  const allLinks = await getDetectedLinksForPage(page, effRot);
  const textLines = await getEditableTextLinesForPage(page, effRot);
  const unmaskedLines = textLines.filter((l) => !isBoxMaskedByUserEdits(l.box, page));
  const userTextLines = page.annotations
    .filter((a) => a.type === 'text' && a.text.trim().length > 2)
    .map((a) => ({
      text: a.type === 'text' ? a.text : '',
      box: { x: a.x, y: a.y, width: a.width, height: a.height },
    }));

  const combinedLines = [
    ...unmaskedLines.map((l) => ({ text: l.text, box: l.box })),
    ...userTextLines,
  ];

  const schedule = extractIndonesianMeetingSchedule(combinedLines, documentTitle);
  const rawZoom = extractZoomMeetingsFromTextLines(combinedLines, allLinks).map(
    (zm): DetectedOnlineMeeting => ({
      ...zm,
      platform: 'zoom',
      platformLabel: 'Zoom Meeting',
      schedule,
    })
  );
  const otherMeetings = extractGoogleMeetAndTeamsMeetings(combinedLines, allLinks, schedule);
  const allMeetings: DetectedOnlineMeeting[] = [...rawZoom, ...otherMeetings];

  const excludedMeetingDigits = new Set<string>(
    allMeetings.map((m) => m.meetingIdDigits).filter((d): d is string => Boolean(d))
  );
  const smartEntities = extractSmartActionEntities(combinedLines, excludedMeetingDigits);

  if (allMeetings.length === 0) {
    return { links: allLinks, zoomMeetings: [], smartEntities };
  }

  const meetingUrlBoxes = allMeetings.flatMap((zm) =>
    zm.hotspots.filter((h) => h.role === 'zoom-url').map((h) => h.box)
  );
  const filteredLinks = allLinks.filter(
    (link) =>
      !isZoomUrl(link.url) &&
      !isGoogleMeetUrl(link.url) &&
      !isMicrosoftTeamsUrl(link.url) &&
      !meetingUrlBoxes.some((zb) => boxesOverlapSignificantly(zb, link.box))
  );

  return {
    links: filteredLinks,
    zoomMeetings: allMeetings,
    smartEntities,
  };
}
