import { degrees, PDFDocument, rgb, StandardFonts } from '@cantoo/pdf-lib';
import type { LoadedSourcePdf, RotationAngle, VirtualPage } from '@/types/pdf';
import type { OcrWordBox } from '@/types/electron';
import {
  getEffectiveRotation,
  getVisualPageDimensions,
  visualPointToPdfPt,
} from '@/lib/coordinates';
import {
  exportVirtualDocumentToPdfBytes,
  sanitizeWinAnsiText,
  type ExportOptions,
} from '@/lib/pdfExporter';
import { renderPageForOcr, type OcrEnhancePreset } from '@/lib/ocrImagePreprocess';
import { extractSpatialDigitalTokens } from '@/lib/pdfToWord';

export interface SearchablePdfOptions {
  lang: 'ind+eng' | 'ind' | 'eng';
  mode: 'auto' | 'force-all';
  enhancePreset?: OcrEnhancePreset;
  replaceWithEnhancedImage?: boolean;
  exportOptions?: ExportOptions;
  signal?: AbortSignal;
  onProgress?: (info: { currentPage: number; totalPages: number; percent: number; label: string }) => void;
}

export interface SearchablePdfResult {
  bytes: Uint8Array;
  ocrInjectedPages: number;
  skippedDigitalPages: number;
  totalWordsInjected: number;
}

function parseTsvFallback(tsv: string | null | undefined): OcrWordBox[] {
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
    });
  }
  return words;
}

async function runOcrWords(
  imageBytes: Uint8Array,
  lang: 'ind+eng' | 'ind' | 'eng',
  effectiveDpi: number
): Promise<OcrWordBox[]> {
  if (window.electronAPI) {
    const res = await window.electronAPI.recognizeOcr({
      imageBytes,
      lang,
      includeWordBoxes: true,
      dpi: effectiveDpi,
    });
    return res.words ?? [];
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
    return parseTsvFallback(res.data.tsv);
  } finally {
    await worker.terminate();
  }
}

/**
 * Menyuntikkan daftar kata hasil OCR sebagai lapisan teks tak terlihat (invisible selectable text)
 * tepat di atas koordinat visual halaman PDF sehingga teks gambar bisa diblok, disalin (Ctrl+C), dan dicari (Ctrl+F).
 */
export function injectInvisibleOcrWordsOnPdfPage(params: {
  pdfPage: ReturnType<PDFDocument['getPages']>[number];
  font: Awaited<ReturnType<PDFDocument['embedFont']>>;
  words: OcrWordBox[];
  imageWidthPx: number;
  imageHeightPx: number;
  effectiveRotation: RotationAngle;
}): number {
  const { pdfPage, font, words, imageWidthPx, imageHeightPx, effectiveRotation } = params;
  if (words.length === 0 || imageWidthPx <= 0 || imageHeightPx <= 0) return 0;

  const cropBox = pdfPage.getCropBox();
  const geom = {
    widthPt: cropBox.width || pdfPage.getWidth(),
    heightPt: cropBox.height || pdfPage.getHeight(),
    cropXPt: cropBox.x ?? 0,
    cropYPt: cropBox.y ?? 0,
  };

  const { visualWidthPt, visualHeightPt } = getVisualPageDimensions(
    geom.widthPt,
    geom.heightPt,
    effectiveRotation
  );

  // Sudut rotasi teks CCW pada ruang PDF agar searah bacaan visual halaman
  const textRotateDegCCW =
    effectiveRotation === 90
      ? 90
      : effectiveRotation === 180
        ? 180
        : effectiveRotation === 270
          ? -90
          : 0;

  let injected = 0;

  for (const w of words) {
    const clean = sanitizeWinAnsiText(w.text).trim();
    if (!clean) continue;

    const normX = Math.min(1, Math.max(0, w.left / imageWidthPx));
    const normY = Math.min(1, Math.max(0, w.top / imageHeightPx));
    const normW = Math.min(1 - normX, Math.max(0.002, w.width / imageWidthPx));
    const normH = Math.min(1 - normY, Math.max(0.004, w.height / imageHeightPx));

    // Sesuaikan ukuran font agar lebar kata di PDF mendekati lebar piksel kata pada gambar scan
    const boxWidthPt = normW * visualWidthPt;
    const boxHeightPt = normH * visualHeightPt;
    let fontSize = Math.max(4, Math.min(44, boxHeightPt * 0.84));
    const naturalW = font.widthOfTextAtSize(clean, fontSize);
    if (naturalW > 1 && boxWidthPt > 1) {
      const ratio = boxWidthPt / naturalW;
      fontSize = Math.max(3.5, Math.min(48, fontSize * Math.min(1.35, Math.max(0.55, ratio))));
    }

    // Baseline kata berada sekitar ~82% dari puncak kotak kata
    const baselinePt = visualPointToPdfPt(
      normX,
      Math.min(1, normY + normH * 0.82),
      geom,
      effectiveRotation
    );

    pdfPage.drawText(clean, {
      x: baselinePt.x,
      y: baselinePt.y,
      size: fontSize,
      font,
      color: rgb(0, 0, 0),
      // Opacity 0.002 sama sekali tidak tampak di mata namun 100% terindeks untuk seleksi teks & Ctrl+C / Ctrl+F
      opacity: 0.002,
      rotate: degrees(textRotateDegCCW),
    });

    injected++;
  }

  return injected;
}

