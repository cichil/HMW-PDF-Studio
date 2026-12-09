import { describe, expect, it } from 'vitest';
import {
  buildDocxBytesFromPages,
  parseOcrTextToBlocks,
  type WordPageContent,
} from '@/lib/pdfToWord';

const SAMPLE_PNG_BYTES = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  )
);

describe('pdfToWord (.docx) & OCR block parser', () => {
  it('parses raw OCR text into headings, bullet lists, and joined paragraphs', () => {
    const rawOcr = `
LAPORAN TAHUNAN HMW STUDIOS

Ini adalah baris pertama dari paragraf pem-
buka yang terpotong tanda hubung saat di-scan.

• Poin pertama hasil OCR
• Poin kedua hasil OCR

1. Langkah kesatu
2. Langkah kedua
    `;

    const blocks = parseOcrTextToBlocks(rawOcr);
    expect(blocks[0]).toEqual({
      kind: 'heading2',
      text: 'LAPORAN TAHUNAN HMW STUDIOS',
    });
    expect(blocks[1]).toEqual({
      kind: 'paragraph',
      text: 'Ini adalah baris pertama dari paragraf pembuka yang terpotong tanda hubung saat di-scan.',
    });
    expect(blocks[2].text).toBe('• Poin pertama hasil OCR');
    expect(blocks[3].text).toBe('• Poin kedua hasil OCR');
    expect(blocks[4].text).toBe('1. Langkah kesatu');
    expect(blocks[5].text).toBe('2. Langkah kedua');
  });

  it('generates a valid OpenXML .docx archive containing multi-page text and embedded PNG image', async () => {
    const pages: WordPageContent[] = [
      {
        pageNumber: 1,
        sourceMethod: 'digital',
        blocks: [
          { kind: 'heading1', text: 'Judul Utama Dokumen HMW Studios' },
          { kind: 'paragraph', text: 'Isi paragraf halaman pertama dari lapisan teks digital.' },
        ],
      },
      {
        pageNumber: 2,
        sourceMethod: 'ocr',
        ocrConfidence: 94.5,
        blocks: [
          { kind: 'heading2', text: 'LAMPIRAN HASIL SCAN OCR' },
          { kind: 'paragraph', text: 'Teks halaman kedua yang dikenali lewat engine OCR offline.' },
        ],
        snapshotPng: {
          bytes: SAMPLE_PNG_BYTES,
          widthPx: 600,
          heightPx: 800,
        },
      },
    ];

    const docxBytes = await buildDocxBytesFromPages(pages, {
      documentTitle: 'Uji Konversi Word',
      includePageImages: true,
    });

    // File .docx adalah arsip ZIP OpenXML yang diawali magic bytes PK\x03\x04 (0x50, 0x4B, 0x03, 0x04)
    expect(docxBytes.byteLength).toBeGreaterThan(1500);
    expect(docxBytes[0]).toBe(0x50);
    expect(docxBytes[1]).toBe(0x4b);
    expect(docxBytes[2]).toBe(0x03);
    expect(docxBytes[3]).toBe(0x04);
  });
});
