import { describe, expect, it } from 'vitest';
import {
  computeOptimalOcrRenderScale,
  estimateSkewAngleDeg,
  mapBoxFromDeskewedToOriginal,
  preprocessRgbaBufferForOcr,
} from '@/lib/ocrImagePreprocess';
import {
  cleanOcrLineText,
  joinWrappedLinesSmart,
  reconstructWordLayoutFromTokens,
  type SpatialWordToken,
  type WordTableElement,
} from '@/lib/wordLayoutBuilder';
import { buildDocxBytesFromPages } from '@/lib/pdfToWord';

describe('300 DPI OCR Image Preprocessing & Auto-Deskew', () => {
  it('computes full 300 DPI render scale for standard A4 pages and caps oversized sheets safely', () => {
    const a4 = computeOptimalOcrRenderScale(595.28, 841.89, 300);
    expect(a4.effectiveDpi).toBe(300);
    expect(a4.scale).toBeCloseTo(300 / 72, 2);

    const poster = computeOptimalOcrRenderScale(2400, 3400, 300, 3550);
    expect(poster.scale * 3400).toBeLessThanOrEqual(3551);
  });

  it('flattens shadowed paper gradients & black scanner edges to pure white while sharpening dark ink', () => {
    const width = 240;
    const height = 180;
    const rgba = new Uint8ClampedArray(width * height * 4);

    // Isi latar kertas berbayang gelap di kiri (lum 135) hingga terang di kanan (lum 215)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bg = Math.round(135 + (x / width) * 80);
        const idx = (y * width + x) * 4;
        rgba[idx] = bg;
        rgba[idx + 1] = bg - 5; // sedikit kekuningan
        rgba[idx + 2] = bg - 15;
        rgba[idx + 3] = 255;
      }
    }

    // Tambahkan bingkai hitam scanner di tepi paling kiri (x = 0..1)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < 2; x++) {
        const idx = (y * width + x) * 4;
        rgba[idx] = 15;
        rgba[idx + 1] = 15;
        rgba[idx + 2] = 15;
      }
    }

    // Gambar huruf/garis tinta pudar (lum 52) di area berbayang (x = 50..70, y = 80..84)
    for (let y = 80; y <= 84; y++) {
      for (let x = 50; x <= 70; x++) {
        const idx = (y * width + x) * 4;
        rgba[idx] = 52;
        rgba[idx + 1] = 52;
        rgba[idx + 2] = 52;
      }
    }

    preprocessRgbaBufferForOcr(rgba, width, height, 'auto-enhance');

    // Bingkai tepi scanner harus bersih menjadi putih (255)
    expect(rgba[(90 * width + 0) * 4]).toBe(255);
    // Area kertas berbayang (x = 40, y = 40) harus rata menjadi putih bersih (>= 250)
    expect(rgba[(40 * width + 40) * 4]).toBeGreaterThanOrEqual(250);
    // Tinta di tengah garis (x = 60, y = 82) harus menjadi hitam tajam (<= 45)
    expect(rgba[(82 * width + 60) * 4]).toBeLessThanOrEqual(45);
  });

  it('detects document skew angle on tilted text rows and maps bounding boxes back accurately', () => {
    const width = 480;
    const height = 600;
    const gray = new Uint8Array(width * height).fill(245);
    const trueSkewDeg = 2.5;
    const tanSkew = Math.tan((trueSkewDeg * Math.PI) / 180);

    // Buat 12 baris teks horizontal sintetis yang miring +2.5 derajat
    for (let row = 0; row < 12; row++) {
      const baseY = 100 + row * 34;
      for (let x = 70; x < 410; x++) {
        // Putus-putus menyerupai kata
        if (x % 28 >= 23) continue;
        const shiftedY = Math.round(baseY + (x - width * 0.5) * tanSkew);
        for (let dy = 0; dy < 5; dy++) {
          const yy = shiftedY + dy;
          if (yy >= 0 && yy < height) {
            gray[yy * width + x] = 25;
          }
        }
      }
    }

    const detected = estimateSkewAngleDeg(gray, width, height);
    expect(detected).toBeGreaterThan(1.9);
    expect(detected).toBeLessThan(3.1);

    const sampleBox = { x: 0.25, y: 0.3, width: 0.12, height: 0.025 };
    const unrotated = mapBoxFromDeskewedToOriginal(sampleBox, width, height, detected);
    const roundTrip = mapBoxFromDeskewedToOriginal(unrotated, width, height, -detected);
    expect(roundTrip.x).toBeCloseTo(sampleBox.x, 3);
    expect(roundTrip.y).toBeCloseTo(sampleBox.y, 3);
  });
});

