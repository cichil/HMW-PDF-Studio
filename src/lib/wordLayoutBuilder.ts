import type { OcrWordBox } from '@/types/electron';

export type WordParagraphAlignment = 'left' | 'center' | 'right' | 'justified';

export interface SpatialWordToken {
  text: string;
  /** Koordinat ternormalisasi [0..1] terhadap lebar & tinggi halaman */
  x: number;
  y: number;
  width: number;
  height: number;
  fontSizePt: number;
  bold?: boolean;
  italic?: boolean;
  confidence?: number;
  blockNum?: number;
  parNum?: number;
  lineNum?: number;
}

export interface WordRichParagraphElement {
  type: 'paragraph';
  kind: 'heading1' | 'heading2' | 'paragraph' | 'list-item';
  text: string;
  alignment: WordParagraphAlignment;
  fontSizePt: number;
  bold?: boolean;
  italic?: boolean;
  indentLeftTwips?: number;
  spaceAfterTwips?: number;
}

export interface WordTableCellItem {
  text: string;
  alignment: 'left' | 'center' | 'right';
  bold?: boolean;
}

export interface WordTableElement {
  type: 'table';
  borderStyle: 'grid' | 'none';
  columnWidthsPct: number[];
  hasHeaderRow: boolean;
  rows: WordTableCellItem[][];
}

export type WordLayoutElement = WordRichParagraphElement | WordTableElement;

/**
 * Membersihkan kesalahan karakter umum hasil OCR bahasa Indonesia & Inggris
 * tanpa merusak nomor dokumen, kode, atau mata uang.
 */
export function cleanOcrLineText(raw: string): string {
  let s = raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/\uFFFD/g, '')
    // Karakter pipa "|" di tengah kata huruf kecil hampir pasti huruf "l" (mis. "pe|ayanan" -> "pelayanan")
    .replace(/(?<=\p{Ll})\|(?=\p{Ll})/gu, 'l')
    // Karakter pipa "|" di awal kata diikuti >=2 huruf kecil hampir pasti huruf kapital "I" (mis. "|ndonesia" -> "Indonesia")
    .replace(/(^|\s)\|(?=[a-z]{2,})/g, '$1I')
    // Karakter pipa "|" di antara huruf kapital (mis. "D|REKTUR" -> "DIREKTUR")
    .replace(/(?<=[A-Z])\|(?=[A-Z])/g, 'I')
    // Rapikan spasi berlebih sebelum tanda baca koma, titik, titik-koma
    .replace(/\s+([,.;!?])/g, '$1')
    // Rapikan spasi berlebih
    .replace(/[ \t]+/g, ' ')
    .trim();

  // Buang karakter sampah dekoratif di ujung baris hasil bingkai scanner (mis. "| Harga" atau "Total |")
  s = s.replace(/^\|\s+(?=\p{L}|\p{N})/u, '').replace(/(?<=\p{L}|\p{N})\s+\|$/u, '');

  return s.trim();
}

/**
 * Mengecek apakah sebuah baris semata-mata artefak garis horizontal / noise bingkai scan.
 */
export function isDecorativeNoiseLine(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  // Baris tanpa satu pun huruf atau angka (mis. "_____", "-----", "| | |", "~~~~", "...")
  if (!/[\p{L}\p{N}]/u.test(t)) {
    return true;
  }
  // Baris artefak berulang seperti "l l l l l" atau "i i i i" dari garis putus-putus
  const compact = t.replace(/\s+/g, '');
  if (compact.length >= 5 && /^([|lI1_~=-])\1{4,}$/.test(compact)) {
    return true;
  }
  return false;
}

/**
 * Menggabungkan dua baris teks yang bersambung paragraf, dengan aturan cerdas Bahasa Indonesia:
 * mempertahankan tanda hubung kata ulang (mis. "undang-\nundang" -> "undang-undang",
 * "masing-\nmasing" -> "masing-masing") namun menyambung pemenggalan suku kata ("per-\naturan" -> "peraturan").
 */