/**
 * Mengubah dokumen PDF gambar / hasil scan menjadi Searchable PDF (teks bisa diblok & disalin).
 */
export async function buildSearchableOcrPdf(
  pages: VirtualPage[],
  sources: Map<string, LoadedSourcePdf>,
  options: SearchablePdfOptions
): Promise<SearchablePdfResult> {
  if (pages.length === 0) {
    throw new Error('Tidak ada halaman PDF untuk diproses.');
  }

  options.onProgress?.({
    currentPage: 0,
    totalPages: pages.length,
    percent: 4,
    label: 'Menyiapkan dokumen PDF dasar...',
  });

  // Ekspor tanpa password terlebih dahulu agar mudah disuntik lapisan teks OCR
  const baseBytes = await exportVirtualDocumentToPdfBytes(pages, sources, {
    ...options.exportOptions,
    security: undefined,
  });

  const pdfDoc = await PDFDocument.load(baseBytes);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const docPages = pdfDoc.getPages();

  let ocrInjectedPages = 0;
  let skippedDigitalPages = 0;
  let totalWordsInjected = 0;

  for (let i = 0; i < pages.length; i++) {
    if (options.signal?.aborted) {
      throw new Error('Pembuatan Searchable PDF dibatalkan oleh pengguna.');
    }

    const vp = pages[i];
    const pdfPage = docPages[i];
    if (!pdfPage) continue;

    if (options.mode === 'auto') {
      const digital = await extractSpatialDigitalTokens(vp, false);
      if (digital.totalCharCount >= 25) {
        skippedDigitalPages++;
        continue;
      }
    }

    options.onProgress?.({
      currentPage: i + 1,
      totalPages: pages.length,
      percent: Math.round(((i + 0.35) / pages.length) * 90) + 5,
      label: `Memindai OCR 300 DPI & menyuntikkan lapisan teks Hal. ${i + 1}/${pages.length}...`,
    });

    // Jika replaceWithEnhancedImage = false (default), jangan deskew agar koordinat kata 100% presisi terhadap gambar asli
    const useDeskew = Boolean(options.replaceWithEnhancedImage);
    const rendered = await renderPageForOcr({
      page: vp,
      includeUserEdits: false,
      targetDpi: 300,
      preset: options.enhancePreset ?? 'auto-enhance',
      enableDeskew: useDeskew,
    });

    if (options.signal?.aborted) {
      throw new Error('Pembuatan Searchable PDF dibatalkan oleh pengguna.');
    }

    const words = await runOcrWords(rendered.bytes, options.lang, rendered.effectiveDpi);
    const effRot = getEffectiveRotation(vp.baseRotation, vp.addedRotation);

    if (options.replaceWithEnhancedImage) {
      const cleanPng = await pdfDoc.embedPng(rendered.bytes);
      const crop = pdfPage.getCropBox();
      pdfPage.setRotation(degrees(0));
      const { visualWidthPt, visualHeightPt } = getVisualPageDimensions(
        crop.width || pdfPage.getWidth(),
        crop.height || pdfPage.getHeight(),
        effRot
      );
      pdfPage.setSize(visualWidthPt, visualHeightPt);
      pdfPage.setMediaBox(0, 0, visualWidthPt, visualHeightPt);
      pdfPage.setCropBox(0, 0, visualWidthPt, visualHeightPt);
      pdfPage.drawImage(cleanPng, {
        x: 0,
        y: 0,
        width: visualWidthPt,
        height: visualHeightPt,
      });

      totalWordsInjected += injectInvisibleOcrWordsOnPdfPage({
        pdfPage,
        font,
        words,
        imageWidthPx: rendered.widthPx,
        imageHeightPx: rendered.heightPx,
        effectiveRotation: 0,
      });
    } else {
      totalWordsInjected += injectInvisibleOcrWordsOnPdfPage({
        pdfPage,
        font,
        words,
        imageWidthPx: rendered.widthPx,
        imageHeightPx: rendered.heightPx,
        effectiveRotation: effRot,
      });
    }

    ocrInjectedPages++;
  }

  // Terapkan password keamanan jika dokumen aktif dikunci
  let useObjStreams = true;
  if (options.exportOptions?.security?.enabled) {
    const sec = options.exportOptions.security;
    const uPass = sec.userPassword.trim();
    const oPass = sec.ownerPassword.trim() || uPass;
    if (uPass || oPass) {
      pdfDoc.encrypt({
        userPassword: uPass || undefined,
        ownerPassword: oPass || undefined,
        algorithm: sec.algorithm || 'AES-256',
        permissions: {
          printing: sec.allowPrinting,
          copying: sec.allowCopying,
          modifying: sec.allowModifying,
          documentAssembly: sec.allowModifying,
          annotating: sec.allowAnnotatingAndForms,
          fillingForms: sec.allowAnnotatingAndForms,
          contentAccessibility: sec.allowCopying,
        },
      });
      useObjStreams = false;
    }
  }

  const finalBytes = await pdfDoc.save({ useObjectStreams: useObjStreams });

  options.onProgress?.({
    currentPage: pages.length,
    totalPages: pages.length,
    percent: 100,
    label: 'Searchable PDF selesai!',
  });

  return {
    bytes: finalBytes,
    ocrInjectedPages,
    skippedDigitalPages,
    totalWordsInjected,
  };
}
