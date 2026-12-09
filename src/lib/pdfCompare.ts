export interface PageDiffReport {
  pageNumber: number;
  status: 'identical' | 'modified' | 'only-left' | 'only-right';
  pixelDiffPercent: number;
  leftThumbUrl?: string;
  rightThumbUrl?: string;
  diffOverlayUrl?: string;
  addedLines: string[];
  removedLines: string[];
}

export interface PdfComparisonResult {
  totalPages: number;
  modifiedCount: number;
  identicalCount: number;
  pages: PageDiffReport[];
}

/**
 * Menghitung selisih baris teks sederhana antara dokumen kiri (asli) dan kanan (revisi).
 */
export function computeSimpleLineDiff(
  leftText: string,
  rightText: string
): { addedLines: string[]; removedLines: string[] } {
  const norm = (s: string) =>
    s
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

  const leftLines = norm(leftText);
  const rightLines = norm(rightText);

  const leftCounts = new Map<string, number>();
  for (const l of leftLines) leftCounts.set(l, (leftCounts.get(l) ?? 0) + 1);

  const rightCounts = new Map<string, number>();
  for (const r of rightLines) rightCounts.set(r, (rightCounts.get(r) ?? 0) + 1);

  const removedLines: string[] = [];
  for (const [line, cnt] of leftCounts.entries()) {
    const rCnt = rightCounts.get(line) ?? 0;
    if (cnt > rCnt) {
      removedLines.push(line);
    }
  }

  const addedLines: string[] = [];
  for (const [line, cnt] of rightCounts.entries()) {
    const lCnt = leftCounts.get(line) ?? 0;
    if (cnt > lCnt) {
      addedLines.push(line);
    }
  }

  return {
    addedLines: addedLines.slice(0, 12),
    removedLines: removedLines.slice(0, 12),
  };
}

/**
 * Membandingkan dua buffer RGBA piksel demi piksel untuk menghitung persentase perbedaan visual
 * sekaligus membuat layer highlight merah-koral transparan pada area yang berubah.
 */
export function compareRgbaBuffers(
  leftRgba: Uint8ClampedArray,
  rightRgba: Uint8ClampedArray,
  width: number,
  height: number
): { diffPercent: number; diffOverlayRgba: Uint8ClampedArray } {
  const totalPixels = Math.max(1, width * height);
  const out = new Uint8ClampedArray(totalPixels * 4);
  let changedPixels = 0;

  for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
    const dr = Math.abs((leftRgba[p] ?? 255) - (rightRgba[p] ?? 255));
    const dg = Math.abs((leftRgba[p + 1] ?? 255) - (rightRgba[p + 1] ?? 255));
    const db = Math.abs((leftRgba[p + 2] ?? 255) - (rightRgba[p + 2] ?? 255));

    // Toleransi anti-aliasing ringan (> 32 selisih warna)
    if (dr + dg + db > 42) {
      changedPixels++;
      out[p] = 239; // Coral Red highlight
      out[p + 1] = 68;
      out[p + 2] = 68;
      out[p + 3] = 115;
    }
  }

  return {
    diffPercent: Math.round((changedPixels / totalPixels) * 10000) / 100,
    diffOverlayRgba: out,
  };
}

async function extractPageLinesFromPdfJsPage(pdfPage: {
  getViewport: (opts: { scale: number }) => { width: number; height: number; convertToViewportPoint: (x: number, y: number) => [number, number] };
  getTextContent: () => Promise<{ items: Array<Record<string, unknown>> }>;
}): Promise<string> {
  const vp = pdfPage.getViewport({ scale: 1 });
  const tc = await pdfPage.getTextContent();
  const items: Array<{ str: string; x: number; y: number }> = [];

  for (const raw of tc.items) {
    const s = typeof raw.str === 'string' ? raw.str.trim() : '';
    if (!s) continue;
    const tr = (raw.transform as number[]) ?? [1, 0, 0, 1, 0, 0];
    const [vx, vy] = vp.convertToViewportPoint(tr[4] ?? 0, tr[5] ?? 0);
    items.push({ str: s, x: vx, y: vy });
  }

  items.sort((a, b) => (Math.abs(a.y - b.y) > 4 ? a.y - b.y : a.x - b.x));
  const lines: Array<{ y: number; parts: string[] }> = [];
  for (const it of items) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(it.y - last.y) <= 5) {
      last.parts.push(it.str);
    } else {
      lines.push({ y: it.y, parts: [it.str] });
    }
  }

  return lines.map((l) => l.parts.join(' ')).join('\n');
}

/**
 * Membandingkan 2 dokumen PDF (bytes) halaman demi halaman secara visual & tekstual.
 */
