import { PDFDocument } from '@cantoo/pdf-lib';
import { strToU8, zipSync } from 'fflate';
import type { LoadedSourcePdf, VirtualPage } from '@/types/pdf';
import type { OcrWordBox } from '@/types/electron';
import { getEffectiveRotation } from '@/lib/coordinates';
import { normalizeImageDataUrlToPngOrJpeg } from '@/lib/pdfLoader';
import { renderPageForOcr, type OcrEnhancePreset } from '@/lib/ocrImagePreprocess';
import { exportVirtualDocumentToPdfBytes, type ExportOptions } from '@/lib/pdfExporter';
import { extractSpatialDigitalTokens } from '@/lib/pdfToWord';
import {
  ocrWordsToSpatialTokens,
  reconstructWordLayoutFromTokens,
  type WordLayoutElement,
} from '@/lib/wordLayoutBuilder';

export interface ExcelCellData {
  value: string | number;
  style?: 'normal' | 'header' | 'heading';
}

export interface ExcelSheetSpec {
  name: string;
  rows: ExcelCellData[][];
}

function escapeXml(raw: string): string {
  return raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetters(zeroIdx: number): string {
  let n = zeroIdx + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

/**
 * Mencoba mengonversi teks angka/rupiah murni menjadi number Excel agar langsung bisa di-SUM,
 * tanpa merusak nomor telepon, NIK (16 digit), atau kode faktur berawalan nol ("0012").
 */
export function tryParseCleanSpreadsheetNumber(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  // Jangan ubah angka berawalan '0' multi-digit (misal kode pos / nomor urut 001 / telepon 0812) atau > 14 digit (NIK)
  if (/^0\d+/.test(t)) return null;

  // Bersihkan awalan Rp / IDR jika diikuti angka murni
  const stripped = t.replace(/^(Rp\.?|IDR)\s*/i, '').trim();
  if (!stripped || /^0\d+/.test(stripped)) return null;

  // Format Indonesia: 15.000.000 atau 15.000,50
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(stripped)) {
    const normalized = stripped.replace(/\./g, '').replace(',', '.');
    if (normalized.replace(/\D/g, '').length > 14) return null;
    const num = Number(normalized);
    return Number.isFinite(num) ? num : null;
  }

  // Format Internasional: 15,000,000.50
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(stripped)) {
    const normalized = stripped.replace(/,/g, '');
    if (normalized.replace(/\D/g, '').length > 14) return null;
    const num = Number(normalized);
    return Number.isFinite(num) ? num : null;
  }

  // Angka bulat/desimal polos
  if (/^-?\d+(\.\d+)?$/.test(stripped)) {
    if (stripped.replace(/\D/g, '').length > 14) return null;
    const num = Number(stripped);
    return Number.isFinite(num) ? num : null;
  }

  return null;
}

/**
 * Menghasilkan file Microsoft Excel (.xlsx) OpenXML standar murni tanpa dependensi berat.
 */
