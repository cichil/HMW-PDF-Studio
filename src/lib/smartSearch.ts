import { OPS, type PDFPageProxy } from 'pdfjs-dist';
import type {
  NormalizedHighlightRect,
  SearchMatch,
  VirtualPage,
} from '@/types/pdf';
import type { OcrWordBox } from '@/types/electron';
import { getEffectiveRotation, pdfRectToVisualBox } from '@/lib/coordinates';
import { getCachedPdfProxy } from '@/lib/pdfLoader';
import {
  mapBoxFromDeskewedToOriginal,
  renderPageForOcr,
} from '@/lib/ocrImagePreprocess';

export type SearchOcrMode = 'auto' | 'force-ocr' | 'digital-only';

export interface SmartSearchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  fuzzy: boolean;
  ocrMode: SearchOcrMode;
  ocrLang: 'ind+eng' | 'ind' | 'eng';
}

export interface IndexedTokenSpan {
  text: string;
  startOffset: number;
  endOffset: number;
  box: NormalizedHighlightRect;
  sourceKind: 'digital' | 'ocr' | 'annotation';
}

export interface PageSearchIndex {
  fullText: string;
  spans: IndexedTokenSpan[];
  usedOcr: boolean;
}

export interface SearchProgressStatus {
  currentPage: number;
  totalPages: number;
  isRunningOcr: boolean;
  label: string;
}

// Cache hasil OCR per halaman+rotasi+bahasa agar pencarian berikutnya instan (0ms)
const ocrTokensCache = new Map<
  string,
  Array<{ text: string; box: NormalizedHighlightRect; sourceKind: 'ocr' }>
>();

// Deduplikasi promise OCR yang sedang berjalan agar halaman yang sama tidak dipindai 2x bersamaan
const ocrInFlightMap = new Map<
  string,
  Promise<Array<{ text: string; box: NormalizedHighlightRect; sourceKind: 'ocr' }>>
>();

let autoOcrSerialChain: Promise<void> = Promise.resolve();

/**
 * Mendeteksi apakah suatu halaman PDF merupakan hasil scan gambar (memiliki operator gambar raster
 * tetapi minim/tanpa teks digital bawaan, termasuk PDF scan dengan watermark pendek seperti "CamScanner").
 * Halaman A4 kosong murni (0 gambar & 0 teks) akan mengembalikan `false` agar tidak membuang CPU OCR.
 */
export async function detectIsScannedImagePdfPage(
  pdfPage: PDFPageProxy,
  printableChars: number
): Promise<boolean> {
  if (printableChars >= 42) return false;
  try {
    const opList = await pdfPage.getOperatorList();
    const fns = opList.fnArray;
    for (let i = 0; i < fns.length; i++) {
      const fn = fns[i];
      if (
        fn === OPS.paintImageXObject ||
        fn === OPS.paintInlineImageXObject ||
        fn === OPS.paintImageMaskXObject ||
        fn === OPS.paintImageXObjectRepeat
      ) {
        return true;
      }
    }
    return false;
  } catch {
    return printableChars < 8;
  }
}

