import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { strFromU8, unzipSync } from 'fflate';
import {
  buildXlsxBytesFromSheets,
  tryParseCleanSpreadsheetNumber,
} from '@/lib/pdfConverters';
import {
  formatPageNumberLabelForIndex,
  isPageInWatermarkScope,
} from '@/lib/pdfWatermarkAndNumbers';
import { rotateAnnotationWithPage, rotateCropInsets } from '@/lib/coordinates';
import { exportVirtualDocumentToPdfBytes } from '@/lib/pdfExporter';
import { injectInvisibleOcrWordsOnPdfPage } from '@/lib/searchablePdf';
import { compareRgbaBuffers, computeSimpleLineDiff } from '@/lib/pdfCompare';
import type { LoadedSourcePdf, VirtualPage } from '@/types/pdf';

describe('HMW PDF Studio v2.0.0 — Full Pro PDF Suite', () => {
  it('generates valid OpenXML Excel (.xlsx) archives with summable Rupiah numbers while preserving leading-zero codes', () => {
    expect(tryParseCleanSpreadsheetNumber('Rp 15.000.000')).toBe(15000000);
    expect(tryParseCleanSpreadsheetNumber('1.250,50')).toBe(1250.5);
    // Kode berawalan nol & NIK 16 digit tidak boleh rusak menjadi float
    expect(tryParseCleanSpreadsheetNumber('08123456789')).toBeNull();
    expect(tryParseCleanSpreadsheetNumber('3171012345678901')).toBeNull();

    const xlsxBytes = buildXlsxBytesFromSheets([
      {
        name: 'Faktur HMW',
        rows: [
          [
            { value: 'No', style: 'header' },
            { value: 'Layanan', style: 'header' },
            { value: 'Subtotal', style: 'header' },
          ],
          [{ value: 1 }, { value: 'HMW PDF Studio Pro' }, { value: 'Rp 15.000.000' }],
        ],
      },
    ]);

    expect(xlsxBytes[0]).toBe(0x50);
    expect(xlsxBytes[1]).toBe(0x4b);
    const unzipped = unzipSync(xlsxBytes);
    expect(unzipped['xl/workbook.xml']).toBeDefined();
    expect(unzipped['xl/styles.xml']).toBeDefined();
    const sheetXml = strFromU8(unzipped['xl/worksheets/sheet1.xml']);
    expect(sheetXml).toContain('HMW PDF Studio Pro');
    expect(sheetXml).toContain('<v>15000000</v>');
  });

  it('formats automatic page numbers, cover skip, watermark scopes, and rotates crop insets accurately', () => {
    const pnCfg = {
      enabled: true,
      position: 'bottom-center' as const,
      format: 'halaman-n-dari-total' as const,
      startNumber: 1,
      skipFirstPage: true,
      headerText: 'HMW Studios',
      includeDate: false,
      fontSizePt: 10,
      color: '#15161b',
      marginPt: 22,
    };

    expect(formatPageNumberLabelForIndex(0, 4, pnCfg)).toBeNull();
    expect(formatPageNumberLabelForIndex(1, 4, pnCfg)).toBe('HMW Studios  •  Halaman 1 dari 3');
    expect(formatPageNumberLabelForIndex(3, 4, pnCfg)).toBe('HMW Studios  •  Halaman 3 dari 3');

    const wmCfg = {
      enabled: true,
      kind: 'text' as const,
      text: 'RAHASIA',
      color: '#dc2626',
      fontSizePt: 48,
      opacity: 0.25,
      rotationDeg: -38,
      layout: 'center' as const,
      pageScope: 'custom' as const,
      customRange: '1-2, 4',
    };

    expect(isPageInWatermarkScope(0, 5, wmCfg)).toBe(true);
    expect(isPageInWatermarkScope(2, 5, wmCfg)).toBe(false);
    expect(isPageInWatermarkScope(3, 5, wmCfg)).toBe(true);

    const crop = { top: 0.1, right: 0.02, bottom: 0.05, left: 0.08 };
    const rot90 = rotateCropInsets(crop, 90);
    expect(rot90).toEqual({ top: 0.08, right: 0.1, bottom: 0.02, left: 0.05 });

    const arrow = rotateAnnotationWithPage(
      {
        id: 'arr1',
        type: 'arrow',
        x: 0.1,
        y: 0.2,
        width: 0.3,
        height: 0.2,
        orientation: 0,
        startX: 0.1,
        startY: 0.2,
        endX: 0.4,
        endY: 0.4,
        color: '#15161b',
        strokeWidthPt: 2,
        opacity: 1,
      },
      90
    );
    expect(arrow.type).toBe('arrow');
    if (arrow.type === 'arrow') {
      expect(arrow.startX).toBeCloseTo(0.8, 5);
      expect(arrow.startY).toBeCloseTo(0.1, 5);
    }
  });

  it('exports Watermark, Page Numbers, Visual Crop, Vector Shapes, Sticky Notes, Redaction & Metadata Sanitization', async () => {
    const srcPdf = await PDFDocument.create();
    srcPdf.setTitle('Judul Rahasia Lama');
    srcPdf.setAuthor('Penulis Rahasia');
    srcPdf.addPage([600, 800]);
    const srcBytes = await srcPdf.save();

    const source: LoadedSourcePdf = {
      id: 'src_pro',
      fileName: 'Kontrak.pdf',
      bytes: srcBytes,
      pageCount: 1,
      outline: [],
    };

    const vp: VirtualPage = {
      id: 'vp_1',
      sourceDocId: 'src_pro',
      sourcePageIndex: 0,
      baseRotation: 0,
      addedRotation: 0,
      widthPt: 600,
      heightPt: 800,
      cropXPt: 0,
      cropYPt: 0,
      cropInsets: { top: 0.05, right: 0.05, bottom: 0.05, left: 0.05 },
      formValues: {},
      annotations: [
        {
          id: 'a_rect',
          type: 'rect',
          x: 0.1,
          y: 0.1,
          width: 0.2,
          height: 0.1,
          orientation: 0,
          color: '#15161b',
          strokeWidthPt: 2,
          opacity: 1,
        },
        {
          id: 'a_ell',
          type: 'ellipse',
          x: 0.35,
          y: 0.1,
          width: 0.15,
          height: 0.1,
          orientation: 0,
          color: '#1d4ed8',
          strokeWidthPt: 2,
          opacity: 1,
        },
        {
          id: 'a_arr',
          type: 'arrow',
          x: 0.1,
          y: 0.3,
          width: 0.25,
          height: 0.1,
          orientation: 0,
          startX: 0.1,
          startY: 0.3,
          endX: 0.35,
          endY: 0.4,
          color: '#dc2626',
          strokeWidthPt: 2.5,
          opacity: 1,
        },
        {
          id: 'a_note',
          type: 'note',
          x: 0.6,
          y: 0.2,
          width: 0.04,
          height: 0.04,
          orientation: 0,
          text: 'Periksa pasal pembayaran ini',
          color: '#ffd8c2',
          createdAt: Date.now(),
        },
        {
          id: 'a_red',
          type: 'redact',
          x: 0.2,
          y: 0.6,
          width: 0.3,
          height: 0.05,
          orientation: 0,
          fillColor: '#000000',
          overlayLabel: 'RAHASIA',
        },
      ],
    };

    const exported = await exportVirtualDocumentToPdfBytes(
      [vp],
      new Map([['src_pro', source]]),
      {
        sanitizeMetadata: true,
        watermark: {
          enabled: true,
          kind: 'text',
          text: 'SALINAN RESMI',
          color: '#15161b',
          fontSizePt: 44,
          opacity: 0.2,
          rotationDeg: -38,
          layout: 'tiled',
          pageScope: 'all',
          customRange: '',
        },
        pageNumbers: {
          enabled: true,
          position: 'bottom-right',
          format: 'halaman-n-dari-total',
          startNumber: 1,
          skipFirstPage: false,
          headerText: '',
          includeDate: false,
          fontSizePt: 10,
          color: '#15161b',
          marginPt: 20,
        },
      }
    );

    const reloaded = await PDFDocument.load(exported);
    expect(reloaded.getPageCount()).toBe(1);
    expect(reloaded.getTitle() ?? '').toBe('');
    expect(reloaded.getAuthor() ?? '').toBe('');

    const cropBox = reloaded.getPages()[0].getCropBox();
    expect(cropBox.width).toBeCloseTo(540, 1); // 600 * (1 - 0.10)
    expect(cropBox.height).toBeCloseTo(720, 1); // 800 * (1 - 0.10)
  });

  it('injects invisible selectable OCR word layer onto PDF pages and computes visual/textual PDF diffs', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 800]);
    const font = await doc.embedFont(StandardFonts.Helvetica);

    const count = injectInvisibleOcrWordsOnPdfPage({
      pdfPage: page,
      font,
      imageWidthPx: 2400,
      imageHeightPx: 3200,
      effectiveRotation: 0,
      words: [
        { text: 'FAKTUR', confidence: 96, left: 240, top: 320, width: 320, height: 64 },
        { text: 'RESMI', confidence: 94, left: 600, top: 320, width: 260, height: 64 },
      ],
    });
    expect(count).toBe(2);
    const saved = await doc.save();
    expect(saved.byteLength).toBeGreaterThan(500);

    // Line & Pixel Diff
    const diff = computeSimpleLineDiff(
      'Pasal 1\nNilai Kontrak Rp 10.000.000',
      'Pasal 1\nNilai Kontrak Rp 15.000.000\nPasal Tambahan'
    );
    expect(diff.removedLines).toEqual(['Nilai Kontrak Rp 10.000.000']);
    expect(diff.addedLines).toEqual(['Nilai Kontrak Rp 15.000.000', 'Pasal Tambahan']);

    const bufA = new Uint8ClampedArray(16).fill(255);
    const bufB = new Uint8ClampedArray(16).fill(255);
    // Ubah 1 dari 4 piksel menjadi hitam
    bufB[0] = 0;
    bufB[1] = 0;
    bufB[2] = 0;
    const pixCmp = compareRgbaBuffers(bufA, bufB, 2, 2);
    expect(pixCmp.diffPercent).toBe(25);
    expect(pixCmp.diffOverlayRgba[0]).toBe(239);
  });
});
