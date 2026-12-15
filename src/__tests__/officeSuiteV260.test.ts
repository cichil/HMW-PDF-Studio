import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber } from '@cantoo/pdf-lib';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {
  buildGoogleCalendarTemplateUrl,
  buildMeetingIcsContent,
  extractGoogleMeetAndTeamsMeetings,
  extractIndonesianMeetingSchedule,
  extractSmartActionEntities,
  isGoogleMeetUrl,
  isMicrosoftTeamsUrl,
} from '@/lib/smartOfficeIntelligence';
import {
  extractAutoLinksFromTextLines,
  extractZoomMeetingsFromTextLines,
} from '@/lib/pdfDirectEditAndLinks';
import {
  consumePendingQuickFillText,
  formatIndonesianTodayDate,
  setPendingQuickFillText,
} from '@/lib/quickFillStamps';
import { exportVirtualDocumentToPdfBytes } from '@/lib/pdfExporter';
import {
  seedCustomBookmarksFromOutline,
  useDocumentStore,
} from '@/store/useDocumentStore';
import type { LoadedSourcePdf, VirtualPage } from '@/types/pdf';

describe('HMW PDF Studio v2.6.0 — 7 Fitur Office Intelligence & Produktivitas', () => {
  it('mendeteksi link Google Meet & Microsoft Teams (termasuk tanpa https://) beserta jadwal Nota Dinas & ekspor .ics', () => {
    expect(isGoogleMeetUrl('https://meet.google.com/abc-defg-hij')).toBe(true);
    expect(isMicrosoftTeamsUrl('https://teams.microsoft.com/l/meetup-join/19%3ameeting_xyz/0')).toBe(true);
    expect(isMicrosoftTeamsUrl('https://teams.live.com/meet/9384756123')).toBe(true);

    const lines = [
      {
        text: 'Perihal : Undangan Rapat Evaluasi Integrasi Sistem OSS',
        box: { x: 0.1, y: 0.15, width: 0.7, height: 0.02 },
      },
      {
        text: 'Hari / Tanggal',
        box: { x: 0.1, y: 0.25, width: 0.2, height: 0.02 },
      },
      {
        text: ': Senin, 14 Desember 2026',
        box: { x: 0.35, y: 0.25, width: 0.4, height: 0.02 },
      },
      {
        text: 'Waktu : Pukul 14.00 - 16.00 WIB',
        box: { x: 0.1, y: 0.29, width: 0.55, height: 0.02 },
      },
      {
        text: 'Tautan Rapat : meet.google.com/kmn-pqrs-tuv',
        box: { x: 0.1, y: 0.34, width: 0.65, height: 0.02 },
      },
    ];

    const autoLinks = extractAutoLinksFromTextLines(lines);
    expect(autoLinks.some((l) => l.url === 'https://meet.google.com/kmn-pqrs-tuv')).toBe(true);

    const schedule = extractIndonesianMeetingSchedule(lines);
    expect(schedule).toBeDefined();
    expect(schedule?.title).toBe('Undangan Rapat Evaluasi Integrasi Sistem OSS');
    // 14:00 WIB (UTC+7) -> 07:00 UTC, 16:00 WIB -> 09:00 UTC
    expect(schedule?.startUtcIsoCompact).toBe('20261214T070000Z');
    expect(schedule?.endUtcIsoCompact).toBe('20261214T090000Z');

    const meetings = extractGoogleMeetAndTeamsMeetings(lines, autoLinks, schedule);
    expect(meetings).toHaveLength(1);
    expect(meetings[0].platform).toBe('gmeet');
    expect(meetings[0].meetingIdFormatted).toBe('kmn-pqrs-tuv');

    const ics = buildMeetingIcsContent(schedule!, meetings[0]);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('SUMMARY:Undangan Rapat Evaluasi Integrasi Sistem OSS');
    expect(ics).toContain('DTSTART:20261214T070000Z');
    expect(ics).toContain('DTEND:20261214T090000Z');
    expect(ics).toContain('LOCATION:https://meet.google.com/kmn-pqrs-tuv');

    const gcalUrl = buildGoogleCalendarTemplateUrl(schedule!, meetings[0]);
    expect(gcalUrl).toContain('calendar.google.com/calendar/render');
    expect(gcalUrl).toContain('20261214T070000Z%2F20261214T090000Z');
  });

  it('mengekstrak Nomor WhatsApp (wa.me), Nominal Rupiah Bersih, dan Nomor Rekening Bank', () => {
    const lines = [
      {
        text: 'Narahubung Panitia: Bpk. Andi (0812-3456-7890)',
        box: { x: 0.1, y: 0.4, width: 0.65, height: 0.02 },
      },
      {
        text: 'Total Nilai Kontrak: Rp 2.950.000,-',
        box: { x: 0.1, y: 0.46, width: 0.6, height: 0.02 },
      },
      {
        text: 'Pembayaran ke Rekening BCA : 741-098-2345 a.n. PT Contoh',
        box: { x: 0.1, y: 0.52, width: 0.75, height: 0.02 },
      },
    ];

    const entities = extractSmartActionEntities(lines);
    const wa = entities.find((e) => e.kind === 'phone-wa');
    const rp = entities.find((e) => e.kind === 'currency-amount');
    const bank = entities.find((e) => e.kind === 'bank-account');

    expect(wa).toBeDefined();
    expect(wa?.waUrl).toBe('https://wa.me/6281234567890');

    expect(rp).toBeDefined();
    expect(rp?.cleanValue).toBe('2950000');

    expect(bank).toBeDefined();
    expect(bank?.cleanValue).toBe('7410982345');
  });

  it('membuat matriks QR Code offline (qrcode) dan memindainya kembali secara akurat dengan jsQR', () => {
    const payloadUrl = 'https://tte.kominfo.go.id/verifyPDF?doc=HMW-2026-9981';
    const qr = QRCode.create(payloadUrl, { errorCorrectionLevel: 'H' });
    const modules = qr.modules;
    const modCount = modules.size;
    const scale = 6;
    const quietZone = 4;
    const imgSize = (modCount + quietZone * 2) * scale;
    const rgba = new Uint8ClampedArray(imgSize * imgSize * 4);
    rgba.fill(255); // putih penuh

    for (let r = 0; r < modCount; r++) {
      for (let c = 0; c < modCount; c++) {
        if (!modules.get(r, c)) continue;
        const startY = (r + quietZone) * scale;
        const startX = (c + quietZone) * scale;
        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            const idx = ((startY + dy) * imgSize + (startX + dx)) * 4;
            rgba[idx] = 21;
            rgba[idx + 1] = 22;
            rgba[idx + 2] = 27;
            rgba[idx + 3] = 255;
          }
        }
      }
    }

    const decoded = jsQR(rgba, imgSize, imgSize, { inversionAttempts: 'dontInvert' });
    expect(decoded).not.toBeNull();
    expect(decoded?.data).toBe(payloadUrl);
  });

  it('menghasilkan format tanggal Indonesia resmi dan antrean teks Isi Cepat', () => {
    const sampleDate = new Date(2026, 11, 14); // 14 Desember 2026
    expect(formatIndonesianTodayDate('short', sampleDate)).toBe('14/12/2026');
    expect(formatIndonesianTodayDate('long', sampleDate).toLowerCase()).toContain('2026');

    setPendingQuickFillText('14 Desember 2026');
    expect(consumePendingQuickFillText()).toBe('14 Desember 2026');
    expect(consumePendingQuickFillText()).toBeNull();
  });

  it('mendeteksi Zoom Meeting ID 10-digit + Passcode + Agenda + WhatsApp dari hasil OCR Nota Dinas scan (v2.6.1)', () => {
    const scannedOcrLines = [
      {
        text: 'Nomor : B/1675/SJ-ND.9/IND/XII/2026 Jakarta, 8 Desember 2026',
        box: { x: 0.14, y: 0.15, width: 0.72, height: 0.016 },
      },
      {
        text: 'Hal : Undangan Rapat',
        box: { x: 0.14, y: 0.19, width: 0.32, height: 0.016 },
      },
      {
        text: 'Hari/Tanggal : Selasa, 15 Desember 2026',
        box: { x: 0.19, y: 0.39, width: 0.44, height: 0.016 },
      },
      {
        text: 'Waktu : 10.00 WIB s.d selesai',
        box: { x: 0.19, y: 0.41, width: 0.36, height: 0.016 },
      },
      {
        text: 'Zoom PIH, Breakout Room Fasilitasi',
        box: { x: 0.35, y: 0.49, width: 0.38, height: 0.016 },
      },
      {
        // Uji ketahanan salah baca karakter OCR: "Meeting lD", "31O" (huruf O), dan "Passc0de"
        text: 'Meeting lD: 31O 001 0003, Passc0de: Halal',
        box: { x: 0.35, y: 0.515, width: 0.44, height: 0.016 },
      },
      {
        text: 'Agenda : Pembahasan Pembentukan Halal Hub Barang Gunaan.',
        box: { x: 0.19, y: 0.54, width: 0.62, height: 0.016 },
      },
      {
        text: 'Ardian Yudiartono (HP. 081931772774).',
        box: { x: 0.14, y: 0.58, width: 0.42, height: 0.016 },
      },
    ];

    const zoomFound = extractZoomMeetingsFromTextLines(scannedOcrLines);
    expect(zoomFound).toHaveLength(1);
    expect(zoomFound[0].meetingIdDigits).toBe('3100010003');
    expect(zoomFound[0].meetingIdFormatted).toBe('310 001 0003');
    expect(zoomFound[0].joinUrl).toBe('https://zoom.us/j/3100010003');
    expect(zoomFound[0].passcode).toBe('Halal');

    const schedule = extractIndonesianMeetingSchedule(scannedOcrLines);
    expect(schedule).toBeDefined();
    expect(schedule?.title).toBe(
      'Undangan Rapat: Pembahasan Pembentukan Halal Hub Barang Gunaan'
    );
    expect(schedule?.startUtcIsoCompact).toBe('20261215T030000Z');

    const entities = extractSmartActionEntities(scannedOcrLines, new Set(['3100010003']));
    const wa = entities.find((e) => e.kind === 'phone-wa');
    expect(wa?.waUrl).toBe('https://wa.me/6281931772774');
  });

  it('mengelola Editor Daftar Isi (Bookmark), menyimpan /Outlines PDF standar ISO, & memulihkan sesi tab', async () => {
    const srcPdf = await PDFDocument.create();
    srcPdf.addPage([595.28, 841.89]);
    srcPdf.addPage([595.28, 841.89]);
    srcPdf.addPage([595.28, 841.89]);
    const pdfBytes = await srcPdf.save();

    const source: LoadedSourcePdf = {
      id: 'src_v260',
      fileName: 'Laporan-Tahunan.pdf',
      filePath: 'D:\\Dokumen\\Laporan-Tahunan.pdf',
      bytes: pdfBytes,
      pageCount: 3,
      outline: [
        {
          title: 'Sampul Laporan',
          sourceDocId: 'src_v260',
          sourcePageIndex: 0,
          items: [],
        },
      ],
    };

    const pages: VirtualPage[] = [0, 1, 2].map((idx) => ({
      id: `vp_v260_${idx}`,
      sourceDocId: 'src_v260',
      sourcePageIndex: idx,
      widthPt: 595.28,
      heightPt: 841.89,
      cropXPt: 0,
      cropYPt: 0,
      baseRotation: 0,
      addedRotation: 0,
      annotations: [],
      formValues: {},
    }));

    const seeded = seedCustomBookmarksFromOutline(source.outline, pages);
    expect(seeded).toHaveLength(1);
    expect(seeded[0].title).toBe('Sampul Laporan');
    expect(seeded[0].pageId).toBe('vp_v260_0');

    // Uji store CRUD Bookmark + Undo + Session Viewport Restore
    const store = useDocumentStore.getState();
    store.openDocumentsInTabs([{ source, pages }]);

    expect(useDocumentStore.getState().customBookmarks).toHaveLength(1);
    useDocumentStore.getState().addBookmark('BAB I Pendahuluan', 'vp_v260_1');
    useDocumentStore.getState().addBookmark('BAB II Pembahasan', 'vp_v260_2');
    expect(useDocumentStore.getState().customBookmarks).toHaveLength(3);

    const bab2Id = useDocumentStore.getState().customBookmarks[2].id;
    useDocumentStore.getState().moveBookmark(bab2Id, -1);
    expect(useDocumentStore.getState().customBookmarks[1].title).toBe('BAB II Pembahasan');

    useDocumentStore.getState().updateBookmark(bab2Id, { title: 'BAB II Analisis TKDN' });
    expect(useDocumentStore.getState().customBookmarks[1].title).toBe('BAB II Analisis TKDN');

    // Uji ekspor /Outlines ke PDF bytes
    const exportedBytes = await exportVirtualDocumentToPdfBytes(
      useDocumentStore.getState().pages,
      useDocumentStore.getState().sources,
      {
        bookmarks: useDocumentStore.getState().customBookmarks,
      }
    );

    const reloaded = await PDFDocument.load(exportedBytes);
    const outlinesDict = reloaded.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict);
    expect(outlinesDict).toBeDefined();
    const countNum = outlinesDict?.lookupMaybe(PDFName.of('Count'), PDFNumber);
    expect(countNum?.asNumber()).toBe(3);

    const firstItem = outlinesDict?.lookupMaybe(PDFName.of('First'), PDFDict);
    const firstTitle = firstItem?.lookupMaybe(PDFName.of('Title'), PDFHexString);
    expect(firstTitle?.decodeText()).toBe('Sampul Laporan');

    // Uji Auto-Restore Viewport State pada tab
    useDocumentStore.getState().restoreTabViewportState('D:\\Dokumen\\Laporan-Tahunan.pdf', {
      activePageIndex: 2,
      zoom: 1.45,
      fitMode: 'custom',
    });
    expect(useDocumentStore.getState().activePageId).toBe('vp_v260_2');
    expect(useDocumentStore.getState().zoom).toBe(1.45);
    expect(useDocumentStore.getState().fitMode).toBe('custom');

    // Bersihkan tab uji
    const tid = useDocumentStore.getState().activeTabId;
    if (tid) useDocumentStore.getState().closeTab(tid);
  });
});
