import { describe, expect, it } from 'vitest';
import { EncryptedPDFError, PDFDocument } from '@cantoo/pdf-lib';
import {
  exportVirtualDocumentToPdfBytes,
  parsePageRanges,
  splitDocumentEveryNPages,
} from '@/lib/pdfExporter';
import type { LoadedSourcePdf, VirtualPage } from '@/types/pdf';

// Valid 1x1 transparent PNG data URL untuk pengujian tanda tangan/gambar
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function createSamplePdfWithForm(): Promise<{
  source: LoadedSourcePdf;
  pages: VirtualPage[];
}> {
  const doc = await PDFDocument.create();
  const p1 = doc.addPage([600, 800]);
  doc.addPage([600, 800]);
  doc.addPage([600, 800]);

  const form = doc.getForm();
  const nameField = form.createTextField('nama_lengkap');
  nameField.setText('Awal');
  nameField.addToPage(p1, { x: 50, y: 700, width: 200, height: 24 });

  const agreeBox = form.createCheckBox('setuju');
  agreeBox.addToPage(p1, { x: 50, y: 650, width: 18, height: 18 });

  const bytes = await doc.save();
  const source: LoadedSourcePdf = {
    id: 'src_a',
    fileName: 'FormulirA.pdf',
    bytes,
    pageCount: 3,
    outline: [],
  };

  const pages: VirtualPage[] = [0, 1, 2].map((idx): VirtualPage => ({
    id: `pa_${idx}`,
    sourceDocId: 'src_a',
    sourcePageIndex: idx,
    baseRotation: 0,
    addedRotation: 0,
    widthPt: 600,
    heightPt: 800,
    cropXPt: 0,
    cropYPt: 0,
    annotations: [],
    formValues:
      idx === 0
        ? { nama_lengkap: 'Awal', setuju: false }
        : ({} as Record<string, string | boolean>),
  }));

  return { source, pages };
}

async function createSecondPdf(): Promise<{
  source: LoadedSourcePdf;
  pages: VirtualPage[];
}> {
  const doc = await PDFDocument.create();
  doc.addPage([842, 595]);
  doc.addPage([842, 595]);
  const bytes = await doc.save();

  const source: LoadedSourcePdf = {
    id: 'src_b',
    fileName: 'LampiranB.pdf',
    bytes,
    pageCount: 2,
    outline: [],
  };

  const pages: VirtualPage[] = [0, 1].map((idx) => ({
    id: `pb_${idx}`,
    sourceDocId: 'src_b',
    sourcePageIndex: idx,
    baseRotation: 0,
    addedRotation: 0,
    widthPt: 842,
    heightPt: 595,
    cropXPt: 0,
    cropYPt: 0,
    annotations: [],
    formValues: {},
  }));

  return { source, pages };
}

