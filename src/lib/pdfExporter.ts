import {
  degrees,
  EncryptedPDFError,
  LineCapStyle,
  PDFArray,
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFFont,
  PDFHexString,
  PDFImage,
  PDFName,
  PDFNumber,
  PDFOptionList,
  PDFPage,
  PDFRadioGroup,
  PDFString,
  PDFTextField,
  rgb,
  StandardFonts,
} from '@cantoo/pdf-lib';
import { sanitizePdfHyperlinkUrl } from '@/lib/pdfDirectEditAndLinks';
import type {
  CustomPdfBookmark,
  DocumentPageNumberConfig,
  DocumentWatermarkConfig,
  FontFamilyOption,
  LoadedSourcePdf,
  PageAnnotation,
  PdfSecurityConfig,
  RotationAngle,
  VirtualPage,
} from '@/types/pdf';
import {
  getEffectiveRotation,
  getVisualPageDimensions,
  visualAxisAlignedBoxToPdfRect,
  visualOrientedBoxToPdfPlacement,
  visualPointToPdfPt,
} from '@/lib/coordinates';
import {
  formatPageNumberLabelForIndex,
  hasActiveCropInsets,
  isPageInWatermarkScope,
} from '@/lib/pdfWatermarkAndNumbers';
import { getCachedPdfProxy } from '@/lib/pdfLoader';

export interface ExportOptions {
  flattenForms?: boolean;
  security?: PdfSecurityConfig;
  watermark?: DocumentWatermarkConfig;
  pageNumbers?: DocumentPageNumberConfig;
  bookmarks?: CustomPdfBookmark[];
  sanitizeMetadata?: boolean;
  burnRedactions?: boolean;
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
      const doc = await PDFDocument.load(src.bytes, { password: '' });
      return { doc, wasEncrypted: true };
    }
    throw err;
  }
}

function wipeDocumentMetadata(doc: PDFDocument): void {
  doc.setTitle('');
  doc.setAuthor('');
  doc.setSubject('');
  doc.setKeywords([]);
  doc.setCreator('');
  doc.setProducer('');
  const epoch = new Date(0);
  doc.setCreationDate(epoch);
  doc.setModificationDate(epoch);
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
        // Abaikan field read-only
      }
    }

    try {
      form.updateFieldAppearances(font);
    } catch {
      // Abaikan widget kustom
    }

    if (flattenForms) {
      try {
        form.flatten();
      } catch {
        // Abaikan flatten parsial
      }
    }
  } catch {
    // Dokumen tidak memiliki AcroForm
  }
}

/**
 * Meraster halaman yang memiliki kotak Redaksi Permanen (True Redaction) ke bitmap 220 DPI
 * dengan area sensor dibakar hitam solid sehingga stream teks/vektor rahasia di baliknya musnah permanen.
 */
