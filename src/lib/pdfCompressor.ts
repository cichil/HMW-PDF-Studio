import { PDFDocument } from '@cantoo/pdf-lib';
import type { LoadedSourcePdf, VirtualPage } from '@/types/pdf';
import { getEffectiveRotation, getVisualPageDimensions } from '@/lib/coordinates';
import { getCachedPdfProxy } from '@/lib/pdfLoader';
import {
  exportVirtualDocumentToPdfBytes,
  type ExportOptions,
} from '@/lib/pdfExporter';

export type PdfCompressionPreset = 'lossless' | 'high' | 'balanced' | 'extreme';

export interface CompressPdfOptions {
  preset: PdfCompressionPreset;
  stripMetadata: boolean;
  exportOptions?: ExportOptions;
  signal?: AbortSignal;
  onProgress?: (info: { currentPage: number; totalPages: number; percent: number; label: string }) => void;
}

export interface CompressPdfResult {
  bytes: Uint8Array;
  originalBytes: number;
  compressedBytes: number;
  savedPercent: number;
  usedFallbackLossless: boolean;
}

const PRESET_CONFIG: Record<
  Exclude<PdfCompressionPreset, 'lossless'>,
  { dpi: number; jpegQuality: number }
> = {
  high: { dpi: 180, jpegQuality: 0.8 },
  balanced: { dpi: 132, jpegQuality: 0.65 },
  extreme: { dpi: 96, jpegQuality: 0.5 },
};

export function stripPdfMetadataFromDoc(doc: PDFDocument): void {
  doc.setTitle('');
  doc.setAuthor('');
  doc.setSubject('');
  doc.setKeywords([]);
  doc.setCreator('');
  doc.setProducer('');
}

async function renderPdfJsPageToJpegBytes(
  pdfPage: {
    getViewport: (opts: { scale: number; rotation?: number }) => { width: number; height: number };
    render: (opts: Record<string, unknown>) => { promise: Promise<void> };
  },
  scale: number,
  jpegQuality: number
): Promise<{ jpegBytes: Uint8Array; widthPx: number; heightPx: number }> {
  const vp = pdfPage.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(vp.width));
  canvas.height = Math.max(1, Math.floor(vp.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Gagal membuat canvas kompresi PDF.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await pdfPage.render({
    canvas,
    canvasContext: ctx,
    viewport: vp,
  }).promise;

  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Gagal mengompresi gambar halaman.'))),
      'image/jpeg',
      jpegQuality
    );
  });

  return {
    jpegBytes: new Uint8Array(await blob.arrayBuffer()),
    widthPx: canvas.width,
    heightPx: canvas.height,
  };
}

/**
 * Mengompresi ukuran dokumen PDF secara lokal menggunakan:
 * - Mode 'lossless': merampingkan Object Streams & menghapus objek tak terpakai + metadata tanpa meraster teks.
 * - Mode 'high' / 'balanced' / 'extreme': mengekspor kondisi dokumen terkini lalu mengompresi halaman bergambar
 *   ke target DPI & kualitas JPEG optimal (otomatis memilih hasil terkecil agar ukuran tidak pernah membesar).
 */