export function joinWrappedLinesSmart(prevText: string, nextText: string): string {
  const a = prevText.trimEnd();
  const b = nextText.trimStart();
  if (!a) return b;
  if (!b) return a;

  if (a.endsWith('-') && /^\p{Ll}/u.test(b)) {
    const beforeHyphenMatch = a.slice(0, -1).match(/([\p{L}]+)$/u);
    const afterHyphenMatch = b.match(/^([\p{L}]+)/u);
    const stemA = (beforeHyphenMatch?.[1] ?? '').toLowerCase();
    const stemB = (afterHyphenMatch?.[1] ?? '').toLowerCase();

    if (stemA.length >= 3 && stemB.length >= 3) {
      // Deteksi kata ulang bahasa Indonesia (undang-undang, sebaik-baiknya, pihak-pihak, berturut-turut)
      const isIndonesianReduplication =
        stemA === stemB ||
        stemB.startsWith(stemA) ||
        stemA.endsWith(stemB) ||
        (stemA.startsWith('se') && stemB.startsWith(stemA.slice(2))) ||
        (stemA.startsWith('ber') && stemB.startsWith(stemA.slice(3)));

      if (isIndonesianReduplication) {
        return `${a}${b}`;
      }
    }
    // Pemenggalan suku kata di ujung baris -> gabung tanpa tanda hubung
    return `${a.slice(0, -1)}${b}`;
  }

  return `${a} ${b}`;
}

/**
 * Konversi daftar kata hasil TSV Tesseract (koordinat piksel) menjadi SpatialWordToken ternormalisasi.
 */
export function ocrWordsToSpatialTokens(
  words: OcrWordBox[],
  imageWidthPx: number,
  imageHeightPx: number,
  pageWidthPt = 595.28,
  pageHeightPt = 841.89
): SpatialWordToken[] {
  const safeW = Math.max(1, imageWidthPx);
  const safeH = Math.max(1, imageHeightPx);

  return words
    .filter((w) => w.text.trim().length > 0 && w.width > 0 && w.height > 0)
    .map((w) => {
      const normH = w.height / safeH;
      // Tinggi bbox kata mencakup ascender/descender; skala ~0.82 dari tinggi pt bbox mendekati ukuran font pt asli
      const rawPt = normH * pageHeightPt * 0.82;
      const fontSizePt = Math.max(8, Math.min(32, Math.round(rawPt * 2) / 2));

      return {
        text: w.text.trim(),
        x: Math.min(1, Math.max(0, w.left / safeW)),
        y: Math.min(1, Math.max(0, w.top / safeH)),
        width: Math.min(1, Math.max(0.002, w.width / safeW)),
        height: Math.min(1, Math.max(0.004, normH)),
        fontSizePt,
        confidence: w.confidence,
        blockNum: w.blockNum,
        parNum: w.parNum,
        lineNum: w.lineNum,
      };
    });
}

interface LineSegment {
  text: string;
  left: number;
  right: number;
}

interface VisualLineGroup {
  top: number;
  bottom: number;
  left: number;
  right: number;
  height: number;
  fontSizePt: number;
  bold: boolean;
  italic: boolean;
  tokens: SpatialWordToken[];
  segments: LineSegment[];
  fullText: string;
}

