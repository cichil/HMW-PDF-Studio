import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDict, PDFDocument, PDFName, StandardFonts } from '@cantoo/pdf-lib';
import {
  extractAutoLinksFromTextLines,
  extractZoomMeetingsFromTextLines,
  formatZoomMeetingId,
  groupRawTextRunsIntoEditableLines,
  inferPdfFontStyle,
  sanitizePdfHyperlinkUrl,
} from '@/lib/pdfDirectEditAndLinks';
import { exportVirtualDocumentToPdfBytes } from '@/lib/pdfExporter';
import type { LoadedSourcePdf, VirtualPage } from '@/types/pdf';

describe('Direct In-Place PDF Text Editing & Smart Hyperlink Recognition (v2.4.0)', () => {
  it('infers PDF font family (Helvetica / TimesRoman / Courier), bold, and italic from internal subset names', () => {
    expect(inferPdfFontStyle('BCDEEE+TimesNewRomanPS-BoldItalicMT')).toEqual({
      fontFamily: 'TimesRoman',
      bold: true,
      italic: true,
    });
    expect(inferPdfFontStyle('XYZABC+CourierNewPS-BoldMT')).toEqual({
      fontFamily: 'Courier',
      bold: true,
      italic: false,
    });
    expect(inferPdfFontStyle('Arial-ItalicMT', 'sans-serif')).toEqual({
      fontFamily: 'Helvetica',
      bold: false,
      italic: true,
    });
  });

  it('merges kerned glyph fragments without extra spaces while splitting distinct table columns into separate editable cells', () => {
    const runs = [
      // Kata "Pembayaran" terpecah menjadi "P" dan "embayaran" akibat kerning PDF
      {
        text: 'P',
        box: { x: 0.1, y: 0.2, width: 0.011, height: 0.02 },
        fontSizePt: 12,
        fontFamily: 'Helvetica' as const,
        bold: true,
        italic: false,
      },
      {
        text: 'embayaran',
        box: { x: 0.1115, y: 0.2, width: 0.095, height: 0.02 },
        fontSizePt: 12,
        fontFamily: 'Helvetica' as const,
        bold: true,
        italic: false,
      },
      // Kata kedua dalam sel yang sama ("Faktur") dengan spasi normal
      {
        text: 'Faktur',
        box: { x: 0.214, y: 0.2005, width: 0.062, height: 0.02 },
        fontSizePt: 12,
        fontFamily: 'Helvetica' as const,
        bold: true,
        italic: false,
      },
      // Kolom kanan tabel ("Rp 2.750.000") terpisah jauh di x = 0.68 -> harus jadi blok terpisah!
      {
        text: 'Rp 2.750.000',
        box: { x: 0.68, y: 0.2, width: 0.14, height: 0.02 },
        fontSizePt: 12,
        fontFamily: 'Helvetica' as const,
        bold: false,
        italic: false,
      },
    ];

    const grouped = groupRawTextRunsIntoEditableLines(runs, 595, 'digital');
    expect(grouped).toHaveLength(2);
    expect(grouped[0].text).toBe('Pembayaran Faktur');
    expect(grouped[0].bold).toBe(true);
    expect(grouped[1].text).toBe('Rp 2.750.000');
    expect(grouped[1].bold).toBe(false);
  });

  it('sanitizes safe URLs & emails while blocking dangerous schemes (javascript:, file:, ms-msdt:)', () => {
    expect(sanitizePdfHyperlinkUrl('https://github.com/cichil/HMW-PDF-Studio).')).toEqual({
      url: 'https://github.com/cichil/HMW-PDF-Studio',
      kind: 'external-url',
      displayTarget: 'https://github.com/cichil/HMW-PDF-Studio',
    });
    expect(sanitizePdfHyperlinkUrl('www.pajak.go.id/layanan,')).toEqual({
      url: 'https://www.pajak.go.id/layanan',
      kind: 'external-url',
      displayTarget: 'https://www.pajak.go.id/layanan',
    });
    expect(sanitizePdfHyperlinkUrl('support@hmwstudios.id')).toEqual({
      url: 'mailto:support@hmwstudios.id',
      kind: 'email',
      displayTarget: 'support@hmwstudios.id',
    });

    expect(sanitizePdfHyperlinkUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizePdfHyperlinkUrl('file:///C:/Windows/System32/calc.exe')).toBeNull();
    expect(sanitizePdfHyperlinkUrl('ms-msdt:/id PCWDiagnostic')).toBeNull();
    expect(sanitizePdfHyperlinkUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
  });

  it('auto-detects plain-text URLs and email addresses with sub-box coordinates inside PDF text lines', () => {
    const detected = extractAutoLinksFromTextLines([
      {
        text: 'Info resmi: https://hmwstudios.com/pdf atau hubungi info@hmwstudios.com segera.',
        box: { x: 0.1, y: 0.3, width: 0.8, height: 0.022 },
      },
    ]);

    expect(detected).toHaveLength(2);
    expect(detected[0].kind).toBe('external-url');
    expect(detected[0].url).toBe('https://hmwstudios.com/pdf');
    expect(detected[0].box.x).toBeGreaterThan(0.15);
    expect(detected[1].kind).toBe('email');
    expect(detected[1].url).toBe('mailto:info@hmwstudios.com');
  });

  it('exports direct in-place text edits and genuine ISO /Subtype /Link PDF annotations cleanly', async () => {
    const srcPdf = await PDFDocument.create();
    const font = await srcPdf.embedFont(StandardFonts.Helvetica);
    const p1 = srcPdf.addPage([595, 842]);
    p1.drawText('Total Lama: Rp 1.000.000', { x: 60, y: 760, size: 12, font });
    const p2 = srcPdf.addPage([595, 842]);
    p2.drawText('Halaman Lampiran 2', { x: 60, y: 760, size: 12, font });
    const rawBytes = await srcPdf.save();

    const source: LoadedSourcePdf = {
      id: 'src_test_v240',
      fileName: 'faktur.pdf',
      bytes: rawBytes,
      pageCount: 2,
      outline: [],
    };
    const sources = new Map<string, LoadedSourcePdf>([[source.id, source]]);

    const pages: VirtualPage[] = [
      {
        id: 'vp_1',
        sourceDocId: source.id,
        sourcePageIndex: 0,
        baseRotation: 0,
        addedRotation: 0,
        widthPt: 595,
        heightPt: 842,
        cropXPt: 0,
        cropYPt: 0,
        formValues: {},
        annotations: [
          {
            id: 'ann_direct_1',
            type: 'text',
            x: 0.1,
            y: 0.08,
            width: 0.4,
            height: 0.024,
            orientation: 0,
            text: 'Total Baru: Rp 2.500.000',
            originalText: 'Total Lama: Rp 1.000.000',
            isDirectEdit: true,
            fontSizePt: 12,
            fontFamily: 'Helvetica',
            bold: true,
            italic: false,
            color: '#15161b',
            backgroundColor: '#ffffff',
          },
          {
            id: 'ann_link_url',
            type: 'link',
            x: 0.1,
            y: 0.15,
            width: 0.3,
            height: 0.03,
            orientation: 0,
            linkKind: 'url',
            url: 'https://github.com/cichil/HMW-PDF-Studio',
            showBorder: true,
            color: '#2563eb',
          },
          {
            id: 'ann_link_page',
            type: 'link',
            x: 0.1,
            y: 0.22,
            width: 0.25,
            height: 0.03,
            orientation: 0,
            linkKind: 'page',
            targetPageNumber: 2,
            showBorder: false,
            color: '#2563eb',
          },
        ],
      },
      {
        id: 'vp_2',
        sourceDocId: source.id,
        sourcePageIndex: 1,
        baseRotation: 0,
        addedRotation: 0,
        widthPt: 595,
        heightPt: 842,
        cropXPt: 0,
        cropYPt: 0,
        formValues: {},
        annotations: [],
      },
    ];

    const exportedBytes = await exportVirtualDocumentToPdfBytes(pages, sources);
    const reloaded = await PDFDocument.load(exportedBytes);
    expect(reloaded.getPageCount()).toBe(2);

    const outPage1 = reloaded.getPage(0);
    const annots = outPage1.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    expect(annots).toBeDefined();
    expect(annots!.size()).toBe(2);

    const firstLink = reloaded.context.lookup(annots!.get(0), PDFDict);
    expect(firstLink.get(PDFName.of('Subtype'))?.toString()).toBe('/Link');
    const secondLink = reloaded.context.lookup(annots!.get(1), PDFDict);
    expect(secondLink.get(PDFName.of('Subtype'))?.toString()).toBe('/Link');
    expect(secondLink.get(PDFName.of('Dest'))).toBeDefined();
  });

  it('recognizes bare Zoom links, 2-column Nota Dinas Meeting ID + Passcode tables (even without URL), and avoids false positives', () => {
    expect(formatZoomMeetingId('81234567890')).toBe('812 3456 7890');

    // 1) Bare Zoom URL tanpa https:// + Meeting ID & Passcode
    const linesWithBareUrl = [
      {
        text: 'Tautan Rapat: us06web.zoom.us/j/81234567890?pwd=abc123xyz',
        box: { x: 0.12, y: 0.35, width: 0.65, height: 0.02 },
      },
      {
        text: 'Meeting ID : 812 3456 7890   Passcode : RapatOSS2026',
        box: { x: 0.12, y: 0.39, width: 0.6, height: 0.02 },
      },
    ];
    const autoLinks = extractAutoLinksFromTextLines(linesWithBareUrl);
    expect(autoLinks).toHaveLength(1);
    expect(autoLinks[0].url).toBe('https://us06web.zoom.us/j/81234567890?pwd=abc123xyz');

    const zm1 = extractZoomMeetingsFromTextLines(linesWithBareUrl, autoLinks);
    expect(zm1).toHaveLength(1);
    expect(zm1[0].joinUrl).toBe('https://us06web.zoom.us/j/81234567890?pwd=abc123xyz');
    expect(zm1[0].meetingIdDigits).toBe('81234567890');
    expect(zm1[0].meetingIdFormatted).toBe('812 3456 7890');
    expect(zm1[0].passcode).toBe('RapatOSS2026');
    expect(zm1[0].hasEmbeddedUrlPwd).toBe(true);
    expect(zm1[0].hotspots).toHaveLength(3);

    // 2) Nota Dinas 2 Kolom TANPA Link URL sama sekali (hanya sel terpisah Meeting ID & Kode Sandi)
    const notaDinasCells = [
      { text: 'Media', box: { x: 0.15, y: 0.42, width: 0.12, height: 0.018 } },
      { text: ': Zoom Cloud Meetings', box: { x: 0.34, y: 0.42, width: 0.3, height: 0.018 } },
      { text: 'ID Rapat', box: { x: 0.15, y: 0.45, width: 0.12, height: 0.018 } },
      { text: ': 891-2345-6789', box: { x: 0.34, y: 0.45, width: 0.22, height: 0.018 } },
      { text: 'Kode Sandi', box: { x: 0.15, y: 0.48, width: 0.14, height: 0.018 } },
      { text: ': TKDN2026', box: { x: 0.34, y: 0.48, width: 0.18, height: 0.018 } },
    ];
    const zm2 = extractZoomMeetingsFromTextLines(notaDinasCells, []);
    expect(zm2).toHaveLength(1);
    expect(zm2[0].joinUrl).toBe('https://zoom.us/j/89123456789');
    expect(zm2[0].meetingIdFormatted).toBe('891 2345 6789');
    expect(zm2[0].passcode).toBe('TKDN2026');

    // 3) Dokumen biasa berisi kata "Password" tanpa Zoom/Meeting ID tidak boleh salah dideteksi sebagai Zoom
    const nonZoomDoc = [
      { text: 'Panduan WiFi Kantor', box: { x: 0.1, y: 0.2, width: 0.4, height: 0.02 } },
      { text: 'Password : KantorAman123', box: { x: 0.1, y: 0.24, width: 0.4, height: 0.02 } },
    ];
    expect(extractZoomMeetingsFromTextLines(nonZoomDoc, [])).toHaveLength(0);
  });
});