describe('2D Spatial Word Layout & Table Reconstruction', () => {
  it('cleans Indonesian OCR character glitches and preserves Indonesian reduplication hyphens', () => {
    expect(cleanOcrLineText('|ndonesia memberikan pe|ayanan D|REKTUR , terbaik .')).toBe(
      'Indonesia memberikan pelayanan DIREKTUR, terbaik.'
    );

    // Kata ulang bahasa Indonesia wajib mempertahankan tanda hubung "-"
    expect(joinWrappedLinesSmart('Sesuai ketentuan undang-', 'undang yang berlaku')).toBe(
      'Sesuai ketentuan undang-undang yang berlaku'
    );
    expect(joinWrappedLinesSmart('Para pihak masing-', 'masing bertanggung jawab')).toBe(
      'Para pihak masing-masing bertanggung jawab'
    );

    // Pemenggalan suku kata biasa harus menyatu tanpa tanda hubung
    expect(joinWrappedLinesSmart('Berdasarkan per-', 'aturan pemerintah')).toBe(
      'Berdasarkan peraturan pemerintah'
    );
  });

  it('reconstructs centered Kop Surat, Label:Value form grid, and multi-column invoice table into .docx', async () => {
    const tokens: SpatialWordToken[] = [
      // Kop Surat Tengah (2 baris terpisah, tidak boleh digabung)
      { text: 'PT HMW STUDIOS INDONESIA', x: 0.28, y: 0.06, width: 0.44, height: 0.024, fontSizePt: 16, bold: true },
      { text: 'FAKTUR PENJUALAN RESMI', x: 0.33, y: 0.095, width: 0.34, height: 0.018, fontSizePt: 13, bold: true },

      // Blok Formulir Label : Nilai (2 baris -> Tabel tanpa border)
      { text: 'Nomor', x: 0.1, y: 0.16, width: 0.09, height: 0.015, fontSizePt: 11 },
      { text: ':', x: 0.24, y: 0.16, width: 0.01, height: 0.015, fontSizePt: 11 },
      { text: 'INV/2026/12/089', x: 0.27, y: 0.16, width: 0.2, height: 0.015, fontSizePt: 11 },

      { text: 'Pelanggan', x: 0.1, y: 0.185, width: 0.11, height: 0.015, fontSizePt: 11 },
      { text: ':', x: 0.24, y: 0.185, width: 0.01, height: 0.015, fontSizePt: 11 },
      { text: 'PT Nusantara Digital', x: 0.27, y: 0.185, width: 0.24, height: 0.015, fontSizePt: 11 },

      // Tabel Data Faktur 4 Kolom (Header + 2 Baris Item -> Tabel dengan border grid)
      { text: 'No', x: 0.1, y: 0.26, width: 0.04, height: 0.016, fontSizePt: 11, bold: true },
      { text: 'Deskripsi Layanan', x: 0.18, y: 0.26, width: 0.25, height: 0.016, fontSizePt: 11, bold: true },
      { text: 'Qty', x: 0.56, y: 0.26, width: 0.05, height: 0.016, fontSizePt: 11, bold: true },
      { text: 'Subtotal', x: 0.72, y: 0.26, width: 0.14, height: 0.016, fontSizePt: 11, bold: true },

      { text: '1', x: 0.1, y: 0.29, width: 0.02, height: 0.015, fontSizePt: 11 },
      { text: 'Lisensi HMW PDF Studio Enterprise', x: 0.18, y: 0.29, width: 0.31, height: 0.015, fontSizePt: 11 },
      { text: '10', x: 0.56, y: 0.29, width: 0.04, height: 0.015, fontSizePt: 11 },
      { text: 'Rp 15.000.000', x: 0.72, y: 0.29, width: 0.16, height: 0.015, fontSizePt: 11 },

      { text: '2', x: 0.1, y: 0.32, width: 0.02, height: 0.015, fontSizePt: 11 },
      { text: 'Dukungan Teknis Tahunan', x: 0.18, y: 0.32, width: 0.26, height: 0.015, fontSizePt: 11 },
      { text: '1', x: 0.56, y: 0.32, width: 0.03, height: 0.015, fontSizePt: 11 },
      { text: 'Rp 3.500.000', x: 0.72, y: 0.32, width: 0.16, height: 0.015, fontSizePt: 11 },
    ];

    const elements = reconstructWordLayoutFromTokens(tokens, { preserveLayout: true });

    // 2 judul tengah terpisah + 1 tabel form tanpa garis + 1 tabel data bergaris
    const paragraphs = elements.filter((e) => e.type === 'paragraph');
    const tables = elements.filter((e): e is WordTableElement => e.type === 'table');

    expect(paragraphs.length).toBe(2);
    expect(paragraphs[0].alignment).toBe('center');
    expect(paragraphs[0].text).toBe('PT HMW STUDIOS INDONESIA');
    expect(paragraphs[1].alignment).toBe('center');
    expect(paragraphs[1].text).toBe('FAKTUR PENJUALAN RESMI');

    expect(tables.length).toBe(2);
    expect(tables[0].borderStyle).toBe('none');
    expect(tables[0].rows).toHaveLength(2);
    expect(tables[0].rows[0][0].text).toBe('Nomor');

    expect(tables[1].borderStyle).toBe('grid');
    expect(tables[1].hasHeaderRow).toBe(true);
    expect(tables[1].rows).toHaveLength(3);
    expect(tables[1].rows[1][3].text).toBe('Rp 15.000.000');
    expect(tables[1].rows[1][3].alignment).toBe('right');

    // Pastikan pembuatan file .docx dengan tabel kaya berhasil valid
    const docxBytes = await buildDocxBytesFromPages([
      {
        pageNumber: 1,
        sourceMethod: 'ocr',
        ocrConfidence: 96.4,
        blocks: [],
        elements,
      },
    ]);
    expect(docxBytes[0]).toBe(0x50);
    expect(docxBytes[1]).toBe(0x4b);
    expect(docxBytes.byteLength).toBeGreaterThan(2200);
  });
});