function groupTokensIntoVisualLines(tokens: SpatialWordToken[]): VisualLineGroup[] {
  if (tokens.length === 0) return [];

  // Urutkan berdasarkan pusat Y, lalu X
  const sorted = [...tokens].sort((a, b) => {
    const ay = a.y + a.height * 0.5;
    const by = b.y + b.height * 0.5;
    const tol = Math.min(a.height, b.height) * 0.5;
    if (Math.abs(ay - by) > tol) return ay - by;
    return a.x - b.x;
  });

  const rawLines: SpatialWordToken[][] = [];

  for (const tok of sorted) {
    const tokCy = tok.y + tok.height * 0.5;
    let bestLine: SpatialWordToken[] | null = null;
    let bestDy = Infinity;

    // Cek beberapa baris terakhir untuk mengakomodasi kolom kanan yang sedikit bergeser Y
    const lookback = Math.max(0, rawLines.length - 4);
    for (let i = rawLines.length - 1; i >= lookback; i--) {
      const candidate = rawLines[i];
      let sumCy = 0;
      let avgH = 0;
      for (const c of candidate) {
        sumCy += c.y + c.height * 0.5;
        avgH += c.height;
      }
      const lineCy = sumCy / candidate.length;
      const lineH = avgH / candidate.length;
      const maxTol = Math.max(0.006, Math.min(lineH, tok.height) * 0.58);
      const dy = Math.abs(tokCy - lineCy);

      if (dy <= maxTol && dy < bestDy) {
        bestDy = dy;
        bestLine = candidate;
      }
    }

    if (bestLine) {
      bestLine.push(tok);
    } else {
      rawLines.push([tok]);
    }
  }

  // Bangun representasi baris & segmen kolom horizontal
  const visualLines: VisualLineGroup[] = [];

  for (const lineTokens of rawLines) {
    lineTokens.sort((a, b) => a.x - b.x);

    // Estimasi ukuran font baris menggunakan median (agar 1 huruf tinggi tidak merusak ukuran seluruh baris)
    const sizes = lineTokens.map((t) => t.fontSizePt).sort((a, b) => a - b);
    const medianFontPt = sizes[Math.floor(sizes.length / 2)] || 11;
    const heights = lineTokens.map((t) => t.height).sort((a, b) => a - b);
    const medianH = heights[Math.floor(heights.length / 2)] || 0.015;

    // Ambang celah antar kolom: > 1.55x tinggi baris atau minimal 2.7% lebar halaman
    const colGapThreshold = Math.max(medianH * 1.55, 0.027);

    const segments: LineSegment[] = [];
    let segTokens: SpatialWordToken[] = [lineTokens[0]];

    for (let i = 1; i < lineTokens.length; i++) {
      const prev = lineTokens[i - 1];
      const curr = lineTokens[i];
      const prevRight = prev.x + prev.width;
      const gap = curr.x - prevRight;

      // Pisahkan segmen jika terdapat celah kolom lebar, ATAU pola formulir "Label : Nilai" di paruh kiri halaman
      const isColonFormSplit =
        segments.length === 0 &&
        prevRight < 0.45 &&
        (curr.text === ':' || curr.text.startsWith(':')) &&
        gap > medianH * 0.35;

      if (gap >= colGapThreshold || isColonFormSplit) {
        const segText = cleanOcrLineText(segTokens.map((t) => t.text).join(' '));
        if (segText) {
          segments.push({
            text: segText,
            left: segTokens[0].x,
            right: segTokens[segTokens.length - 1].x + segTokens[segTokens.length - 1].width,
          });
        }
        segTokens = [curr];
      } else {
        segTokens.push(curr);
      }
    }

    if (segTokens.length > 0) {
      const segText = cleanOcrLineText(segTokens.map((t) => t.text).join(' '));
      if (segText) {
        segments.push({
          text: segText,
          left: segTokens[0].x,
          right: segTokens[segTokens.length - 1].x + segTokens[segTokens.length - 1].width,
        });
      }
    }

    // Deteksi tambahan untuk formulir "Nama: Budi" atau "Nama : Budi" yang menempel rapat dalam 1 segmen
    if (segments.length === 1) {
      const colonMatch = segments[0].text.match(/^([\p{L}\p{N} ./()-]{2,28}?)\s*:\s+(.+)$/u);
      if (colonMatch && segments[0].left < 0.28) {
        const keyPart = colonMatch[1].trim();
        const valPart = `: ${colonMatch[2].trim()}`;
        const keyRatio = Math.min(0.45, Math.max(0.15, keyPart.length / segments[0].text.length));
        const span = segments[0].right - segments[0].left;
        const splitX = segments[0].left + span * keyRatio;
        segments.splice(
          0,
          1,
          { text: keyPart, left: segments[0].left, right: splitX },
          { text: valPart, left: splitX + 0.008, right: segments[0].right }
        );
      }
    }

    const fullText = cleanOcrLineText(segments.map((s) => s.text).join('   '));
    if (!fullText || isDecorativeNoiseLine(fullText)) continue;

    let top = 1;
    let bottom = 0;
    let left = 1;
    let right = 0;
    let boldCount = 0;
    let italicCount = 0;

    for (const t of lineTokens) {
      if (t.y < top) top = t.y;
      if (t.y + t.height > bottom) bottom = t.y + t.height;
      if (t.x < left) left = t.x;
      if (t.x + t.width > right) right = t.x + t.width;
      if (t.bold) boldCount++;
      if (t.italic) italicCount++;
    }

    visualLines.push({
      top,
      bottom,
      left,
      right,
      height: Math.max(0.006, bottom - top),
      fontSizePt: medianFontPt,
      bold: boldCount > lineTokens.length * 0.5,
      italic: italicCount > lineTokens.length * 0.5,
      tokens: lineTokens,
      segments,
      fullText,
    });
  }

  visualLines.sort((a, b) => a.top - b.top);
  return visualLines;
}