export function clearOcrSearchCacheForSource(sourceDocId: string): void {
  for (const key of Array.from(ocrTokensCache.keys())) {
    if (key.startsWith(`${sourceDocId}:`)) {
      ocrTokensCache.delete(key);
    }
  }
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function isBoxCoveredByWhiteout(
  box: NormalizedHighlightRect,
  page: VirtualPage
): boolean {
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;
  for (const ann of page.annotations) {
    const masksOldText =
      ann.type === 'whiteout' ||
      ann.type === 'redact' ||
      (ann.type === 'text' &&
        (ann.isDirectEdit || (Boolean(ann.backgroundColor) && ann.backgroundColor !== 'transparent')));
    if (!masksOldText) continue;
    if (
      cx >= ann.x &&
      cx <= ann.x + ann.width &&
      cy >= ann.y &&
      cy <= ann.y + ann.height
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Menyusun indeks teks bersatu beserta rentang offset karakter -> kotak koordinat visual [0..1].
 */
export function buildPageIndexFromRawTokens(
  rawTokens: Array<{
    text: string;
    box: NormalizedHighlightRect;
    sourceKind: 'digital' | 'ocr' | 'annotation';
  }>,
  usedOcr: boolean
): PageSearchIndex {
  // Urutkan sesuai urutan baca visual: baris atas ke bawah, lalu kiri ke kanan
  const sorted = [...rawTokens]
    .map((t) => ({ ...t, text: t.text.replace(/\s+/g, ' ').trim() }))
    .filter((t) => t.text.length > 0)
    .sort((a, b) => {
      const tolY = Math.max(0.008, Math.min(a.box.height, b.box.height) * 0.55);
      if (Math.abs(a.box.y - b.box.y) > tolY) {
        return a.box.y - b.box.y;
      }
      return a.box.x - b.box.x;
    });

  const spans: IndexedTokenSpan[] = [];
  const parts: string[] = [];
  let cursor = 0;

  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    if (i > 0) {
      parts.push(' ');
      cursor += 1;
    }
    const startOffset = cursor;
    const endOffset = cursor + item.text.length;
    parts.push(item.text);
    cursor = endOffset;

    spans.push({
      text: item.text,
      startOffset,
      endOffset,
      box: {
        x: clamp01(item.box.x),
        y: clamp01(item.box.y),
        width: clamp01(Math.max(0.006, item.box.width)),
        height: clamp01(Math.max(0.011, item.box.height)),
      },
      sourceKind: item.sourceKind,
    });
  }

  return {
    fullText: parts.join(''),
    spans,
    usedOcr,
  };
}

function mergeSameLineBoxes(boxes: NormalizedHighlightRect[]): NormalizedHighlightRect[] {
  if (boxes.length <= 1) return boxes;
  const merged: NormalizedHighlightRect[] = [{ ...boxes[0] }];

  for (let i = 1; i < boxes.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = boxes[i];
    const sameLine = Math.abs(curr.y - prev.y) <= Math.max(prev.height, curr.height) * 0.55;
    const closeHorizontally = curr.x - (prev.x + prev.width) <= 0.035 && curr.x >= prev.x - 0.01;

    if (sameLine && closeHorizontally) {
      const minX = Math.min(prev.x, curr.x);
      const maxX = Math.max(prev.x + prev.width, curr.x + curr.width);
      const minY = Math.min(prev.y, curr.y);
      const maxY = Math.max(prev.y + prev.height, curr.y + curr.height);
      merged[merged.length - 1] = {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
      };
    } else {
      merged.push({ ...curr });
    }
  }

  return merged;
}

function computeHighlightBoxesForOffsetRange(
  spans: IndexedTokenSpan[],
  matchStart: number,
  matchEnd: number
): { boxes: NormalizedHighlightRect[]; primarySource: 'digital' | 'ocr' | 'annotation' } {
  const rawBoxes: NormalizedHighlightRect[] = [];
  let primarySource: 'digital' | 'ocr' | 'annotation' = 'digital';
  let foundFirst = false;

  for (const sp of spans) {
    if (sp.endOffset <= matchStart) continue;
    if (sp.startOffset >= matchEnd) break;

    if (!foundFirst) {
      primarySource = sp.sourceKind;
      foundFirst = true;
    }

    const ovStart = Math.max(matchStart, sp.startOffset);
    const ovEnd = Math.min(matchEnd, sp.endOffset);
    const spanLen = Math.max(1, sp.endOffset - sp.startOffset);
    const fracStart = (ovStart - sp.startOffset) / spanLen;
    const fracWidth = (ovEnd - ovStart) / spanLen;

    rawBoxes.push({
      x: clamp01(sp.box.x + sp.box.width * fracStart),
      y: sp.box.y,
      width: clamp01(Math.max(0.006, sp.box.width * fracWidth)),
      height: sp.box.height,
    });
  }

  return {
    boxes: mergeSameLineBoxes(rawBoxes),
    primarySource,
  };
}

function isWordChar(ch: string | undefined): boolean {
  if (!ch) return false;
  return /[\p{L}\p{N}_]/u.test(ch);
}

/**
 * Menormalkan kemiripan karakter yang sering tertukar pada hasil scan / fotokopi buram.
 */
export function foldOcrLookalikes(input: string): string {
  return input
    .toLowerCase()
    .replace(/rn/g, 'm')
    .replace(/[0]/g, 'o')
    .replace(/[1l|!]/g, 'i')
    .replace(/[5]/g, 's')
    .replace(/[8]/g, 'b')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinDistance(a: string, b: string, maxAllowed = 3): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maxAllowed) return maxAllowed + 1;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > maxAllowed) return maxAllowed + 1;
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function buildSnippet(fullText: string, start: number, end: number): string {
  const padBefore = 26;
  const padAfter = 34;
  const s = Math.max(0, start - padBefore);
  const e = Math.min(fullText.length, end + padAfter);
  const prefix = s > 0 ? '…' : '';
  const suffix = e < fullText.length ? '…' : '';
  return `${prefix}${fullText.slice(s, e)}${suffix}`;
}

/**
 * Mencari seluruh kecocokan (baik presisi maupun toleran typo/scan fuzzy) di dalam PageSearchIndex.
 */
export function searchWithinPageIndex(
  index: PageSearchIndex,
  virtualPageId: string,
  pageNumber: number,
  rawQuery: string,
  options: Pick<SmartSearchOptions, 'caseSensitive' | 'wholeWord' | 'fuzzy'>
): SearchMatch[] {
  const cleanQuery = rawQuery.trim().replace(/\s+/g, ' ');
  if (!cleanQuery || index.fullText.length === 0) return [];

  const matches: SearchMatch[] = [];
  const occupiedRanges: Array<[number, number]> = [];

  const haystack = options.caseSensitive ? index.fullText : index.fullText.toLowerCase();
  const needle = options.caseSensitive ? cleanQuery : cleanQuery.toLowerCase();

  let pos = 0;
  while (pos <= haystack.length - needle.length) {
    const found = haystack.indexOf(needle, pos);
    if (found < 0) break;
    const matchEnd = found + needle.length;

    let validBoundary = true;
    if (options.wholeWord) {
      const before = found > 0 ? index.fullText[found - 1] : undefined;
      const after = matchEnd < index.fullText.length ? index.fullText[matchEnd] : undefined;
      if (isWordChar(before) || isWordChar(after)) {
        validBoundary = false;
      }
    }

    if (validBoundary) {
      const { boxes, primarySource } = computeHighlightBoxesForOffsetRange(
        index.spans,
        found,
        matchEnd
      );
      occupiedRanges.push([found, matchEnd]);
      matches.push({
        id: `${virtualPageId}_m_${found}`,
        virtualPageId,
        pageNumber,
        matchedText: index.fullText.slice(found, matchEnd),
        snippet: buildSnippet(index.fullText, found, matchEnd),
        sourceKind: index.usedOcr && primarySource === 'digital' ? 'ocr' : primarySource,
        isFuzzy: false,
        boxes,
      });
      pos = matchEnd;
    } else {
      pos = found + 1;
    }
  }

  // Pass 2: Fuzzy / Toleran salah baca OCR (mis. "Kw1tansi" cocok dengan "Kwitansi")
  if (options.fuzzy && cleanQuery.length >= 4) {
    const wordTokens: Array<{
      word: string;
      startOffset: number;
      endOffset: number;
    }> = [];
    const wordRegex = /[\p{L}\p{N}_-]+/gu;
    let m: RegExpExecArray | null;
    while ((m = wordRegex.exec(index.fullText)) !== null) {
      wordTokens.push({
        word: m[0],
        startOffset: m.index,
        endOffset: m.index + m[0].length,
      });
    }

    const queryWords = cleanQuery.split(' ').filter(Boolean);
    const windowLen = Math.max(1, queryWords.length);
    const foldedQuery = foldOcrLookalikes(cleanQuery);
    const lowerQuery = cleanQuery.toLowerCase();
    const maxDist = cleanQuery.length >= 8 ? 2 : 1;

    for (let i = 0; i + windowLen <= wordTokens.length; i++) {
      const wStart = wordTokens[i].startOffset;
      const wEnd = wordTokens[i + windowLen - 1].endOffset;

      // Lewati jika sudah tercakup oleh hasil eksak
      const overlapsExact = occupiedRanges.some(
        ([es, ee]) => Math.max(es, wStart) < Math.min(ee, wEnd)
      );
      if (overlapsExact) continue;

      const candidateRaw = index.fullText.slice(wStart, wEnd);
      const candidateLower = candidateRaw.toLowerCase();
      const candidateFolded = foldOcrLookalikes(candidateRaw);

      const isLookalikeMatch =
        foldedQuery.length >= 3 && candidateFolded === foldedQuery;
      const isEditDistMatch =
        !isLookalikeMatch &&
        levenshteinDistance(candidateLower, lowerQuery, maxDist) <= maxDist;

      if (isLookalikeMatch || isEditDistMatch) {
        const { boxes, primarySource } = computeHighlightBoxesForOffsetRange(
          index.spans,
          wStart,
          wEnd
        );
        occupiedRanges.push([wStart, wEnd]);
        matches.push({
          id: `${virtualPageId}_f_${wStart}`,
          virtualPageId,
          pageNumber,
          matchedText: candidateRaw,
          snippet: buildSnippet(index.fullText, wStart, wEnd),
          sourceKind: index.usedOcr && primarySource === 'digital' ? 'ocr' : primarySource,
          isFuzzy: true,
          boxes,
        });
      }
    }
  }

  matches.sort((a, b) => {
    const ay = a.boxes[0]?.y ?? 0;
    const by = b.boxes[0]?.y ?? 0;
    if (Math.abs(ay - by) > 0.01) return ay - by;
    return (a.boxes[0]?.x ?? 0) - (b.boxes[0]?.x ?? 0);
  });

  return matches;
}

async function extractDigitalTokensWithBoxes(page: VirtualPage): Promise<{
  tokens: Array<{
    text: string;
    box: NormalizedHighlightRect;
    sourceKind: 'digital' | 'annotation';
  }>;
  digitalCharCount: number;
}> {
  const pdfDoc = getCachedPdfProxy(page.sourceDocId);
  const tokens: Array<{
    text: string;
    box: NormalizedHighlightRect;
    sourceKind: 'digital' | 'annotation';
  }> = [];
  let digitalCharCount = 0;

  const effRot = getEffectiveRotation(page.baseRotation, page.addedRotation);
  const geom = {
    widthPt: page.widthPt,
    heightPt: page.heightPt,
    cropXPt: page.cropXPt,
    cropYPt: page.cropYPt,
  };

  if (pdfDoc) {
    const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
    const content = await pdfPage.getTextContent();

    for (const item of content.items) {
      if (!('str' in item) || !item.str || !item.str.trim()) continue;
      const tr = item.transform as number[];
      const tx = tr[4] ?? 0;
      const ty = tr[5] ?? 0;
      const fontH = Math.max(
        8,
        Math.hypot(tr[2] ?? 0, tr[3] ?? 0) || Math.hypot(tr[0] ?? 11, tr[1] ?? 0)
      );
      const itemW = Math.max(4, item.width || item.str.length * fontH * 0.5);

      const box = pdfRectToVisualBox(
        [tx, ty - fontH * 0.22, tx + itemW, ty + fontH * 0.88],
        geom,
        effRot
      );

      if (isBoxCoveredByWhiteout(box, page)) continue;

      tokens.push({
        text: item.str,
        box,
        sourceKind: 'digital',
      });
      digitalCharCount += item.str.trim().length;
    }
  }

  // Sertakan anotasi teks pengguna di halaman ini
  for (const ann of page.annotations) {
    if (ann.type === 'text' && ann.text.trim()) {
      tokens.push({
        text: ann.text.trim(),
        box: {
          x: ann.x,
          y: ann.y,
          width: ann.width,
          height: ann.height,
        },
        sourceKind: 'annotation',
      });
    }
  }

  return { tokens, digitalCharCount };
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
    if (!text || width <= 0 || height <= 0) continue;
    words.push({
      text,
      confidence: Number(cols[10]) || 0,
      left: Number(cols[6]) || 0,
      top: Number(cols[7]) || 0,
      width,
      height,
    });
  }
  return words;
}

async function executeOcrWordIndexingForPage(
  page: VirtualPage,
  lang: 'ind+eng' | 'ind' | 'eng',
  cacheKey: string
): Promise<Array<{ text: string; box: NormalizedHighlightRect; sourceKind: 'ocr' }>> {
  const pdfDoc = getCachedPdfProxy(page.sourceDocId);
  if (!pdfDoc) return [];

  // Render halaman pada 240 DPI dengan perataan bayangan, auto-deskew & penajaman huruf
  const rendered = await renderPageForOcr({
    page,
    includeUserEdits: false,
    targetDpi: 240,
    preset: 'auto-enhance',
    enableDeskew: true,
  });

  let words: OcrWordBox[] = [];
  if (window.electronAPI) {
    const res = await window.electronAPI.recognizeOcr({
      imageBytes: rendered.bytes,
      lang,
      includeWordBoxes: true,
      dpi: rendered.effectiveDpi,
    });
    words = res.words ?? [];
  } else {
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker(lang.split('+'));
    try {
      await worker.setParameters({
        user_defined_dpi: String(rendered.effectiveDpi),
        preserve_interword_spaces: '1',
      });
      const blob = new Blob([rendered.bytes.slice()], { type: 'image/png' });
      const res = await worker.recognize(blob, {}, { text: true, tsv: true });
      words = parseTsvFallbackInBrowser(res.data.tsv);
    } finally {
      await worker.terminate();
    }
  }

  const imgW = Math.max(1, rendered.widthPx);
  const imgH = Math.max(1, rendered.heightPx);

  const tokens = words
    .map((w) => {
      const rawBox = {
        x: clamp01(w.left / imgW),
        y: clamp01(w.top / imgH),
        width: clamp01(w.width / imgW),
        height: clamp01(w.height / imgH),
      };
      const mapped = mapBoxFromDeskewedToOriginal(
        rawBox,
        imgW,
        imgH,
        rendered.appliedSkewDeg
      );
      return {
        text: w.text,
        box: {
          x: clamp01(mapped.x),
          y: clamp01(mapped.y),
          width: clamp01(mapped.width),
          height: clamp01(mapped.height),
        },
        sourceKind: 'ocr' as const,
      };
    })
    .filter((tok) => !isBoxCoveredByWhiteout(tok.box, page));

  ocrTokensCache.set(cacheKey, tokens);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('hmw:ocr-page-updated', {
        detail: {
          pageId: page.id,
          sourceDocId: page.sourceDocId,
          sourcePageIndex: page.sourcePageIndex,
        },
      })
    );
  }
  return tokens;
}

