import {
  degrees,
  EncryptedPDFError,
  LineCapStyle,
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFFont,
  PDFImage,
  PDFOptionList,
  PDFPage,
  PDFRadioGroup,
  PDFTextField,
  rgb,
  StandardFonts,
} from '@cantoo/pdf-lib';
import type {
  FontFamilyOption,
  LoadedSourcePdf,
  PageAnnotation,
  PdfSecurityConfig,
  RotationAngle,
  VirtualPage,
} from '@/types/pdf';
import {
  getEffectiveRotation,
  visualAxisAlignedBoxToPdfRect,
  visualOrientedBoxToPdfPlacement,
  visualPointToPdfPt,
} from '@/lib/coordinates';

export interface ExportOptions {
  flattenForms?: boolean;
  security?: PdfSecurityConfig;
}

export function hexToPdfRgb(hex: string) {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    return rgb(Number.isFinite(r) ? r : 0, Number.isFinite(g) ? g : 0, Number.isFinite(b) ? b : 0);
  }
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(
    Number.isFinite(r) ? r : 0,
    Number.isFinite(g) ? g : 0,
    Number.isFinite(b) ? b : 0
  );
}

/**
 * Menormalkan karakter Unicode non-WinAnsi agar font standar PDF tidak gagal encode.
 */
export function sanitizeWinAnsiText(input: string): string {
  return input
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA1-\xFF]/g, '?');
}