function isNumericOrCurrencyCell(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  return /^(Rp\.?\s*|IDR\s*|\$\s*)?[-+]?\d[\d.,/%()-]*$/i.test(t);
}

/**
 * Mencoba merekonstruksi sekumpulan baris berurutan multi-segmen menjadi WordTableElement.
 * Mengembalikan null jika ternyata bukan struktur tabel/kolom yang konsisten.
 */
function tryBuildTableFromLineRun(lines: VisualLineGroup[]): WordTableElement | null {
  if (lines.length < 2) return null;
  const multiSegCount = lines.filter((l) => l.segments.length >= 2).length;
  if (multiSegCount < 2) return null;

  // Klasterisasi posisi X awal segmen menjadi jangkar kolom (anchors)
  const allSegStarts: number[] = [];
  for (const ln of lines) {
    if (ln.segments.length >= 2) {
      for (const seg of ln.segments) {
        allSegStarts.push(seg.left);
      }
    }
  }
  allSegStarts.sort((a, b) => a - b);

  const colClusters: Array<{ sum: number; count: number; mean: number }> = [];
  const clusterTol = 0.055; // Toleransi 5.5% lebar halaman antar baris dalam kolom yang sama

  for (const x of allSegStarts) {
    let best: { sum: number; count: number; mean: number } | null = null;
    let bestDist = Infinity;
    for (const c of colClusters) {
      const d = Math.abs(x - c.mean);
      if (d <= clusterTol && d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    if (best) {
      best.sum += x;
      best.count += 1;
      best.mean = best.sum / best.count;
    } else {
      colClusters.push({ sum: x, count: 1, mean: x });
    }
  }

  // Ambil kolom yang muncul konsisten (minimal di >= 2 baris atau jika total baris == 2 cukup >= 1 pada tiap kolom utama)
  let anchors = colClusters
    .filter((c) => c.count >= (lines.length >= 3 ? 2 : 1))
    .map((c) => c.mean)
    .sort((a, b) => a - b);

  if (anchors.length < 2) return null;
  if (anchors.length > 7) {
    anchors = anchors.slice(0, 7);
  }

  const numCols = anchors.length;

  // Petakan setiap segmen baris ke indeks kolom terdekat
  const rows: WordTableCellItem[][] = [];
  let populatedMultiColRows = 0;
  let colonFormRowCount = 0;
  let numericCellCount = 0;

  for (const ln of lines) {
    const rowCells: string[] = new Array<string>(numCols).fill('');
    for (const seg of ln.segments) {
      let bestCol = 0;
      let bestDist = Infinity;
      for (let c = 0; c < numCols; c++) {
        // Beri sedikit preferensi jika seg.left >= anchors[c] - 0.03
        const d = Math.abs(seg.left - anchors[c]);
        if (d < bestDist) {
          bestDist = d;
          bestCol = c;
        }
      }
      rowCells[bestCol] = rowCells[bestCol]
        ? `${rowCells[bestCol]} ${seg.text}`
        : seg.text;
    }

    const nonEmptyCols = rowCells.filter((c) => c.trim().length > 0).length;
    if (nonEmptyCols >= 2) populatedMultiColRows++;
    if (numCols === 2 && rowCells[1]?.trim().startsWith(':')) {
      colonFormRowCount++;
    }

    const firstRow = rows.length === 0;
    const formattedRow: WordTableCellItem[] = rowCells.map((cellText, colIdx) => {
      const clean = cellText.trim();
      const isNum = isNumericOrCurrencyCell(clean);
      if (isNum) numericCellCount++;
      return {
        text: clean,
        alignment: isNum && colIdx > 0 ? 'right' : 'left',
        bold: ln.bold || (firstRow && numCols >= 3 && !isNum),
      };
    });

    rows.push(formattedRow);
  }

  if (populatedMultiColRows < 2) return null;

  // Hitung estimasi persentase lebar tiap kolom berdasarkan batas X jangkar
  const minX = Math.min(...lines.map((l) => l.left));
  const maxX = Math.max(minX + 0.2, ...lines.map((l) => l.right));
  const totalSpan = Math.max(0.25, maxX - minX);
  const rawWidths: number[] = [];

  for (let c = 0; c < numCols; c++) {
    const startX = c === 0 ? minX : (anchors[c] + anchors[c - 1]) * 0.5;
    const endX = c === numCols - 1 ? maxX : (anchors[c] + anchors[c + 1]) * 0.5;
    rawWidths.push(Math.max(0.08, (endX - startX) / totalSpan));
  }
  const sumW = rawWidths.reduce((a, b) => a + b, 0);
  const columnWidthsPct = rawWidths.map((w) => Math.max(8, Math.round((w / sumW) * 100)));

  // Tentukan apakah tabel bergaris (grid data/faktur) atau tanpa garis (formulir Label : Nilai / blok tanda tangan 2 kolom)
  const isKeyValueForm =
    numCols === 2 && colonFormRowCount >= Math.ceil(rows.length * 0.5);
  const isWideTwoColumnLayout =
    numCols === 2 &&
    numericCellCount === 0 &&
    anchors[1] - anchors[0] >= 0.36;

  const borderStyle: 'grid' | 'none' =
    isKeyValueForm || isWideTwoColumnLayout ? 'none' : 'grid';

  const hasHeaderRow =
    borderStyle === 'grid' &&
    rows.length >= 2 &&
    !rows[0].some((cell) => isNumericOrCurrencyCell(cell.text));

  if (hasHeaderRow) {
    rows[0] = rows[0].map((cell) => ({ ...cell, bold: true }));
  }

  return {
    type: 'table',
    borderStyle,
    columnWidthsPct,
    hasHeaderRow,
    rows,
  };
}

function detectLineAlignment(
  line: VisualLineGroup,
  contentLeft: number,
  contentRight: number
): WordParagraphAlignment {
  const contentSpan = Math.max(0.25, contentRight - contentLeft);
  const lineWidth = line.right - line.left;
  const pageCenter = 0.5;
  const contentCenter = (contentLeft + contentRight) * 0.5;
  const lineCenter = (line.left + line.right) * 0.5;

  // Baris penuh dari margin kiri ke margin kanan
  if (
    line.left <= contentLeft + 0.045 &&
    line.right >= contentRight - 0.055 &&
    lineWidth >= contentSpan * 0.82
  ) {
    return 'left';
  }

  // Tengah (Kop Surat, Judul, Subjudul Tengah): tidak terlalu lebar & simetris terhadap pusat
  const symToPage = Math.abs(lineCenter - pageCenter) <= 0.055;
  const symToContent = Math.abs(lineCenter - contentCenter) <= 0.05;
  if (
    lineWidth <= contentSpan * 0.82 &&
    line.left >= contentLeft + 0.055 &&
    contentRight - line.right >= 0.055 &&
    (symToPage || symToContent)
  ) {
    return 'center';
  }

  // Kanan (Tanggal surat di kanan atas, tanda tangan tunggal di kanan bawah)
  if (line.left >= 0.48 && contentRight - line.right <= 0.14) {
    return 'right';
  }

  return 'left';
}

/**
 * Merekonstruksi elemen tata letak dokumen Word (Judul, Paragraf terformat, Daftar, dan Tabel)
 * dari kumpulan token spasial 2D satu halaman (baik dari OCR maupun ekstraksi PDF digital).
 */
export function reconstructWordLayoutFromTokens(
  tokens: SpatialWordToken[],
  options: { preserveLayout?: boolean } = {}
): WordLayoutElement[] {
  const preserveLayout = options.preserveLayout !== false;
  const lines = groupTokensIntoVisualLines(tokens);
  if (lines.length === 0) return [];

  // Mode teks sederhana jika pengguna mematikan rekonstruksi tata letak
  if (!preserveLayout) {
    return lines.map((ln) => ({
      type: 'paragraph',
      kind: 'paragraph',
      text: ln.fullText,
      alignment: 'left',
      fontSizePt: 11,
      bold: ln.bold,
      italic: ln.italic,
    }));
  }

  // Hitung margin konten halaman & ukuran font tubuh (median)
  const lefts = lines.map((l) => l.left).sort((a, b) => a - b);
  const rights = lines.map((l) => l.right).sort((a, b) => a - b);
  const contentLeft = lefts[Math.floor(lefts.length * 0.12)] ?? 0.1;
  const contentRight = rights[Math.floor(rights.length * 0.88)] ?? 0.9;

  const fontSizes = lines.map((l) => l.fontSizePt).sort((a, b) => a - b);
  const bodyFontPt = Math.max(
    9.5,
    Math.min(13, fontSizes[Math.floor(fontSizes.length * 0.5)] || 11)
  );
  const heights = lines.map((l) => l.height).sort((a, b) => a - b);
  const medianLineH = heights[Math.floor(heights.length * 0.5)] || 0.016;

  // Langkah 1: Deteksi rentang baris yang membentuk Tabel / Formulir Multi-Kolom
  const elements: WordLayoutElement[] = [];
  const consumed = new Uint8Array(lines.length);

  let idx = 0;
  while (idx < lines.length) {
    if (lines[idx].segments.length >= 2) {
      let endIdx = idx;
      while (endIdx + 1 < lines.length) {
        const curr = lines[endIdx];
        const next = lines[endIdx + 1];
        const vGap = next.top - curr.bottom;

        // Hentikan tabel jika ada jarak vertikal sangat lebar (> 2.8x tinggi baris)
        if (vGap > Math.max(curr.height, next.height, medianLineH) * 2.8) {
          break;
        }

        if (next.segments.length >= 2) {
          endIdx++;
        } else if (
          // Izinkan 1 baris lanjutan sel pendek di antara dua baris multi-kolom
          endIdx + 2 < lines.length &&
          lines[endIdx + 2].segments.length >= 2 &&
          next.right - next.left < (contentRight - contentLeft) * 0.55
        ) {
          endIdx++;
        } else {
          break;
        }
      }

      if (endIdx - idx + 1 >= 2) {
        const candidateLines = lines.slice(idx, endIdx + 1);
        const tableEl = tryBuildTableFromLineRun(candidateLines);
        if (tableEl) {
          // Cetak terlebih dahulu baris non-tabel sebelum idx yang belum diproses
          flushParagraphRange(
            lines,
            consumed,
            0,
            idx - 1,
            contentLeft,
            contentRight,
            bodyFontPt,
            medianLineH,
            elements
          );
          for (let k = idx; k <= endIdx; k++) consumed[k] = 1;
          elements.push(tableEl);
          idx = endIdx + 1;
          continue;
        }
      }
    }
    idx++;
  }

  // Langkah 2: Proses sisa baris teks reguler menjadi Heading, List, atau Paragraf rapi
  flushParagraphRange(
    lines,
    consumed,
    0,
    lines.length - 1,
    contentLeft,
    contentRight,
    bodyFontPt,
    medianLineH,
    elements
  );

  return elements;
}

function flushParagraphRange(
  lines: VisualLineGroup[],
  consumed: Uint8Array,
  startIdx: number,
  endIdx: number,
  contentLeft: number,
  contentRight: number,
  bodyFontPt: number,
  medianLineH: number,
  out: WordLayoutElement[]
): void {
  if (startIdx > endIdx) return;

  let activePara: {
    kind: WordRichParagraphElement['kind'];
    text: string;
    alignment: WordParagraphAlignment;
    fontSizePt: number;
    bold: boolean;
    italic: boolean;
    indentLeftTwips: number;
    lineCount: number;
    fullRightWrapCount: number;
    lastLine: VisualLineGroup;
  } | null = null;

  const commitActive = () => {
    if (!activePara) return;
    // Jika paragraf multi-baris rata kiri selalu penuh hingga margin kanan, gunakan rata kiri-kanan (justified)
    const finalAlign: WordParagraphAlignment =
      activePara.alignment === 'left' &&
      activePara.lineCount >= 3 &&
      activePara.fullRightWrapCount >= activePara.lineCount - 1
        ? 'justified'
        : activePara.alignment;

    // Normalisasi ukuran font agar rapi di Microsoft Word (kelipatan 0.5 pt yang wajar)
    const normFontPt =
      activePara.kind === 'heading1'
        ? Math.max(15, Math.min(24, Math.round(activePara.fontSizePt)))
        : activePara.kind === 'heading2'
          ? Math.max(12.5, Math.min(16, Math.round(activePara.fontSizePt * 2) / 2))
          : Math.abs(activePara.fontSizePt - bodyFontPt) <= 1.5
            ? 11
            : Math.max(9, Math.min(14, Math.round(activePara.fontSizePt * 2) / 2));

    out.push({
      type: 'paragraph',
      kind: activePara.kind,
      text: activePara.text.trim(),
      alignment: finalAlign,
      fontSizePt: normFontPt,
      bold: activePara.bold || activePara.kind === 'heading1' || activePara.kind === 'heading2',
      italic: activePara.italic,
      indentLeftTwips: activePara.indentLeftTwips > 0 ? activePara.indentLeftTwips : undefined,
      spaceAfterTwips:
        activePara.kind === 'heading1'
          ? 160
          : activePara.kind === 'heading2'
            ? 120
            : activePara.alignment === 'center' || activePara.alignment === 'right'
              ? 60
              : 130,
    });
    activePara = null;
  };

  const bulletRegex = /^([•●▪\-–*]|\(?[0-9]{1,2}[.)]|\(?[a-zA-Z][.)]|Pasal\s+\d+|BAB\s+[IVXLC\d]+)\s+/;

  for (let i = startIdx; i <= endIdx; i++) {
    if (consumed[i]) {
      commitActive();
      continue;
    }
    consumed[i] = 1;

    const ln = lines[i];
    const align = detectLineAlignment(ln, contentLeft, contentRight);
    const isHeading1 = ln.fontSizePt >= bodyFontPt * 1.42 && ln.fullText.length <= 120;
    const isHeading2 =
      !isHeading1 &&
      ((ln.fontSizePt >= bodyFontPt * 1.2 && ln.fullText.length <= 120) ||
        (ln.fullText.length >= 4 &&
          ln.fullText.length <= 78 &&
          ln.fullText === ln.fullText.toUpperCase() &&
          /[\p{Lu}]{3,}/u.test(ln.fullText) &&
          align === 'center'));
    const isList = bulletRegex.test(ln.fullText);

    const indentOffset = Math.max(0, ln.left - contentLeft);
    const indentLeftTwips =
      align === 'left' && indentOffset >= 0.038 && indentOffset <= 0.32
        ? Math.round(indentOffset * 8600)
        : 0;

    const kind: WordRichParagraphElement['kind'] = isHeading1
      ? 'heading1'
      : isHeading2
        ? 'heading2'
        : isList
          ? 'list-item'
          : 'paragraph';

    if (!activePara) {
      activePara = {
        kind,
        text: ln.fullText,
        alignment: align,
        fontSizePt: ln.fontSizePt,
        bold: ln.bold,
        italic: ln.italic,
        indentLeftTwips,
        lineCount: 1,
        fullRightWrapCount: ln.right >= contentRight - 0.08 ? 1 : 0,
        lastLine: ln,
      };
      continue;
    }

    const prev = activePara.lastLine;
    const vGap = ln.top - prev.bottom;
    const maxH = Math.max(prev.height, ln.height, medianLineH);
    const prevReachedRightMargin = prev.right >= contentRight - 0.12;
    const prevEndsWithColon = /:\s*$/.test(activePara.text);
    const currHasNewIndent = ln.left - prev.left > 0.038;

    const canMergeIntoFlowingParagraph =
      activePara.kind === 'paragraph' &&
      kind === 'paragraph' &&
      activePara.alignment === 'left' &&
      align === 'left' &&
      vGap <= maxH * 1.15 &&
      Math.abs(ln.fontSizePt - activePara.fontSizePt) <= 2.2 &&
      prevReachedRightMargin &&
      !prevEndsWithColon &&
      !currHasNewIndent &&
      ln.segments.length === 1;

    if (canMergeIntoFlowingParagraph) {
      activePara.text = joinWrappedLinesSmart(activePara.text, ln.fullText);
      activePara.lineCount += 1;
      if (ln.right >= contentRight - 0.08) {
        activePara.fullRightWrapCount += 1;
      }
      activePara.lastLine = ln;
    } else {
      commitActive();
      activePara = {
        kind,
        text: ln.fullText,
        alignment: align,
        fontSizePt: ln.fontSizePt,
        bold: ln.bold,
        italic: ln.italic,
        indentLeftTwips,
        lineCount: 1,
        fullRightWrapCount: ln.right >= contentRight - 0.08 ? 1 : 0,
        lastLine: ln,
      };
    }
  }

  commitActive();
}