export function isPageOcrCached(
  page: VirtualPage,
  lang: 'ind+eng' | 'ind' | 'eng'
): boolean {
  const effRot = getEffectiveRotation(page.baseRotation, page.addedRotation);
  const cacheKey = `${page.sourceDocId}:${page.sourcePageIndex}:${effRot}:${lang}`;
  return ocrTokensCache.has(cacheKey);
}

export function peekCachedPageOcrTokens(
  page: VirtualPage,
  lang: 'ind+eng' | 'ind' | 'eng' = 'ind+eng'
): Array<{ text: string; box: NormalizedHighlightRect; sourceKind: 'ocr' }> | null {
  const effRot = getEffectiveRotation(page.baseRotation, page.addedRotation);
  const prefix = `${page.sourceDocId}:${page.sourcePageIndex}:${effRot}:`;
  const exact = ocrTokensCache.get(`${prefix}${lang}`);
  if (exact) return exact;
  for (const [key, val] of ocrTokensCache.entries()) {
    if (key.startsWith(prefix)) return val;
  }
  return null;
}

async function runOcrWordIndexingForPage(
  page: VirtualPage,
  lang: 'ind+eng' | 'ind' | 'eng'
): Promise<Array<{ text: string; box: NormalizedHighlightRect; sourceKind: 'ocr' }>> {
  const effRot = getEffectiveRotation(page.baseRotation, page.addedRotation);
  const cacheKey = `${page.sourceDocId}:${page.sourcePageIndex}:${effRot}:${lang}`;
  const cached = ocrTokensCache.get(cacheKey);
  if (cached) return cached;

  const existingInFlight = ocrInFlightMap.get(cacheKey);
  if (existingInFlight) return existingInFlight;

  const promise = executeOcrWordIndexingForPage(page, lang, cacheKey).finally(() => {
    ocrInFlightMap.delete(cacheKey);
  });
  ocrInFlightMap.set(cacheKey, promise);
  return promise;
}