export function buildXlsxBytesFromSheets(sheets: ExcelSheetSpec[]): Uint8Array {
  const safeSheets: ExcelSheetSpec[] =
    sheets.length > 0 ? sheets : [{ name: 'Halaman 1', rows: [[{ value: '' }]] }];

  const files: Record<string, Uint8Array> = {};

  const sheetOverrides = safeSheets
    .map(
      (_, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  files['[Content_Types].xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      sheetOverrides +
      `</Types>`
  );

  files['_rels/.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`
  );

  const usedNames = new Set<string>();
  const workbookSheetsXml = safeSheets
    .map((sh, idx) => {
      let cleanName = sh.name
        .replace(/[\\/*?:[\]]/g, ' ')
        .trim()
        .slice(0, 28) || `Sheet ${idx + 1}`;
      if (usedNames.has(cleanName.toLowerCase())) {
        cleanName = `${cleanName.slice(0, 24)} (${idx + 1})`;
      }
      usedNames.add(cleanName.toLowerCase());
      return `<sheet name="${escapeXml(cleanName)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`;
    })
    .join('');

  files['xl/workbook.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>${workbookSheetsXml}</sheets>` +
      `</workbook>`
  );

  const wbRelsXml = safeSheets
    .map(
      (_, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
    )
    .join('');

  files['xl/_rels/workbook.xml.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      wbRelsXml +
      `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `</Relationships>`
  );

  // Style 0 = normal, Style 1 = table header bold + sky fill, Style 2 = section heading bold
  files['xl/styles.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<fonts count="3">` +
      `<font><sz val="11"/><color rgb="FF15161B"/><name val="Calibri"/></font>` +
      `<font><b/><sz val="11"/><color rgb="FF15161B"/><name val="Calibri"/></font>` +
      `<font><b/><sz val="12"/><color rgb="FF15161B"/><name val="Calibri"/></font>` +
      `</fonts>` +
      `<fills count="3">` +
      `<fill><patternFill patternType="none"/></fill>` +
      `<fill><patternFill patternType="gray125"/></fill>` +
      `<fill><patternFill patternType="solid"><fgColor rgb="FFEAF2FF"/><bgColor indexed="64"/></patternFill></fill>` +
      `</fills>` +
      `<borders count="2">` +
      `<border><left/><right/><top/><bottom/><diagonal/></border>` +
      `<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="medium"><color rgb="FF94A3B8"/></bottom><diagonal/></border>` +
      `</borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="3">` +
      `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
      `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>` +
      `<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
      `</cellXfs>` +
      `</styleSheet>`
  );

  safeSheets.forEach((sheet, sIdx) => {
    const colMaxChars: number[] = [];
    for (const row of sheet.rows) {
      row.forEach((cell, cIdx) => {
        const len = String(cell.value ?? '').length;
        colMaxChars[cIdx] = Math.max(colMaxChars[cIdx] ?? 10, Math.min(64, len + 4));
      });
    }

    const colsXml =
      colMaxChars.length > 0
        ? `<cols>` +
          colMaxChars
            .map(
              (w, idx) =>
                `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
            )
            .join('') +
          `</cols>`
        : '';

    const rowsXml = sheet.rows
      .map((row, rIdx) => {
        const rowNum = rIdx + 1;
        const cellsXml = row
          .map((cell, cIdx) => {
            const ref = `${colIndexToLetters(cIdx)}${rowNum}`;
            const styleIdx = cell.style === 'header' ? 1 : cell.style === 'heading' ? 2 : 0;
            if (typeof cell.value === 'number' && Number.isFinite(cell.value)) {
              return `<c r="${ref}" s="${styleIdx}"><v>${cell.value}</v></c>`;
            }
            const str = String(cell.value ?? '');
            const parsedNum =
              cell.style !== 'header' && cell.style !== 'heading'
                ? tryParseCleanSpreadsheetNumber(str)
                : null;
            if (parsedNum !== null) {
              return `<c r="${ref}" s="${styleIdx}"><v>${parsedNum}</v></c>`;
            }
            return `<c r="${ref}" s="${styleIdx}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(str)}</t></is></c>`;
          })
          .join('');
        return `<row r="${rowNum}">${cellsXml}</row>`;
      })
      .join('');

    files[`xl/worksheets/sheet${sIdx + 1}.xml`] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        colsXml +
        `<sheetData>${rowsXml}</sheetData>` +
        `</worksheet>`
    );
  });

  return zipSync(files, { level: 6 });
}

function layoutElementsToExcelRows(elements: WordLayoutElement[]): ExcelCellData[][] {
  const rows: ExcelCellData[][] = [];

  for (const el of elements) {
    if (el.type === 'table') {
      if (rows.length > 0 && rows[rows.length - 1].some((c) => String(c.value).trim() !== '')) {
        rows.push([{ value: '' }]);
      }
      el.rows.forEach((tRow, rIdx) => {
        const isHdr = el.hasHeaderRow && rIdx === 0;
        rows.push(
          tRow.map((cell) => ({
            value: cell.text,
            style: isHdr ? 'header' : 'normal',
          }))
        );
      });
      rows.push([{ value: '' }]);
    } else {
      const isHeading = el.kind === 'heading1' || el.kind === 'heading2';
      // Jika baris memiliki pola "Label : Nilai", pecah menjadi 2 kolom otomatis
      const kvMatch = !isHeading ? el.text.match(/^([\p{L}\p{N} ./()-]{2,30}?)\s*:\s+(.+)$/u) : null;
      if (kvMatch) {
        rows.push([
          { value: kvMatch[1].trim(), style: 'header' },
          { value: kvMatch[2].trim(), style: 'normal' },
        ]);
      } else {
        rows.push([
          {
            value: el.text,
            style: isHeading ? 'heading' : 'normal',
          },
        ]);
      }
    }
  }

  return rows;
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

/**
 * Mengonversi tabel & teks dari halaman PDF (digital maupun scan OCR 300 DPI) menjadi file Excel (.xlsx).
 */
export async function convertVirtualPagesToExcelXlsx(params: {
  pages: VirtualPage[];
  mode: 'auto' | 'ocr-all' | 'digital-only';
  lang: 'ind+eng' | 'ind' | 'eng';
  sheetMode: 'combined' | 'per-page';
  enhancePreset?: OcrEnhancePreset;
  signal?: AbortSignal;
  onProgress?: (info: { currentPage: number; totalPages: number; percent: number; label: string }) => void;
}): Promise<{ xlsxBytes: Uint8Array; tablesCount: number; ocrPagesCount: number }> {
  const { pages, mode, lang, sheetMode, enhancePreset = 'auto-enhance', signal, onProgress } = params;
  if (pages.length === 0) {
    throw new Error('Tidak ada halaman PDF untuk dikonversi ke Excel.');
  }

  const perPageSheets: ExcelSheetSpec[] = [];
  let tablesCount = 0;
  let ocrPagesCount = 0;

  for (let i = 0; i < pages.length; i++) {
    if (signal?.aborted) {
      throw new Error('Konversi Excel dibatalkan oleh pengguna.');
    }

    const vp = pages[i];
    const pageNum = i + 1;
    let useOcr = mode === 'ocr-all';
    let elements: WordLayoutElement[] = [];

    if (mode !== 'ocr-all') {
      onProgress?.({
        currentPage: pageNum,
        totalPages: pages.length,
        percent: Math.round((i / pages.length) * 90) + 4,
        label: `Mengekstrak tabel & kolom Halaman ${pageNum}/${pages.length}...`,
      });
      const digital = await extractSpatialDigitalTokens(vp, true);
      if (digital.tokens.length > 0) {
        elements = reconstructWordLayoutFromTokens(digital.tokens, { preserveLayout: true });
      }
      if (mode === 'auto' && digital.totalCharCount < 20) {
        useOcr = true;
      }
    }

    if (useOcr) {
      onProgress?.({
        currentPage: pageNum,
        totalPages: pages.length,
        percent: Math.round(((i + 0.35) / pages.length) * 90) + 4,
        label: `Memindai tabel OCR 300 DPI Halaman ${pageNum}/${pages.length}...`,
      });

      const rendered = await renderPageForOcr({
        page: vp,
        includeUserEdits: true,
        targetDpi: 300,
        preset: enhancePreset,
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
          words = parseTsvFallback(res.data.tsv);
        } finally {
          await worker.terminate();
        }
      }

      const effRot = getEffectiveRotation(vp.baseRotation, vp.addedRotation);
      const isRot90 = effRot === 90 || effRot === 270;
      const pW = (isRot90 ? vp.heightPt : vp.widthPt) || 595.28;
      const pH = (isRot90 ? vp.widthPt : vp.heightPt) || 841.89;

      const tokens = ocrWordsToSpatialTokens(words, rendered.widthPx, rendered.heightPx, pW, pH);
      elements = reconstructWordLayoutFromTokens(tokens, { preserveLayout: true });
      ocrPagesCount++;
    }

    tablesCount += elements.filter((e) => e.type === 'table').length;
    const rows = layoutElementsToExcelRows(elements);
    perPageSheets.push({
      name: `Halaman ${pageNum}`,
      rows: rows.length > 0 ? rows : [[{ value: `[Halaman ${pageNum} kosong]` }]],
    });
  }

  let finalSheets: ExcelSheetSpec[] = perPageSheets;
  if (sheetMode === 'combined') {
    const combinedRows: ExcelCellData[][] = [];
    perPageSheets.forEach((sh, idx) => {
      if (idx > 0) {
        combinedRows.push([{ value: '' }]);
      }
      if (perPageSheets.length > 1) {
        combinedRows.push([{ value: `--- ${sh.name} ---`, style: 'heading' }]);
      }
      combinedRows.push(...sh.rows);
    });
    finalSheets = [{ name: 'Data PDF', rows: combinedRows }];
  }

  onProgress?.({
    currentPage: pages.length,
    totalPages: pages.length,
    percent: 100,
    label: 'Spreadsheet Excel (.xlsx) siap!',
  });

  return {
    xlsxBytes: buildXlsxBytesFromSheets(finalSheets),
    tablesCount,
    ocrPagesCount,
  };
}

function decodeDataUrlToBytes(dataUrl: string): Uint8Array {
  const idx = dataUrl.indexOf(',');
  const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export type ImageToPdfPageLayout = 'a4-portrait' | 'a4-landscape' | 'fit-image';

export interface InputImageForPdf {
  fileName: string;
  dataUrl: string;
  mimeType: string;
}

/**
 * Menggabungkan satu atau banyak gambar (PNG, JPG, WebP) menjadi 1 file dokumen PDF rapi.
 */
export async function convertImagesToPdfBytes(params: {
  images: InputImageForPdf[];
  pageLayout: ImageToPdfPageLayout;
  marginPt?: number;
}): Promise<Uint8Array> {
  const { images, pageLayout, marginPt = 24 } = params;
  if (images.length === 0) {
    throw new Error('Pilih minimal 1 gambar untuk dijadikan PDF.');
  }

  const pdfDoc = await PDFDocument.create();

  for (const item of images) {
    const normalized = await normalizeImageDataUrlToPngOrJpeg(item.dataUrl, item.mimeType);
    const rawBytes = decodeDataUrlToBytes(normalized.dataUrl);
    const embedded =
      normalized.mimeType === 'image/jpeg'
        ? await pdfDoc.embedJpg(rawBytes)
        : await pdfDoc.embedPng(rawBytes);

    if (pageLayout === 'fit-image') {
      // Skala 150 DPI ke PDF points (72/150 = 0.48)
      const wPt = Math.max(72, Math.round(embedded.width * 0.48));
      const hPt = Math.max(72, Math.round(embedded.height * 0.48));
      const page = pdfDoc.addPage([wPt, hPt]);
      page.drawImage(embedded, { x: 0, y: 0, width: wPt, height: hPt });
    } else {
      const pageW = pageLayout === 'a4-landscape' ? 841.89 : 595.28;
      const pageH = pageLayout === 'a4-landscape' ? 595.28 : 841.89;
      const availW = Math.max(72, pageW - marginPt * 2);
      const availH = Math.max(72, pageH - marginPt * 2);

      const scale = Math.min(availW / Math.max(1, embedded.width), availH / Math.max(1, embedded.height));
      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;
      const drawX = (pageW - drawW) * 0.5;
      const drawY = (pageH - drawH) * 0.5;

      const page = pdfDoc.addPage([pageW, pageH]);
      page.drawImage(embedded, {
        x: drawX,
        y: drawY,
        width: drawW,
        height: drawH,
      });
    }
  }

  return pdfDoc.save({ useObjectStreams: true });
}

/**
 * Mengekspor daftar halaman PDF (lengkap dengan hasil edit, watermark, crop, form) menjadi file gambar PNG/JPG HD.
 */
export async function exportPdfPagesToHdImages(params: {
  pages: VirtualPage[];
  sources: Map<string, LoadedSourcePdf>;
  format: 'png' | 'jpeg';
  dpi: 150 | 300;
  baseFileName: string;
  exportOptions?: ExportOptions;
  signal?: AbortSignal;
  onProgress?: (info: { currentPage: number; totalPages: number; percent: number; label: string }) => void;
}): Promise<Array<{ fileName: string; bytes: Uint8Array }>> {
  const { pages, sources, format, dpi, baseFileName, exportOptions, signal, onProgress } = params;
  if (pages.length === 0) {
    throw new Error('Tidak ada halaman PDF untuk diekspor menjadi gambar.');
  }

  const cleanBase = baseFileName.replace(/\.pdf$/i, '') || 'Dokumen';
  const exportedPdfBytes = await exportVirtualDocumentToPdfBytes(pages, sources, {
    ...exportOptions,
    security: undefined,
  });

  const { ensurePdfWorker } = await import('@/lib/pdfLoader');
  ensurePdfWorker();
  const pdfjsLib = await import('pdfjs-dist');
  const proxy = await pdfjsLib.getDocument({
    data: exportedPdfBytes.slice(),
  }).promise;

  const scale = dpi / 72;
  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  const outFiles: Array<{ fileName: string; bytes: Uint8Array }> = [];

  try {
    for (let i = 0; i < proxy.numPages; i++) {
      if (signal?.aborted) {
        throw new Error('Ekspor gambar dibatalkan oleh pengguna.');
      }

      onProgress?.({
        currentPage: i + 1,
        totalPages: proxy.numPages,
        percent: Math.round(((i + 0.5) / proxy.numPages) * 95),
        label: `Merender gambar ${dpi} DPI Halaman ${i + 1}/${proxy.numPages}...`,
      });

      const pdfPage = await proxy.getPage(i + 1);
      const vp = pdfPage.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('Gagal membuat canvas ekspor gambar.');

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await pdfPage.render({
        canvas,
        canvasContext: ctx,
        viewport: vp,
      }).promise;

      const blob: Blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Gagal menyimpan bitmap halaman.'))),
          mime,
          format === 'jpeg' ? 0.92 : undefined
        );
      });

      const padNum = String(i + 1).padStart(String(proxy.numPages).length, '0');
      outFiles.push({
        fileName: `${cleanBase}_hal-${padNum}.${ext}`,
        bytes: new Uint8Array(await blob.arrayBuffer()),
      });
    }
  } finally {
    void proxy.cleanup();
  }

  onProgress?.({
    currentPage: pages.length,
    totalPages: pages.length,
    percent: 100,
    label: 'Ekspor gambar selesai!',
  });

  return outFiles;
}

export function bundleFilesIntoZip(
  files: Array<{ fileName: string; bytes: Uint8Array }>
): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const f of files) {
    entries[f.fileName] = f.bytes;
  }
  return zipSync(entries, { level: 0 });
}