function decodeDataUrlBytes(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function pickStandardFontEnum(
  family: FontFamilyOption,
  bold: boolean,
  italic: boolean
): StandardFonts {
  if (family === 'TimesRoman') {
    if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
    if (bold) return StandardFonts.TimesRomanBold;
    if (italic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }
  if (family === 'Courier') {
    if (bold && italic) return StandardFonts.CourierBoldOblique;
    if (bold) return StandardFonts.CourierBold;
    if (italic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }
  if (bold && italic) return StandardFonts.HelveticaBoldOblique;
  if (bold) return StandardFonts.HelveticaBold;
  if (italic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

/**
 * Memuat dokumen PDF sumber, mendekripsi stream menggunakan password (atau password kosong bila hanya dikunci Owner Password).
 */
export async function loadDecryptedPdfLibDoc(src: LoadedSourcePdf): Promise<{
  doc: PDFDocument;
  wasEncrypted: boolean;
}> {
  if (src.openPassword !== undefined) {
    const doc = await PDFDocument.load(src.bytes, { password: src.openPassword });
    return { doc, wasEncrypted: true };
  }

  try {
    const doc = await PDFDocument.load(src.bytes);
    return { doc, wasEncrypted: false };
  } catch (err) {
    if (err instanceof EncryptedPDFError) {
      // PDF mungkin hanya memiliki Owner Password dengan User Password kosong ('')
      const doc = await PDFDocument.load(src.bytes, { password: '' });
      return { doc, wasEncrypted: true };
    }
    throw err;
  }
}

function applySecurityEncryptionIfEnabled(doc: PDFDocument, security?: PdfSecurityConfig): boolean {
  if (!security || !security.enabled) return false;
  const userPass = security.userPassword.trim();
  const ownerPass = security.ownerPassword.trim() || userPass;
  if (!userPass && !ownerPass) return false;

  doc.encrypt({
    userPassword: userPass || undefined,
    ownerPassword: ownerPass || undefined,
    algorithm: security.algorithm || 'AES-256',
    permissions: {
      printing: security.allowPrinting,
      copying: security.allowCopying,
      modifying: security.allowModifying,
      documentAssembly: security.allowModifying,
      annotating: security.allowAnnotatingAndForms,
      fillingForms: security.allowAnnotatingAndForms,
      contentAccessibility: security.allowCopying,
    },
  });
  return true;
}

async function applyFormValuesToPdfDoc(
  doc: PDFDocument,
  mergedFormValues: Record<string, string | boolean>,
  flattenForms: boolean
): Promise<void> {
  const entries = Object.entries(mergedFormValues);
  if (entries.length === 0 && !flattenForms) return;

  try {
    const form = doc.getForm();
    const fields = form.getFields();
    if (fields.length === 0) return;

    const font = await doc.embedFont(StandardFonts.Helvetica);

    for (const [fieldName, value] of entries) {
      try {
        const field = form.getFieldMaybe(fieldName);
        if (!field) continue;

        if (field instanceof PDFTextField) {
          field.setText(sanitizeWinAnsiText(String(value ?? '')));
        } else if (field instanceof PDFCheckBox) {
          if (value === true || value === 'true' || value === 'Yes') {
            field.check();
          } else {
            field.uncheck();
          }
        } else if (field instanceof PDFRadioGroup) {
          if (typeof value === 'string' && value.length > 0) {
            field.select(value);
          }
        } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
          if (typeof value === 'string' && value.length > 0) {
            field.select(value);
          }
        }
      } catch {
        // Abaikan field read-only atau opsi tidak cocok pada PDF pihak ketiga
      }
    }

    try {
      form.updateFieldAppearances(font);
    } catch {
      // Abaikan jika PDF memiliki widget kustom non-standar
    }

    if (flattenForms) {
      try {
        form.flatten();
      } catch {
        // Abaikan jika flatten parsial gagal
      }
    }
  } catch {
    // Dokumen tidak memiliki AcroForm
  }
}

async function drawAnnotationsOnPdfPage(params: {
  pdfDoc: PDFDocument;
  pdfPage: PDFPage;
  virtualPage: VirtualPage;
  effectiveRotation: RotationAngle;
  fontCache: Map<StandardFonts, PDFFont>;
  imageCache: Map<string, PDFImage>;
}): Promise<void> {
  const { pdfDoc, pdfPage, virtualPage, effectiveRotation, fontCache, imageCache } = params;
  const cropBox = pdfPage.getCropBox();
  const geom = {
    widthPt: cropBox.width || virtualPage.widthPt,
    heightPt: cropBox.height || virtualPage.heightPt,
    cropXPt: cropBox.x ?? virtualPage.cropXPt,
    cropYPt: cropBox.y ?? virtualPage.cropYPt,
  };

  const getFont = async (
    family: FontFamilyOption,
    bold: boolean,
    italic: boolean
  ): Promise<PDFFont> => {
    const key = pickStandardFontEnum(family, bold, italic);
    const existing = fontCache.get(key);
    if (existing) return existing;
    const embedded = await pdfDoc.embedFont(key);
    fontCache.set(key, embedded);
    return embedded;
  };

  for (const annot of virtualPage.annotations) {
    if (annot.type === 'whiteout' || annot.type === 'highlight') {
      const rect = visualAxisAlignedBoxToPdfRect(annot, geom, effectiveRotation);
      pdfPage.drawRectangle({
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        color: hexToPdfRgb(annot.color),
        opacity: annot.type === 'whiteout' ? 1 : annot.opacity,
      });
    } else if (annot.type === 'draw') {
      if (annot.points.length < 2) continue;
      const color = hexToPdfRgb(annot.color);
      for (let i = 1; i < annot.points.length; i++) {
        const pPrev = visualPointToPdfPt(
          annot.points[i - 1].x,
          annot.points[i - 1].y,
          geom,
          effectiveRotation
        );
        const pCurr = visualPointToPdfPt(
          annot.points[i].x,
          annot.points[i].y,
          geom,
          effectiveRotation
        );
        pdfPage.drawLine({
          start: pPrev,
          end: pCurr,
          thickness: Math.max(0.5, annot.strokeWidthPt),
          color,
          opacity: annot.opacity,
          lineCap: LineCapStyle.Round,
        });
      }
    } else if (annot.type === 'image') {
      let embeddedImg = imageCache.get(annot.dataUrl);
      if (!embeddedImg) {
        const imgBytes = decodeDataUrlBytes(annot.dataUrl);
        embeddedImg =
          annot.mimeType === 'image/jpeg'
            ? await pdfDoc.embedJpg(imgBytes)
            : await pdfDoc.embedPng(imgBytes);
        imageCache.set(annot.dataUrl, embeddedImg);
      }

      const placement = visualOrientedBoxToPdfPlacement(annot, geom, effectiveRotation);
      pdfPage.drawImage(embeddedImg, {
        x: placement.x,
        y: placement.y,
        width: placement.width,
        height: placement.height,
        rotate: degrees(placement.rotateDegreesCCW),
        opacity: annot.opacity,
      });
    } else if (annot.type === 'text') {
      const trimmed = annot.text.replace(/\r\n/g, '\n');
      if (
        trimmed.trim().length === 0 &&
        (!annot.backgroundColor || annot.backgroundColor === 'transparent')
      ) {
        continue;
      }

      if (annot.backgroundColor && annot.backgroundColor !== 'transparent') {
        const bgRect = visualAxisAlignedBoxToPdfRect(annot, geom, effectiveRotation);
        pdfPage.drawRectangle({
          x: bgRect.x,
          y: bgRect.y,
          width: bgRect.width,
          height: bgRect.height,
          color: hexToPdfRgb(annot.backgroundColor),
          opacity: 1,
        });
      }

      const font = await getFont(annot.fontFamily, annot.bold, annot.italic);
      const placement = visualOrientedBoxToPdfPlacement(annot, geom, effectiveRotation);
      const lines = sanitizeWinAnsiText(trimmed).split('\n');
      const fontSize = Math.max(4, annot.fontSizePt);
      const lineHeight = fontSize * 1.25;
      const padLeft = 3;
      const padTop = 2;

      lines.forEach((line, idx) => {
        if (!line) return;
        const baselineOffsetDown = padTop + fontSize * 0.85 + idx * lineHeight;
        const lineX =
          placement.topLeftPdf.x +
          placement.rightUnitPdf.x * padLeft +
          placement.downUnitPdf.x * baselineOffsetDown;
        const lineY =
          placement.topLeftPdf.y +
          placement.rightUnitPdf.y * padLeft +
          placement.downUnitPdf.y * baselineOffsetDown;

        pdfPage.drawText(line, {
          x: lineX,
          y: lineY,
          size: fontSize,
          font,
          color: hexToPdfRgb(annot.color),
          rotate: degrees(placement.rotateDegreesCCW),
        });
      });
    }
  }
}

/**
 * Mengekspor daftar VirtualPage beserta rotasi, penghapusan, urutan baru, merge,
 * pengisian AcroForm, seluruh anotasi, serta enkripsi/pembukaan password menjadi bytes PDF baru.
 */
export async function exportVirtualDocumentToPdfBytes(
  pages: VirtualPage[],
  sources: Map<string, LoadedSourcePdf>,
  options: ExportOptions = {}
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error('Tidak ada halaman untuk disimpan.');
  }

  const flattenForms = Boolean(options.flattenForms);

  // Kumpulkan seluruh formValues per sourceDocId
  const formValuesBySource = new Map<string, Record<string, string | boolean>>();
  for (const vp of pages) {
    const existing = formValuesBySource.get(vp.sourceDocId) ?? {};
    Object.assign(existing, vp.formValues);
    formValuesBySource.set(vp.sourceDocId, existing);
  }

  const uniqueSources = new Set(pages.map((p) => p.sourceDocId));
  let isStrictlyIncreasingSubset = uniqueSources.size === 1;
  if (isStrictlyIncreasingSubset) {
    for (let i = 1; i < pages.length; i++) {
      if (pages[i].sourcePageIndex <= pages[i - 1].sourcePageIndex) {
        isStrictlyIncreasingSubset = false;
        break;
      }
    }
  }

  const fontCache = new Map<StandardFonts, PDFFont>();
  const imageCache = new Map<string, PDFImage>();

  if (isStrictlyIncreasingSubset) {
    const onlySourceId = pages[0].sourceDocId;
    const src = sources.get(onlySourceId);
    if (!src) throw new Error(`Dokumen sumber ${onlySourceId} tidak ditemukan.`);

    const { doc, wasEncrypted } = await loadDecryptedPdfLibDoc(src);

    // Jika dokumen sumber awalnya tidak terenkripsi (sehingga aman dimodifikasi in-place tanpa residu XRefStream Encrypt)
    if (!wasEncrypted && !src.isEncryptedSource) {
      const originalPdfPages = doc.getPages();

      await applyFormValuesToPdfDoc(
        doc,
        formValuesBySource.get(onlySourceId) ?? {},
        flattenForms
      );

      const keptIndices = new Set(pages.map((p) => p.sourcePageIndex));
      for (let idx = originalPdfPages.length - 1; idx >= 0; idx--) {
        if (!keptIndices.has(idx)) {
          doc.removePage(idx);
        }
      }

      for (let outIdx = 0; outIdx < pages.length; outIdx++) {
        const vp = pages[outIdx];
        const pdfPage = originalPdfPages[vp.sourcePageIndex];
        const effectiveRotation = getEffectiveRotation(vp.baseRotation, vp.addedRotation);
        pdfPage.setRotation(degrees(effectiveRotation));

        await drawAnnotationsOnPdfPage({
          pdfDoc: doc,
          pdfPage,
          virtualPage: vp,
          effectiveRotation,
          fontCache,
          imageCache,
        });
      }

      const encrypted = applySecurityEncryptionIfEnabled(doc, options.security);
      return doc.save(encrypted ? { useObjectStreams: false } : undefined);
    }
  }

  // Mode multi-dokumen (Merge), reorder, halaman duplikat, atau pembersihan trailer enkripsi lama
  const preparedSourceDocs = new Map<string, PDFDocument>();
  for (const srcId of uniqueSources) {
    const src = sources.get(srcId);
    if (!src) throw new Error(`Dokumen sumber ${srcId} tidak ditemukan.`);
    const { doc: loaded } = await loadDecryptedPdfLibDoc(src);
    await applyFormValuesToPdfDoc(
      loaded,
      formValuesBySource.get(srcId) ?? {},
      flattenForms
    );
    preparedSourceDocs.set(srcId, loaded);
  }

  const outDoc = await PDFDocument.create();

  for (const vp of pages) {
    const srcDoc = preparedSourceDocs.get(vp.sourceDocId)!;
    const [copiedPage] = await outDoc.copyPages(srcDoc, [vp.sourcePageIndex]);
    const effectiveRotation = getEffectiveRotation(vp.baseRotation, vp.addedRotation);
    copiedPage.setRotation(degrees(effectiveRotation));
    outDoc.addPage(copiedPage);

    await drawAnnotationsOnPdfPage({
      pdfDoc: outDoc,
      pdfPage: copiedPage,
      virtualPage: vp,
      effectiveRotation,
      fontCache,
      imageCache,
    });
  }

  const encrypted = applySecurityEncryptionIfEnabled(outDoc, options.security);
  return outDoc.save(encrypted ? { useObjectStreams: false } : undefined);
}

/**
 * Mengurai string rentang halaman 1-based seperti "1-3, 5, 8-10" menjadi array indeks 0-based berurutan sesuai input.
 */
export function parsePageRanges(rangeInput: string, totalPages: number): number[] {
  const cleaned = rangeInput.trim();
  if (!cleaned) {
    throw new Error('Rentang halaman tidak boleh kosong.');
  }
  if (totalPages <= 0) {
    throw new Error('Dokumen tidak memiliki halaman.');
  }

  const parts = cleaned.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) {
    throw new Error('Format rentang halaman tidak valid.');
  }

  const result: number[] = [];
  const seen = new Set<number>();

  for (const part of parts) {
    const dashMatch = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    const singleMatch = /^(\d+)$/.exec(part);

    if (dashMatch) {
      const start = parseInt(dashMatch[1], 10);
      const end = parseInt(dashMatch[2], 10);
      if (start < 1 || end < 1 || start > totalPages || end > totalPages) {
        throw new Error(`Rentang "${part}" berada di luar jumlah halaman (1-${totalPages}).`);
      }
      const step = start <= end ? 1 : -1;
      for (let p = start; step > 0 ? p <= end : p >= end; p += step) {
        const zeroIdx = p - 1;
        if (!seen.has(zeroIdx)) {
          seen.add(zeroIdx);
          result.push(zeroIdx);
        }
      }
    } else if (singleMatch) {
      const p = parseInt(singleMatch[1], 10);
      if (p < 1 || p > totalPages) {
        throw new Error(`Halaman "${p}" berada di luar jumlah halaman (1-${totalPages}).`);
      }
      const zeroIdx = p - 1;
      if (!seen.has(zeroIdx)) {
        seen.add(zeroIdx);
        result.push(zeroIdx);
      }
    } else {
      throw new Error(`Format "${part}" tidak dikenali. Contoh valid: 1-3, 5, 8-10`);
    }
  }

  return result;
}

/**
 * Memecah daftar halaman setiap N halaman dan menghasilkan daftar file PDF siap simpan.
 */
export async function splitDocumentEveryNPages(params: {
  pages: VirtualPage[];
  sources: Map<string, LoadedSourcePdf>;
  chunkSize: number;
  baseFileName: string;
  options?: ExportOptions;
}): Promise<Array<{ fileName: string; bytes: Uint8Array; pageRangeLabel: string }>> {
  const { pages, sources, chunkSize, baseFileName, options } = params;
  const n = Math.max(1, Math.floor(chunkSize));
  const cleanBase = baseFileName.replace(/\.pdf$/i, '') || 'Dokumen';
  const outputs: Array<{ fileName: string; bytes: Uint8Array; pageRangeLabel: string }> = [];

  for (let i = 0; i < pages.length; i += n) {
    const slice = pages.slice(i, i + n);
    const startNum = i + 1;
    const endNum = i + slice.length;
    const rangeLabel = startNum === endNum ? `hal-${startNum}` : `hal-${startNum}-${endNum}`;
    const bytes = await exportVirtualDocumentToPdfBytes(slice, sources, options);
    outputs.push({
      fileName: `${cleanBase}_${rangeLabel}.pdf`,
      bytes,
      pageRangeLabel: `${startNum}-${endNum}`,
    });
  }

  return outputs;
}

export type { PageAnnotation };