async function rasterizePageWithBurnedRedactions(
  virtualPage: VirtualPage
): Promise<{ jpegBytes: Uint8Array; visualWidthPt: number; visualHeightPt: number } | null> {
  if (typeof document === 'undefined') return null;
  const proxy = getCachedPdfProxy(virtualPage.sourceDocId);
  if (!proxy) return null;

  const pdfPage = await proxy.getPage(virtualPage.sourcePageIndex + 1);
  const effRot = getEffectiveRotation(virtualPage.baseRotation, virtualPage.addedRotation);
  const baseVp = pdfPage.getViewport({ scale: 1, rotation: effRot });
  const scale = 220 / 72;
  const vp = pdfPage.getViewport({ scale, rotation: effRot });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(vp.width));
  canvas.height = Math.max(1, Math.floor(vp.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await pdfPage.render({
    canvas,
    canvasContext: ctx,
    viewport: vp,
  }).promise;

  // Bakar permanen seluruh kotak Redaksi tepat ke piksel halaman
  for (const ann of virtualPage.annotations) {
    if (ann.type !== 'redact') continue;
    const rx = ann.x * canvas.width;
    const ry = ann.y * canvas.height;
    const rw = ann.width * canvas.width;
    const rh = ann.height * canvas.height;
    ctx.fillStyle = ann.fillColor || '#000000';
    ctx.fillRect(rx, ry, rw, rh);

    if (ann.overlayLabel && ann.overlayLabel.trim()) {
      ctx.fillStyle = '#ffffff';
      const fSize = Math.max(10, Math.min(rh * 0.55, 28));
      ctx.font = `bold ${Math.round(fSize)}px Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ann.overlayLabel.trim(), rx + rw * 0.5, ry + rh * 0.5, Math.max(10, rw - 6));
    }
  }

  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Gagal membakar halaman redaksi.'))),
      'image/jpeg',
      0.9
    );
  });

  return {
    jpegBytes: new Uint8Array(await blob.arrayBuffer()),
    visualWidthPt: baseVp.width,
    visualHeightPt: baseVp.height,
  };
}

async function drawWatermarkAndPageNumberOnPage(params: {
  pdfDoc: PDFDocument;
  pdfPage: PDFPage;
  virtualPage: VirtualPage;
  pageIndex: number;
  totalPages: number;
  effectiveRotation: RotationAngle;
  watermark?: DocumentWatermarkConfig;
  pageNumbers?: DocumentPageNumberConfig;
  fontCache: Map<StandardFonts, PDFFont>;
  imageCache: Map<string, PDFImage>;
}): Promise<void> {
  const {
    pdfDoc,
    pdfPage,
    virtualPage,
    pageIndex,
    totalPages,
    effectiveRotation,
    watermark,
    pageNumbers,
    fontCache,
    imageCache,
  } = params;

  const cropBox = pdfPage.getCropBox();
  const geom = {
    widthPt: cropBox.width || virtualPage.widthPt,
    heightPt: cropBox.height || virtualPage.heightPt,
    cropXPt: cropBox.x ?? virtualPage.cropXPt,
    cropYPt: cropBox.y ?? virtualPage.cropYPt,
  };
  const { visualWidthPt, visualHeightPt } = getVisualPageDimensions(
    geom.widthPt,
    geom.heightPt,
    effectiveRotation
  );

  const getStdFont = async (f: StandardFonts): Promise<PDFFont> => {
    const c = fontCache.get(f);
    if (c) return c;
    const emb = await pdfDoc.embedFont(f);
    fontCache.set(f, emb);
    return emb;
  };

  const baseTextRotCCW =
    effectiveRotation === 90
      ? 90
      : effectiveRotation === 180
        ? 180
        : effectiveRotation === 270
          ? -90
          : 0;

  // 1. Watermark
  if (watermark && isPageInWatermarkScope(pageIndex, totalPages, watermark)) {
    const anchors: Array<{ u: number; v: number }> =
      watermark.layout === 'tiled'
        ? [
            { u: 0.25, v: 0.2 },
            { u: 0.75, v: 0.2 },
            { u: 0.5, v: 0.5 },
            { u: 0.25, v: 0.8 },
            { u: 0.75, v: 0.8 },
          ]
        : [{ u: 0.5, v: 0.5 }];

    if (watermark.kind === 'text' && watermark.text.trim()) {
      const wmFont = await getStdFont(StandardFonts.HelveticaBold);
      const cleanText = sanitizeWinAnsiText(watermark.text.trim());
      const fSize =
        watermark.layout === 'tiled'
          ? Math.max(14, watermark.fontSizePt * 0.62)
          : Math.max(14, watermark.fontSizePt);
      const textW = wmFont.widthOfTextAtSize(cleanText, fSize);
      // Pada koordinat layar CW rotationDeg -> pada koordinat PDF CCW = -rotationDeg
      const totalRotCCW = baseTextRotCCW - watermark.rotationDeg;
      const rad = (totalRotCCW * Math.PI) / 180;

      for (const a of anchors) {
        const centerPdf = visualPointToPdfPt(a.u, a.v, geom, effectiveRotation);
        const halfW = textW * 0.5;
        const halfH = fSize * 0.32;
        const drawX = centerPdf.x - halfW * Math.cos(rad) + halfH * Math.sin(rad);
        const drawY = centerPdf.y - halfW * Math.sin(rad) - halfH * Math.cos(rad);

        pdfPage.drawText(cleanText, {
          x: drawX,
          y: drawY,
          size: fSize,
          font: wmFont,
          color: hexToPdfRgb(watermark.color),
          opacity: Math.min(0.95, Math.max(0.04, watermark.opacity)),
          rotate: degrees(totalRotCCW),
        });
      }
    } else if (watermark.kind === 'image' && watermark.imageDataUrl) {
      let embImg = imageCache.get(watermark.imageDataUrl);
      if (!embImg) {
        const bytes = decodeDataUrlBytes(watermark.imageDataUrl);
        embImg =
          watermark.imageMimeType === 'image/jpeg'
            ? await pdfDoc.embedJpg(bytes)
            : await pdfDoc.embedPng(bytes);
        imageCache.set(watermark.imageDataUrl, embImg);
      }
      const scaleFrac = watermark.layout === 'tiled' ? 0.22 : 0.38;
      const aspect = Math.max(0.2, embImg.width / Math.max(1, embImg.height));
      const boxW = scaleFrac;
      const boxH = Math.min(0.6, (boxW * visualWidthPt) / (aspect * Math.max(1, visualHeightPt)));

      for (const a of anchors) {
        const placement = visualOrientedBoxToPdfPlacement(
          {
            x: a.u - boxW * 0.5,
            y: a.v - boxH * 0.5,
            width: boxW,
            height: boxH,
            orientation: 0,
          },
          geom,
          effectiveRotation
        );
        pdfPage.drawImage(embImg, {
          x: placement.x,
          y: placement.y,
          width: placement.width,
          height: placement.height,
          rotate: degrees(placement.rotateDegreesCCW),
          opacity: Math.min(0.95, Math.max(0.04, watermark.opacity)),
        });
      }
    }
  }

  // 2. Nomor Halaman Otomatis & Header/Footer
  if (pageNumbers) {
    const label = formatPageNumberLabelForIndex(pageIndex, totalPages, pageNumbers);
    if (label) {
      const pnFont = await getStdFont(StandardFonts.Helvetica);
      const cleanLabel = sanitizeWinAnsiText(label);
      const fSize = Math.max(7, Math.min(22, pageNumbers.fontSizePt));
      const textWidthPt = pnFont.widthOfTextAtSize(cleanLabel, fSize);
      const marginNormX = Math.min(0.25, Math.max(0.02, pageNumbers.marginPt / Math.max(1, visualWidthPt)));
      const marginNormY = Math.min(0.2, Math.max(0.02, pageNumbers.marginPt / Math.max(1, visualHeightPt)));
      const widthNorm = textWidthPt / Math.max(1, visualWidthPt);

      const isTop = pageNumbers.position.startsWith('top-');
      const vNorm = isTop ? marginNormY + (fSize * 0.8) / Math.max(1, visualHeightPt) : 1 - marginNormY;

      let uNorm = 0.5 - widthNorm * 0.5;
      if (pageNumbers.position.endsWith('-left')) {
        uNorm = marginNormX;
      } else if (pageNumbers.position.endsWith('-right')) {
        uNorm = Math.max(marginNormX, 1 - marginNormX - widthNorm);
      }

      const pt = visualPointToPdfPt(uNorm, vNorm, geom, effectiveRotation);
      pdfPage.drawText(cleanLabel, {
        x: pt.x,
        y: pt.y,
        size: fSize,
        font: pnFont,
        color: hexToPdfRgb(pageNumbers.color),
        rotate: degrees(baseTextRotCCW),
      });
    }
  }
}

async function drawAnnotationsOnPdfPage(params: {
  pdfDoc: PDFDocument;
  pdfPage: PDFPage;
  virtualPage: VirtualPage;
  effectiveRotation: RotationAngle;
  fontCache: Map<StandardFonts, PDFFont>;
  imageCache: Map<string, PDFImage>;
  skipRedactions?: boolean;
}): Promise<void> {
  const {
    pdfDoc,
    pdfPage,
    virtualPage,
    effectiveRotation,
    fontCache,
    imageCache,
    skipRedactions,
  } = params;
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
    if (annot.type === 'redact') {
      if (skipRedactions) continue;
      const rect = visualAxisAlignedBoxToPdfRect(annot, geom, effectiveRotation);
      pdfPage.drawRectangle({
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        color: hexToPdfRgb(annot.fillColor || '#000000'),
        opacity: 1,
      });
      continue;
    }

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
    } else if (annot.type === 'rect') {
      const rect = visualAxisAlignedBoxToPdfRect(annot, geom, effectiveRotation);
      const hasFill = annot.fillColor && annot.fillColor !== 'transparent';
      pdfPage.drawRectangle({
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        borderColor: hexToPdfRgb(annot.color),
        borderWidth: Math.max(1, annot.strokeWidthPt),
        borderOpacity: annot.opacity,
        color: hasFill ? hexToPdfRgb(annot.fillColor!) : undefined,
        opacity: hasFill ? Math.min(0.45, annot.opacity * 0.35) : undefined,
      });
    } else if (annot.type === 'ellipse') {
      const rect = visualAxisAlignedBoxToPdfRect(annot, geom, effectiveRotation);
      const hasFill = annot.fillColor && annot.fillColor !== 'transparent';
      pdfPage.drawEllipse({
        x: rect.x + rect.width * 0.5,
        y: rect.y + rect.height * 0.5,
        xScale: rect.width * 0.5,
        yScale: rect.height * 0.5,
        borderColor: hexToPdfRgb(annot.color),
        borderWidth: Math.max(1, annot.strokeWidthPt),
        borderOpacity: annot.opacity,
        color: hasFill ? hexToPdfRgb(annot.fillColor!) : undefined,
        opacity: hasFill ? Math.min(0.45, annot.opacity * 0.35) : undefined,
      });
    } else if (annot.type === 'arrow') {
      const sx = annot.startX ?? annot.x;
      const sy = annot.startY ?? annot.y + annot.height;
      const ex = annot.endX ?? annot.x + annot.width;
      const ey = annot.endY ?? annot.y;
      const pStart = visualPointToPdfPt(sx, sy, geom, effectiveRotation);
      const pEnd = visualPointToPdfPt(ex, ey, geom, effectiveRotation);
      const color = hexToPdfRgb(annot.color);
      const thick = Math.max(1, annot.strokeWidthPt);

      pdfPage.drawLine({
        start: pStart,
        end: pEnd,
        thickness: thick,
        color,
        opacity: annot.opacity,
        lineCap: LineCapStyle.Round,
      });

      // Gambar dua sayap kepala panah vektor
      const angle = Math.atan2(pEnd.y - pStart.y, pEnd.x - pStart.x);
      const headLen = Math.max(8, thick * 4.2);
      const spread = 0.48;
      const wing1 = {
        x: pEnd.x - headLen * Math.cos(angle - spread),
        y: pEnd.y - headLen * Math.sin(angle - spread),
      };
      const wing2 = {
        x: pEnd.x - headLen * Math.cos(angle + spread),
        y: pEnd.y - headLen * Math.sin(angle + spread),
      };
      pdfPage.drawLine({
        start: pEnd,
        end: wing1,
        thickness: thick,
        color,
        opacity: annot.opacity,
        lineCap: LineCapStyle.Round,
      });
      pdfPage.drawLine({
        start: pEnd,
        end: wing2,
        thickness: thick,
        color,
        opacity: annot.opacity,
        lineCap: LineCapStyle.Round,
      });
    } else if (annot.type === 'note') {
      // Gambar kartu catatan tempel ringkas pada ekspor PDF
      const noteW = Math.max(annot.width, 0.22);
      const noteH = Math.max(annot.height, 0.08);
      const safeBox = {
        x: Math.min(1 - noteW, annot.x),
        y: Math.min(1 - noteH, annot.y),
        width: noteW,
        height: noteH,
        orientation: annot.orientation,
      };
      const rect = visualAxisAlignedBoxToPdfRect(safeBox, geom, effectiveRotation);
      pdfPage.drawRectangle({
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        color: hexToPdfRgb(annot.color || '#ffd8c2'),
        borderColor: hexToPdfRgb('#15161b'),
        borderWidth: 0.8,
        opacity: 0.94,
      });
      if (annot.text.trim()) {
        const font = await getFont('Helvetica', false, false);
        const placement = visualOrientedBoxToPdfPlacement(safeBox, geom, effectiveRotation);
        const lines = sanitizeWinAnsiText(`[Catatan] ${annot.text.trim()}`).split(/\r?\n/).slice(0, 5);
        const fSize = 8.5;
        lines.forEach((ln, idx) => {
          const down = 5 + fSize * 0.85 + idx * (fSize * 1.25);
          pdfPage.drawText(ln.slice(0, 52), {
            x: placement.topLeftPdf.x + placement.rightUnitPdf.x * 5 + placement.downUnitPdf.x * down,
            y: placement.topLeftPdf.y + placement.rightUnitPdf.y * 5 + placement.downUnitPdf.y * down,
            size: fSize,
            font,
            color: hexToPdfRgb('#15161b'),
            rotate: degrees(placement.rotateDegreesCCW),
          });
        });
      }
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
        const padPt = annot.isDirectEdit ? Math.max(1.2, annot.fontSizePt * 0.14) : 0;
        pdfPage.drawRectangle({
          x: bgRect.x - padPt,
          y: bgRect.y - padPt,
          width: bgRect.width + padPt * 2,
          height: bgRect.height + padPt * 2,
          color: hexToPdfRgb(annot.backgroundColor),
          opacity: 1,
        });
      }

      const font = await getFont(annot.fontFamily, annot.bold, annot.italic);
      const placement = visualOrientedBoxToPdfPlacement(annot, geom, effectiveRotation);
      const lines = sanitizeWinAnsiText(trimmed).split('\n');
      const fontSize = Math.max(4, annot.fontSizePt);
      const lineHeight = annot.isDirectEdit ? fontSize * 1.14 : fontSize * 1.25;
      const padLeft = annot.isDirectEdit ? 0.4 : 3;
      const padTop = annot.isDirectEdit ? 0 : 2;
      const baselineFactor = annot.isDirectEdit ? 0.87 : 0.85;

      lines.forEach((line, idx) => {
        if (!line) return;
        const baselineOffsetDown = padTop + fontSize * baselineFactor + idx * lineHeight;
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
 * Menyematkan objek standar ISO-32000 /Annot /Subtype /Link (baik URL eksternal maupun lompatan halaman internal)
 * ke dalam array /Annots masing-masing halaman keluaran sehingga hyperlink dapat diklik di seluruh pembaca PDF.
 */
function attachLinkAnnotationsToOutputPages(
  pdfDoc: PDFDocument,
  outputEntries: Array<{
    pdfPage: PDFPage;
    virtualPage: VirtualPage;
    effectiveRotation: RotationAngle;
  }>
): void {
  const totalOut = outputEntries.length;
  for (const entry of outputEntries) {
    const { pdfPage, virtualPage, effectiveRotation } = entry;
    const linkAnnots = virtualPage.annotations.filter((a) => a.type === 'link');
    if (linkAnnots.length === 0) continue;

    const cropBox = pdfPage.getCropBox();
    const geom = {
      widthPt: cropBox.width || virtualPage.widthPt,
      heightPt: cropBox.height || virtualPage.heightPt,
      cropXPt: cropBox.x ?? virtualPage.cropXPt,
      cropYPt: cropBox.y ?? virtualPage.cropYPt,
    };

    let annotsArray = pdfPage.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (!annotsArray) {
      annotsArray = pdfDoc.context.obj([]) as PDFArray;
      pdfPage.node.set(PDFName.of('Annots'), annotsArray);
    }

    for (const annot of linkAnnots) {
      if (annot.type !== 'link') continue;
      const rect = visualAxisAlignedBoxToPdfRect(annot, geom, effectiveRotation);
      if (rect.width <= 0.5 || rect.height <= 0.5) continue;

      if (annot.showBorder) {
        const pLeft = visualPointToPdfPt(
          annot.x,
          annot.y + annot.height,
          geom,
          effectiveRotation
        );
        const pRight = visualPointToPdfPt(
          annot.x + annot.width,
          annot.y + annot.height,
          geom,
          effectiveRotation
        );
        pdfPage.drawLine({
          start: pLeft,
          end: pRight,
          thickness: 1.1,
          color: hexToPdfRgb(annot.color || '#2563eb'),
          opacity: 0.9,
        });
      }

      if (annot.linkKind === 'page') {
        const targetIdx = Math.max(0, Math.min(totalOut - 1, (annot.targetPageNumber || 1) - 1));
        const targetPage = outputEntries[targetIdx]?.pdfPage;
        if (!targetPage) continue;
        const linkRef = pdfDoc.context.register(
          pdfDoc.context.obj({
            Type: 'Annot',
            Subtype: 'Link',
            Rect: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height],
            Border: [0, 0, 0],
            Dest: [targetPage.ref, PDFName.of('XYZ'), null, null, null],
          })
        );
        annotsArray.push(linkRef);
      } else {
        const sanitized = sanitizePdfHyperlinkUrl(annot.url || '');
        if (!sanitized) continue;
        const linkRef = pdfDoc.context.register(
          pdfDoc.context.obj({
            Type: 'Annot',
            Subtype: 'Link',
            Rect: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height],
            Border: [0, 0, 0],
            A: {
              Type: 'Action',
              S: 'URI',
              URI: PDFString.of(sanitized.url),
            },
          })
        );
        annotsArray.push(linkRef);
      }
    }
  }
}

function attachBookmarksOutlineToPdfDoc(
  pdfDoc: PDFDocument,
  outputEntries: Array<{ pdfPage: PDFPage; virtualPage: VirtualPage }>,
  bookmarks?: CustomPdfBookmark[]
): void {
  if (!Array.isArray(bookmarks)) return;

  const valid = bookmarks
    .map((bm) => ({
      title: bm.title.trim(),
      entry: outputEntries.find((e) => e.virtualPage.id === bm.pageId),
    }))
    .filter((x): x is { title: string; entry: { pdfPage: PDFPage; virtualPage: VirtualPage } } =>
      Boolean(x.title.length > 0 && x.entry)
    );

  if (valid.length === 0) {
    pdfDoc.catalog.delete(PDFName.of('Outlines'));
    return;
  }

  const outlinesRef = pdfDoc.context.nextRef();
  const itemRefs = valid.map(() => pdfDoc.context.nextRef());

  for (let i = 0; i < valid.length; i++) {
    const itemDict = pdfDoc.context.obj({
      Title: PDFHexString.fromText(valid[i].title),
      Parent: outlinesRef,
      Dest: [valid[i].entry.pdfPage.ref, PDFName.of('XYZ'), null, null, null],
    });
    if (i > 0) {
      itemDict.set(PDFName.of('Prev'), itemRefs[i - 1]);
    }
    if (i < valid.length - 1) {
      itemDict.set(PDFName.of('Next'), itemRefs[i + 1]);
    }
    pdfDoc.context.assign(itemRefs[i], itemDict);
  }

  pdfDoc.context.assign(
    outlinesRef,
    pdfDoc.context.obj({
      Type: 'Outlines',
      First: itemRefs[0],
      Last: itemRefs[itemRefs.length - 1],
      Count: PDFNumber.of(valid.length),
    })
  );
  pdfDoc.catalog.set(PDFName.of('Outlines'), outlinesRef);
}

function applyPageCropInsetsToPdfPage(
  pdfPage: PDFPage,
  virtualPage: VirtualPage,
  effectiveRotation: RotationAngle
): void {
  const insets = virtualPage.cropInsets;
  if (!hasActiveCropInsets(insets) || !insets) return;

  const cropBox = pdfPage.getCropBox();
  const geom = {
    widthPt: cropBox.width || virtualPage.widthPt,
    heightPt: cropBox.height || virtualPage.heightPt,
    cropXPt: cropBox.x ?? virtualPage.cropXPt,
    cropYPt: cropBox.y ?? virtualPage.cropYPt,
  };

  const w = Math.max(0.1, 1 - insets.left - insets.right);
  const h = Math.max(0.1, 1 - insets.top - insets.bottom);
  const subRect = visualAxisAlignedBoxToPdfRect(
    {
      x: insets.left,
      y: insets.top,
      width: w,
      height: h,
    },
    geom,
    effectiveRotation
  );

  pdfPage.setCropBox(subRect.x, subRect.y, subRect.width, subRect.height);
  pdfPage.setTrimBox(subRect.x, subRect.y, subRect.width, subRect.height);
}

/**
 * Mengekspor daftar VirtualPage beserta rotasi, penghapusan, urutan baru, merge, crop margin,
 * watermark, penomoran halaman otomatis, AcroForm, anotasi lengkap, redaksi permanen,
 * pembersihan metadata, serta enkripsi password AES-256 menjadi bytes PDF baru.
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
  const anyPageHasRedaction =
    options.burnRedactions !== false &&
    pages.some((p) => p.annotations.some((a) => a.type === 'redact'));

  const formValuesBySource = new Map<string, Record<string, string | boolean>>();
  for (const vp of pages) {
    const existing = formValuesBySource.get(vp.sourceDocId) ?? {};
    Object.assign(existing, vp.formValues);
    formValuesBySource.set(vp.sourceDocId, existing);
  }

  const uniqueSources = new Set(pages.map((p) => p.sourceDocId));
  let isStrictlyIncreasingSubset = uniqueSources.size === 1 && !anyPageHasRedaction;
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

      const singleSourceOutEntries: Array<{
        pdfPage: PDFPage;
        virtualPage: VirtualPage;
        effectiveRotation: RotationAngle;
      }> = [];

      for (let outIdx = 0; outIdx < pages.length; outIdx++) {
        const vp = pages[outIdx];
        const pdfPage = originalPdfPages[vp.sourcePageIndex];
        const effectiveRotation = getEffectiveRotation(vp.baseRotation, vp.addedRotation);
        pdfPage.setRotation(degrees(effectiveRotation));

        await drawWatermarkAndPageNumberOnPage({
          pdfDoc: doc,
          pdfPage,
          virtualPage: vp,
          pageIndex: outIdx,
          totalPages: pages.length,
          effectiveRotation,
          watermark: options.watermark,
          pageNumbers: options.pageNumbers,
          fontCache,
          imageCache,
        });

        await drawAnnotationsOnPdfPage({
          pdfDoc: doc,
          pdfPage,
          virtualPage: vp,
          effectiveRotation,
          fontCache,
          imageCache,
        });

        applyPageCropInsetsToPdfPage(pdfPage, vp, effectiveRotation);
        singleSourceOutEntries.push({ pdfPage, virtualPage: vp, effectiveRotation });
      }

      attachLinkAnnotationsToOutputPages(doc, singleSourceOutEntries);
      attachBookmarksOutlineToPdfDoc(doc, singleSourceOutEntries, options.bookmarks);

      if (options.sanitizeMetadata) {
        wipeDocumentMetadata(doc);
      }

      const encrypted = applySecurityEncryptionIfEnabled(doc, options.security);
      return doc.save(encrypted ? { useObjectStreams: false } : undefined);
    }
  }

  // Mode multi-dokumen, reorder, redaksi permanen (True Redaction), atau pembersihan trailer enkripsi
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
  const multiOutEntries: Array<{
    pdfPage: PDFPage;
    virtualPage: VirtualPage;
    effectiveRotation: RotationAngle;
  }> = [];

  for (let outIdx = 0; outIdx < pages.length; outIdx++) {
    const vp = pages[outIdx];
    const hasRedactionOnPage =
      options.burnRedactions !== false &&
      vp.annotations.some((a) => a.type === 'redact');

    let burnedPage: PDFPage | null = null;

    if (hasRedactionOnPage) {
      const burned = await rasterizePageWithBurnedRedactions(vp);
      if (burned) {
        const embJpg = await outDoc.embedJpg(burned.jpegBytes);
        burnedPage = outDoc.addPage([burned.visualWidthPt, burned.visualHeightPt]);
        burnedPage.drawImage(embJpg, {
          x: 0,
          y: 0,
          width: burned.visualWidthPt,
          height: burned.visualHeightPt,
        });

        const zeroRotVp: VirtualPage = {
          ...vp,
          baseRotation: 0,
          addedRotation: 0,
          widthPt: burned.visualWidthPt,
          heightPt: burned.visualHeightPt,
          cropXPt: 0,
          cropYPt: 0,
        };

        await drawWatermarkAndPageNumberOnPage({
          pdfDoc: outDoc,
          pdfPage: burnedPage,
          virtualPage: zeroRotVp,
          pageIndex: outIdx,
          totalPages: pages.length,
          effectiveRotation: 0,
          watermark: options.watermark,
          pageNumbers: options.pageNumbers,
          fontCache,
          imageCache,
        });

        await drawAnnotationsOnPdfPage({
          pdfDoc: outDoc,
          pdfPage: burnedPage,
          virtualPage: zeroRotVp,
          effectiveRotation: 0,
          fontCache,
          imageCache,
          skipRedactions: true,
        });

        applyPageCropInsetsToPdfPage(burnedPage, zeroRotVp, 0);
        multiOutEntries.push({ pdfPage: burnedPage, virtualPage: zeroRotVp, effectiveRotation: 0 });
      }
    }

    if (!burnedPage) {
      const srcDoc = preparedSourceDocs.get(vp.sourceDocId)!;
      const [copiedPage] = await outDoc.copyPages(srcDoc, [vp.sourcePageIndex]);
      const effectiveRotation = getEffectiveRotation(vp.baseRotation, vp.addedRotation);
      copiedPage.setRotation(degrees(effectiveRotation));
      outDoc.addPage(copiedPage);

      await drawWatermarkAndPageNumberOnPage({
        pdfDoc: outDoc,
        pdfPage: copiedPage,
        virtualPage: vp,
        pageIndex: outIdx,
        totalPages: pages.length,
        effectiveRotation,
        watermark: options.watermark,
        pageNumbers: options.pageNumbers,
        fontCache,
        imageCache,
      });

      await drawAnnotationsOnPdfPage({
        pdfDoc: outDoc,
        pdfPage: copiedPage,
        virtualPage: vp,
        effectiveRotation,
        fontCache,
        imageCache,
      });

      applyPageCropInsetsToPdfPage(copiedPage, vp, effectiveRotation);
      multiOutEntries.push({ pdfPage: copiedPage, virtualPage: vp, effectiveRotation });
    }
  }

  attachLinkAnnotationsToOutputPages(outDoc, multiOutEntries);
  attachBookmarksOutlineToPdfDoc(outDoc, multiOutEntries, options.bookmarks);

  if (options.sanitizeMetadata || anyPageHasRedaction) {
    wipeDocumentMetadata(outDoc);
  }

  const encrypted = applySecurityEncryptionIfEnabled(outDoc, options.security);
  return outDoc.save(encrypted ? { useObjectStreams: false } : undefined);
}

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