describe('pdfExporter end-to-end operations (rotate, delete, edit, form, merge, split)', () => {
  it('saves single PDF with deleted page, rotated page, filled AcroForm, and all 5 annotation types', async () => {
    const { source, pages } = await createSamplePdfWithForm();
    const sources = new Map([[source.id, source]]);

    // Hapus halaman ke-2 (index 1), putar halaman ke-3 +90°, isi form & tambah semua jenis anotasi di halaman 1 & 3
    const p1: VirtualPage = {
      ...pages[0],
      formValues: {
        nama_lengkap: 'Budi “Santoso” — Disetujui',
        setuju: true,
      },
      annotations: [
        {
          id: 'w1',
          type: 'whiteout',
          x: 0.1,
          y: 0.1,
          width: 0.2,
          height: 0.05,
          orientation: 0,
          color: '#ffffff',
          opacity: 1,
        },
        {
          id: 'h1',
          type: 'highlight',
          x: 0.1,
          y: 0.2,
          width: 0.4,
          height: 0.04,
          orientation: 0,
          color: '#fde047',
          opacity: 0.4,
        },
        {
          id: 't1',
          type: 'text',
          x: 0.12,
          y: 0.11,
          width: 0.3,
          height: 0.08,
          orientation: 0,
          text: 'Baris 1 “Kutipan”\nBaris 2',
          fontSizePt: 14,
          fontFamily: 'Helvetica',
          bold: true,
          italic: false,
          color: '#111827',
          backgroundColor: '#fef9c3',
        },
        {
          id: 'd1',
          type: 'draw',
          x: 0.2,
          y: 0.3,
          width: 0.2,
          height: 0.2,
          orientation: 0,
          points: [
            { x: 0.2, y: 0.3 },
            { x: 0.3, y: 0.4 },
            { x: 0.4, y: 0.5 },
          ],
          color: '#dc2626',
          strokeWidthPt: 2.5,
          opacity: 1,
        },
      ],
    };

    const p3Rotated: VirtualPage = {
      ...pages[2],
      addedRotation: 90,
      annotations: [
        {
          id: 'sig1',
          type: 'image',
          x: 0.6,
          y: 0.75,
          width: 0.25,
          height: 0.1,
          orientation: 0,
          dataUrl: TINY_PNG_DATA_URL,
          mimeType: 'image/png',
          isSignature: true,
          opacity: 1,
        },
      ],
    };

    const outBytes = await exportVirtualDocumentToPdfBytes([p1, p3Rotated], sources, {
      flattenForms: false,
    });

    const reloaded = await PDFDocument.load(outBytes);
    expect(reloaded.getPageCount()).toBe(2);
    expect(reloaded.getPage(0).getRotation().angle).toBe(0);
    expect(reloaded.getPage(1).getRotation().angle).toBe(90);

    // Katalog AcroForm tetap utuh & berisi nilai yang diisi
    const reloadedForm = reloaded.getForm();
    expect(reloadedForm.getTextField('nama_lengkap').getText()).toBe(
      'Budi "Santoso" - Disetujui'
    );
    expect(reloadedForm.getCheckBox('setuju').isChecked()).toBe(true);
  });

  it('merges two distinct PDFs, reorders pages, rotates, and flattens forms cleanly', async () => {
    const docA = await createSamplePdfWithForm();
    const docB = await createSecondPdf();
    const sources = new Map([
      [docA.source.id, docA.source],
      [docB.source.id, docB.source],
    ]);

    // Urutan baru: B[1] (diputar 180°), A[0], B[0]
    const mergedPages: VirtualPage[] = [
      { ...docB.pages[1], addedRotation: 180 },
      {
        ...docA.pages[0],
        formValues: { nama_lengkap: 'Merged User', setuju: true },
      },
      docB.pages[0],
    ];

    const outBytes = await exportVirtualDocumentToPdfBytes(mergedPages, sources, {
      flattenForms: true,
    });

    const reloaded = await PDFDocument.load(outBytes);
    expect(reloaded.getPageCount()).toBe(3);
    expect(reloaded.getPage(0).getSize()).toEqual({ width: 842, height: 595 });
    expect(reloaded.getPage(0).getRotation().angle).toBe(180);
    expect(reloaded.getPage(1).getSize()).toEqual({ width: 600, height: 800 });
    expect(reloaded.getPage(2).getSize()).toEqual({ width: 842, height: 595 });
  });

  it('parses custom page ranges and splits documents every N pages', async () => {
    expect(parsePageRanges('1-3, 5, 2', 5)).toEqual([0, 1, 2, 4]);
    expect(parsePageRanges('4-2', 5)).toEqual([3, 2, 1]);
    expect(() => parsePageRanges('1-8', 5)).toThrow();
    expect(() => parsePageRanges('abc', 5)).toThrow();

    const docA = await createSamplePdfWithForm();
    const docB = await createSecondPdf();
    const sources = new Map([
      [docA.source.id, docA.source],
      [docB.source.id, docB.source],
    ]);
    const allFive = [...docA.pages, ...docB.pages];

    const chunks = await splitDocumentEveryNPages({
      pages: allFive,
      sources,
      chunkSize: 2,
      baseFileName: 'Laporan.pdf',
    });

    expect(chunks).toHaveLength(3);
    expect(chunks[0].fileName).toBe('Laporan_hal-1-2.pdf');
    expect(chunks[2].fileName).toBe('Laporan_hal-5.pdf');

    const c0 = await PDFDocument.load(chunks[0].bytes);
    const c2 = await PDFDocument.load(chunks[2].bytes);
    expect(c0.getPageCount()).toBe(2);
    expect(c2.getPageCount()).toBe(1);
  });

  it('encrypts PDF with AES-256 password, blocks wrong password, opens with right password, and supports unlocking', async () => {
    const { source, pages } = await createSamplePdfWithForm();
    const sources = new Map([[source.id, source]]);

    // 1. Kunci dokumen dengan password AES-256
    const lockedBytes = await exportVirtualDocumentToPdfBytes(pages, sources, {
      security: {
        enabled: true,
        userPassword: 'rahasia-hmw-2026',
        ownerPassword: 'master-owner-hmw',
        algorithm: 'AES-256',
        allowPrinting: 'highResolution',
        allowCopying: false,
        allowModifying: false,
        allowAnnotatingAndForms: true,
      },
    });

    // Tanpa password harus ditolak
    await expect(PDFDocument.load(lockedBytes)).rejects.toThrow(EncryptedPDFError);

    // Password salah harus ditolak
    await expect(
      PDFDocument.load(lockedBytes, { password: 'password-salah' })
    ).rejects.toThrow(/Password incorrect/i);

    // Password benar berhasil dibuka
    const openedWithPass = await PDFDocument.load(lockedBytes, {
      password: 'rahasia-hmw-2026',
    });
    expect(openedWithPass.getPageCount()).toBe(3);

    // 2. Simulasikan membuka source ber-password, memutar halaman 1 (+90°), lalu menghapus kunci password (unlock)
    const encryptedSource: LoadedSourcePdf = {
      id: 'src_locked',
      fileName: 'Kontrak-Terkunci.pdf',
      bytes: lockedBytes,
      pageCount: 3,
      outline: [],
      isEncryptedSource: true,
      openPassword: 'rahasia-hmw-2026',
    };
    const lockedPages: VirtualPage[] = [0, 1, 2].map((idx) => ({
      ...pages[idx],
      sourceDocId: 'src_locked',
      addedRotation: idx === 0 ? 90 : 0,
    }));

    const unlockedBytes = await exportVirtualDocumentToPdfBytes(
      lockedPages,
      new Map([['src_locked', encryptedSource]]),
      {
        security: {
          enabled: false,
          userPassword: '',
          ownerPassword: '',
          algorithm: 'AES-256',
          allowPrinting: 'highResolution',
          allowCopying: true,
          allowModifying: true,
          allowAnnotatingAndForms: true,
        },
      }
    );

    // File hasil unlock sekarang harus bisa dibuka langsung TANPA password
    const openedUnlocked = await PDFDocument.load(unlockedBytes);
    expect(openedUnlocked.getPageCount()).toBe(3);
    expect(openedUnlocked.getPage(0).getRotation().angle).toBe(90);
  });
});