export async function ensurePageOcrTokens(
  page: VirtualPage,
  lang: 'ind+eng' | 'ind' | 'eng' = 'ind+eng'
): Promise<Array<{ text: string; box: NormalizedHighlightRect; sourceKind: 'ocr' }>> {
  return runOcrWordIndexingForPage(page, lang);
}

/**
 * Mengantrekan pemindaian Auto-OCR latar belakang secara berurutan (1 halaman per waktu)
 * agar halaman aktif selesai lebih dulu tanpa membebani UI saat pengguna menggulir dokumen scan.
 */
export function scheduleBackgroundPageOcr(
  page: VirtualPage,
  lang: 'ind+eng' | 'ind' | 'eng' = 'ind+eng',
  shouldStillRun?: () => boolean
): Promise<Array<{ text: string; box: NormalizedHighlightRect; sourceKind: 'ocr' }>> {
  if (isPageOcrCached(page, lang)) {
    return Promise.resolve(peekCachedPageOcrTokens(page, lang) ?? []);
  }

  return new Promise((resolve) => {
    autoOcrSerialChain = autoOcrSerialChain
      .then(async () => {
        if (shouldStillRun && !shouldStillRun()) {
          resolve([]);
          return;
        }
        if (isPageOcrCached(page, lang)) {
          resolve(peekCachedPageOcrTokens(page, lang) ?? []);
          return;
        }
        try {
          const tokens = await runOcrWordIndexingForPage(page, lang);
          resolve(tokens);
        } catch {
          resolve([]);
        }
      })
      .catch(() => {
        resolve([]);
      });
  });
}

