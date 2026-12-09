import { describe, expect, it } from 'vitest';
import {
  buildPageIndexFromRawTokens,
  foldOcrLookalikes,
  searchWithinPageIndex,
} from '@/lib/smartSearch';
import { parseTesseractTsvWords } from '../../electron/ocrService';

describe('smartSearch visual word boxes, OCR TSV parsing, and fuzzy scan matching', () => {
  it('parses level-5 word bounding boxes and hierarchy from Tesseract TSV while filtering border noise', () => {
    const sampleTsv = [
      'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
      '1\t1\t0\t0\t0\t0\t0\t0\t1000\t1400\t-1\t',
      '5\t1\t1\t1\t1\t1\t120\t200\t180\t36\t95.2\tFAKTUR',
      '5\t1\t1\t1\t1\t2\t320\t200\t240\t36\t92.8\tPEMBAYARAN',
      '5\t1\t2\t1\t1\t1\t4\t10\t4\t900\t14.0\t|',
      '5\t1\t2\t1\t1\t2\t500\t1380\t40\t8\t9.5\t~~~',
    ].join('\n');

    const words = parseTesseractTsvWords(sampleTsv);
    expect(words).toHaveLength(2);
    expect(words[0]).toEqual({
      text: 'FAKTUR',
      confidence: 95.2,
      left: 120,
      top: 200,
      width: 180,
      height: 36,
      blockNum: 1,
      parNum: 1,
      lineNum: 1,
      wordNum: 1,
    });
    expect(words[1].text).toBe('PEMBAYARAN');
  });

  it('matches multi-word phrases across OCR tokens and merges same-line highlight boxes', () => {
    const idx = buildPageIndexFromRawTokens(
      [
        {
          text: 'Kontrak',
          box: { x: 0.1, y: 0.2, width: 0.12, height: 0.03 },
          sourceKind: 'ocr',
        },
        {
          text: 'Kerjasama',
          box: { x: 0.23, y: 0.2, width: 0.15, height: 0.03 },
          sourceKind: 'ocr',
        },
        {
          text: 'Tahunan',
          box: { x: 0.39, y: 0.2, width: 0.13, height: 0.03 },
          sourceKind: 'ocr',
        },
      ],
      true
    );

    const hits = searchWithinPageIndex(idx, 'page_1', 1, 'Kontrak Kerjasama', {
      caseSensitive: false,
      wholeWord: false,
      fuzzy: false,
    });

    expect(hits).toHaveLength(1);
    expect(hits[0].sourceKind).toBe('ocr');
    expect(hits[0].boxes).toHaveLength(1);
    expect(hits[0].boxes[0].x).toBeCloseTo(0.1, 4);
    expect(hits[0].boxes[0].width).toBeCloseTo(0.28, 3);
  });

  it('supports scan-tolerant fuzzy OCR matching (e.g. Kw1tans1 / Pembayar4n) and whole-word / case filters', () => {
    expect(foldOcrLookalikes('Kw1tans1')).toBe(foldOcrLookalikes('Kwitansi'));

    const idx = buildPageIndexFromRawTokens(
      [
        {
          text: 'Kw1tans1',
          box: { x: 0.15, y: 0.3, width: 0.14, height: 0.03 },
          sourceKind: 'ocr',
        },
        {
          text: 'Pembayarxn',
          box: { x: 0.31, y: 0.3, width: 0.18, height: 0.03 },
          sourceKind: 'ocr',
        },
      ],
      true
    );

    const fuzzyHits1 = searchWithinPageIndex(idx, 'p1', 1, 'Kwitansi', {
      caseSensitive: false,
      wholeWord: false,
      fuzzy: true,
    });
    expect(fuzzyHits1).toHaveLength(1);
    expect(fuzzyHits1[0].isFuzzy).toBe(true);
    expect(fuzzyHits1[0].matchedText).toBe('Kw1tans1');

    const fuzzyHits2 = searchWithinPageIndex(idx, 'p1', 1, 'Pembayaran', {
      caseSensitive: false,
      wholeWord: false,
      fuzzy: true,
    });
    expect(fuzzyHits2).toHaveLength(1);
    expect(fuzzyHits2[0].isFuzzy).toBe(true);

    // Jika fuzzy dimatikan, tidak cocok
    const strictHits = searchWithinPageIndex(idx, 'p1', 1, 'Kwitansi', {
      caseSensitive: false,
      wholeWord: false,
      fuzzy: false,
    });
    expect(strictHits).toHaveLength(0);
  });
});