export async function compressVirtualDocumentPdf(
  pages: VirtualPage[],
  sources: Map<string, LoadedSourcePdf>,
  options: CompressPdfOptions
): Promise<CompressPdfResult> {
  if (pages.length === 0) {
    throw new Error('Tidak ada halaman PDF untuk dikompresi.');
  }

  options.onProgress?.({
    currentPage: 0,
    totalPages: pages.length,
    percent: 5,
    label: 'Menyiapkan dokumen dasar & merampingkan objek...',
  });

  // Hitung ukuran referensi dokumen sebelum kompresi
  const baselineBytes = await exportVirtualDocumentToPdfBytes(pages, sources, {
    ...options.exportOptions,
    sanitizeMetadata: options.stripMetadata,
  });
  const originalBytes = baselineBytes.byteLength;

  // Buat versi lossless ber-ObjectStream bersih
  const cleanLoaded = await PDFDocument.load(baselineBytes, {
    password: options.exportOptions?.security?.enabled
      ? options.exportOptions.security.userPassword || options.exportOptions.security.ownerPassword
      : undefined,
  });
  if (options.stripMetadata) {
    stripPdfMetadataFromDoc(cleanLoaded);
  }
  const losslessDoc = await PDFDocument.create();
  if (options.stripMetadata) {
    stripPdfMetadataFromDoc(losslessDoc);
  }
  const allIndices = cleanLoaded.getPageIndices();
  const copied = await losslessDoc.copyPages(cleanLoaded, allIndices);
  for (const cp of copied) losslessDoc.addPage(cp);

  const losslessBytes = await losslessDoc.save({ useObjectStreams: true });

  if (options.preset === 'lossless') {
    const best = losslessBytes.byteLength <= originalBytes ? losslessBytes : baselineBytes;
    const savedPct =
      originalBytes > 0
        ? Math.max(0, Math.round(((originalBytes - best.byteLength) / originalBytes) * 1000) / 10)
        : 0;

    options.onProgress?.({
      currentPage: pages.length,
      totalPages: pages.length,
      percent: 100,
      label: 'Optimasi selesai!',
    });

    return {
      bytes: best,
      originalBytes,
      compressedBytes: best.byteLength,
      savedPercent: savedPct,
      usedFallbackLossless: false,
    };
  }

  // Untuk mode 'high', 'balanced', 'extreme': muat baselineBytes lewat pdfjs-dist agar seluruh anotasi/watermark ikut terender
  const { ensurePdfWorker } = await import('@/lib/pdfLoader');
  ensurePdfWorker();
  const pdfjsLib = await import('pdfjs-dist');
  const openPass = options.exportOptions?.security?.enabled
    ? options.exportOptions.security.userPassword || options.exportOptions.security.ownerPassword
    : undefined;
  const proxy = await pdfjsLib.getDocument({
    data: baselineBytes.slice(),
    password: openPass || undefined,
  }).promise;

  const { dpi, jpegQuality } = PRESET_CONFIG[options.preset];
  const scale = dpi / 72;
  const rasterDoc = await PDFDocument.create();
  if (options.stripMetadata) {
    stripPdfMetadataFromDoc(rasterDoc);
  }

  try {
    for (let i = 0; i < proxy.numPages; i++) {
      if (options.signal?.aborted) {
        throw new Error('Kompresi PDF dibatalkan oleh pengguna.');
      }

      options.onProgress?.({
        currentPage: i + 1,
        totalPages: proxy.numPages,
        percent: Math.round(((i + 0.4) / proxy.numPages) * 90) + 5,
        label: `Mengompresi Halaman ${i + 1}/${proxy.numPages} (${dpi} DPI)...`,
      });

      const pdfPage = await proxy.getPage(i + 1);
      const baseVp = pdfPage.getViewport({ scale: 1 });
      const { jpegBytes } = await renderPdfJsPageToJpegBytes(
        pdfPage as unknown as Parameters<typeof renderPdfJsPageToJpegBytes>[0],
        scale,
        jpegQuality
      );

      const embeddedJpg = await rasterDoc.embedJpg(jpegBytes);
      const outPage = rasterDoc.addPage([baseVp.width, baseVp.height]);
      outPage.drawImage(embeddedJpg, {
        x: 0,
        y: 0,
        width: baseVp.width,
        height: baseVp.height,
      });
    }
  } finally {
    void proxy.cleanup();
  }

  // Jika dokumen aslinya sudah berupa PDF teks vektor sangat ringan (mis. 15 KB),
  // jangan pernah menghasilkan file yang lebih besar dari versi lossless!
  let rasterBytes = await rasterDoc.save({ useObjectStreams: true });
  let usedFallbackLossless = false;

  if (rasterBytes.byteLength >= losslessBytes.byteLength) {
    rasterBytes = losslessBytes;
    usedFallbackLossless = true;
  }

  // Terapkan ulang enkripsi password jika aktif
  if (options.exportOptions?.security?.enabled) {
    const sec = options.exportOptions.security;
    const uPass = sec.userPassword.trim();
    const oPass = sec.ownerPassword.trim() || uPass;
    if (uPass || oPass) {
      const encDoc = await PDFDocument.load(rasterBytes);
      encDoc.encrypt({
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
      rasterBytes = await encDoc.save({ useObjectStreams: false });
    }
  }

  const bestCandidate =
    rasterBytes.byteLength <= originalBytes ? rasterBytes : baselineBytes;
  const savedPercent =
    originalBytes > 0
      ? Math.max(
          0,
          Math.round(((originalBytes - bestCandidate.byteLength) / originalBytes) * 1000) / 10
        )
      : 0;

  // Pastikan unused imports tidak muncul
  void getEffectiveRotation;
  void getVisualPageDimensions;
  void getCachedPdfProxy;

  options.onProgress?.({
    currentPage: pages.length,
    totalPages: pages.length,
    percent: 100,
    label: 'Kompresi selesai!',
  });

  return {
    bytes: bestCandidate,
    originalBytes,
    compressedBytes: bestCandidate.byteLength,
    savedPercent,
    usedFallbackLossless,
  };
}