/**
 * Menjalankan pencarian pintar lintas seluruh halaman (mendukung PDF digital, PDF gambar/scan via OCR offline,
 * anotasi teks, pencocokan frasa multi-kata, serta fuzzy OCR).
 */
export async function executeSmartDocumentSearch(params: {
  pages: VirtualPage[];
  query: string;
  options: SmartSearchOptions;
  signal?: AbortSignal;
  onProgress?: (status: SearchProgressStatus) => void;
}): Promise<{ matches: SearchMatch[]; ocrScannedPages: number }> {
  const { pages, query, options, signal, onProgress } = params;
  const cleanQ = query.trim();
  if (!cleanQ || pages.length === 0) {
    return { matches: [], ocrScannedPages: 0 };
  }

  const allMatches: SearchMatch[] = [];
  let ocrScannedPages = 0;

  for (let idx = 0; idx < pages.length; idx++) {
    if (signal?.aborted) break;
    const page = pages[idx];
    const pageNum = idx + 1;

    const { tokens: digitalAndAnnotTokens, digitalCharCount } =
      await extractDigitalTokensWithBoxes(page);

    const needsOcr =
      options.ocrMode === 'force-ocr' ||
      (options.ocrMode === 'auto' && digitalCharCount < 15);

    if (needsOcr) {
      const alreadyCached = isPageOcrCached(page, options.ocrLang);
      if (!alreadyCached) {
        onProgress?.({
          currentPage: pageNum,
          totalPages: pages.length,
          isRunningOcr: true,
          label: `Memindai teks gambar (OCR) Hal. ${pageNum}/${pages.length}...`,
        });
      }

      if (signal?.aborted) break;
      const ocrTokens = await runOcrWordIndexingForPage(page, options.ocrLang);
      ocrScannedPages++;

      // Gabungkan token OCR dengan anotasi teks baru yang ditambahkan pengguna
      const annotOnly = digitalAndAnnotTokens.filter((t) => t.sourceKind === 'annotation');
      const pageIndex = buildPageIndexFromRawTokens([...ocrTokens, ...annotOnly], true);
      const pageMatches = searchWithinPageIndex(pageIndex, page.id, pageNum, cleanQ, options);
      allMatches.push(...pageMatches);
    } else {
      const pageIndex = buildPageIndexFromRawTokens(digitalAndAnnotTokens, false);
      const pageMatches = searchWithinPageIndex(pageIndex, page.id, pageNum, cleanQ, options);
      allMatches.push(...pageMatches);
    }
  }

  return {
    matches: allMatches,
    ocrScannedPages,
  };
}