export async function compareTwoPdfDocuments(params: {
  leftBytes: Uint8Array;
  rightBytes: Uint8Array;
  onProgress?: (current: number, total: number) => void;
}): Promise<PdfComparisonResult> {
  const { ensurePdfWorker } = await import('@/lib/pdfLoader');
  ensurePdfWorker();
  const pdfjsLib = await import('pdfjs-dist');
  const [leftDoc, rightDoc] = await Promise.all([
    pdfjsLib.getDocument({ data: params.leftBytes.slice() }).promise,
    pdfjsLib.getDocument({ data: params.rightBytes.slice() }).promise,
  ]);

  const maxPages = Math.max(leftDoc.numPages, rightDoc.numPages);
  const reports: PageDiffReport[] = [];
  let modifiedCount = 0;
  let identicalCount = 0;

  try {
    for (let i = 0; i < maxPages; i++) {
      const pageNum = i + 1;
      params.onProgress?.(pageNum, maxPages);

      const hasLeft = pageNum <= leftDoc.numPages;
      const hasRight = pageNum <= rightDoc.numPages;

      if (hasLeft && !hasRight) {
        const lPage = await leftDoc.getPage(pageNum);
        const vp = lPage.getViewport({ scale: 1.25 });
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.floor(vp.width));
        c.height = Math.max(1, Math.floor(vp.height));
        const ctx = c.getContext('2d', { alpha: false })!;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        await lPage.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
        const lText = await extractPageLinesFromPdfJsPage(lPage as unknown as Parameters<typeof extractPageLinesFromPdfJsPage>[0]);

        modifiedCount++;
        reports.push({
          pageNumber: pageNum,
          status: 'only-left',
          pixelDiffPercent: 100,
          leftThumbUrl: c.toDataURL('image/png'),
          addedLines: [],
          removedLines: lText.split('\n').filter(Boolean).slice(0, 10),
        });
        continue;
      }

      if (!hasLeft && hasRight) {
        const rPage = await rightDoc.getPage(pageNum);
        const vp = rPage.getViewport({ scale: 1.25 });
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.floor(vp.width));
        c.height = Math.max(1, Math.floor(vp.height));
        const ctx = c.getContext('2d', { alpha: false })!;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        await rPage.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
        const rText = await extractPageLinesFromPdfJsPage(rPage as unknown as Parameters<typeof extractPageLinesFromPdfJsPage>[0]);

        modifiedCount++;
        reports.push({
          pageNumber: pageNum,
          status: 'only-right',
          pixelDiffPercent: 100,
          rightThumbUrl: c.toDataURL('image/png'),
          addedLines: rText.split('\n').filter(Boolean).slice(0, 10),
          removedLines: [],
        });
        continue;
      }

      const [lPage, rPage] = await Promise.all([
        leftDoc.getPage(pageNum),
        rightDoc.getPage(pageNum),
      ]);

      const lVp = lPage.getViewport({ scale: 1.25 });
      const targetW = Math.max(1, Math.floor(lVp.width));
      const targetH = Math.max(1, Math.floor(lVp.height));

      const rBaseVp = rPage.getViewport({ scale: 1 });
      const rScale = targetW / Math.max(1, rBaseVp.width);
      const rVp = rPage.getViewport({ scale: rScale });

      const cLeft = document.createElement('canvas');
      cLeft.width = targetW;
      cLeft.height = targetH;
      const ctxL = cLeft.getContext('2d', { alpha: false, willReadFrequently: true })!;
      ctxL.fillStyle = '#ffffff';
      ctxL.fillRect(0, 0, targetW, targetH);

      const cRight = document.createElement('canvas');
      cRight.width = targetW;
      cRight.height = targetH;
      const ctxR = cRight.getContext('2d', { alpha: false, willReadFrequently: true })!;
      ctxR.fillStyle = '#ffffff';
      ctxR.fillRect(0, 0, targetW, targetH);

      await Promise.all([
        lPage.render({ canvas: cLeft, canvasContext: ctxL, viewport: lVp }).promise,
        rPage.render({ canvas: cRight, canvasContext: ctxR, viewport: rVp }).promise,
      ]);

      const [lText, rText] = await Promise.all([
        extractPageLinesFromPdfJsPage(lPage as unknown as Parameters<typeof extractPageLinesFromPdfJsPage>[0]),
        extractPageLinesFromPdfJsPage(rPage as unknown as Parameters<typeof extractPageLinesFromPdfJsPage>[0]),
      ]);

      const { addedLines, removedLines } = computeSimpleLineDiff(lText, rText);
      const lImg = ctxL.getImageData(0, 0, targetW, targetH);
      const rImg = ctxR.getImageData(0, 0, targetW, targetH);
      const { diffPercent, diffOverlayRgba } = compareRgbaBuffers(
        lImg.data,
        rImg.data,
        targetW,
        targetH
      );

      let diffOverlayUrl: string | undefined;
      const isModified =
        diffPercent > 0.08 || addedLines.length > 0 || removedLines.length > 0;

      if (isModified) {
        modifiedCount++;
        const cDiff = document.createElement('canvas');
        cDiff.width = targetW;
        cDiff.height = targetH;
        const ctxD = cDiff.getContext('2d')!;
        const overlayData = new ImageData(new Uint8ClampedArray(diffOverlayRgba), targetW, targetH);
        ctxD.putImageData(overlayData, 0, 0);
        diffOverlayUrl = cDiff.toDataURL('image/png');
      } else {
        identicalCount++;
      }

      reports.push({
        pageNumber: pageNum,
        status: isModified ? 'modified' : 'identical',
        pixelDiffPercent: diffPercent,
        leftThumbUrl: cLeft.toDataURL('image/png'),
        rightThumbUrl: cRight.toDataURL('image/png'),
        diffOverlayUrl,
        addedLines,
        removedLines,
      });
    }
  } finally {
    void leftDoc.cleanup();
    void rightDoc.cleanup();
  }

  return {
    totalPages: maxPages,
    modifiedCount,
    identicalCount,
    pages: reports,
  };
}
