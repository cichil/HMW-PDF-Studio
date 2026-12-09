import { describe, expect, it } from 'vitest';
import {
  groupOcrTokensIntoSelectableLines,
  mergeSelectionClientRectsToNormalizedBoxes,
} from '@/lib/textSelectionUtils';
import { useDocumentStore } from '@/store/useDocumentStore';

describe('Text Selection & Copy Utilities', () => {
  it('groups unordered OCR word boxes into top-to-bottom, left-to-right reading lines', () => {
    const tokens = [
      { text: 'Studios', box: { x: 0.25, y: 0.12, width: 0.12, height: 0.022 } },
      { text: 'Baris', box: { x: 0.1, y: 0.2, width: 0.09, height: 0.022 } },
      { text: 'HMW', box: { x: 0.1, y: 0.121, width: 0.1, height: 0.022 } },
      { text: 'Kedua', box: { x: 0.21, y: 0.199, width: 0.11, height: 0.022 } },
    ];

    const lines = groupOcrTokensIntoSelectableLines(tokens);
    expect(lines).toHaveLength(2);
    expect(lines[0].words.map((w) => w.text)).toEqual(['HMW', 'Studios']);
    expect(lines[1].words.map((w) => w.text)).toEqual(['Baris', 'Kedua']);
  });

  it('merges same-line DOM selection ClientRects into clean normalized page boxes', () => {
    const pageRect = { left: 100, top: 50, width: 600, height: 800 };
    const rects = [
      // Dua span berdampingan di baris pertama
      { left: 160, top: 130, width: 90, height: 18 },
      { left: 254, top: 131, width: 110, height: 18 },
      // Satu span di baris kedua
      { left: 160, top: 162, width: 200, height: 18 },
      // Rect mikro noise (<1.5px) harus diabaikan
      { left: 160, top: 130, width: 0.5, height: 18 },
    ];

    const merged = mergeSelectionClientRectsToNormalizedBoxes(rects, pageRect);
    expect(merged).toHaveLength(2);
    expect(merged[0].x).toBeCloseTo(0.1, 3);
    expect(merged[0].width).toBeCloseTo((364 - 160) / 600, 3);
    expect(merged[1].y).toBeCloseTo((162 - 50) / 800, 3);
  });

  it('adds multi-line selection annotations atomically via addAnnotationsBatch for single-step Undo', () => {
    const store = useDocumentStore.getState();
    store.openNewDocument(
      {
        id: 'src_sel_test',
        fileName: 'tes-seleksi.pdf',
        bytes: new Uint8Array([1, 2, 3]),
        pageCount: 1,
        outline: [],
      },
      [
        {
          id: 'p_sel_1',
          sourceDocId: 'src_sel_test',
          sourcePageIndex: 0,
          baseRotation: 0,
          addedRotation: 0,
          widthPt: 595,
          heightPt: 842,
          cropXPt: 0,
          cropYPt: 0,
          annotations: [],
          formValues: {},
        },
      ]
    );

    useDocumentStore.getState().addAnnotationsBatch(
      'p_sel_1',
      [
        {
          id: 'hl_1',
          type: 'highlight',
          x: 0.1,
          y: 0.2,
          width: 0.5,
          height: 0.025,
          orientation: 0,
          color: '#facc15',
          opacity: 0.4,
        },
        {
          id: 'hl_2',
          type: 'highlight',
          x: 0.1,
          y: 0.24,
          width: 0.4,
          height: 0.025,
          orientation: 0,
          color: '#facc15',
          opacity: 0.4,
        },
      ],
      'Stabilo Teks Terpilih'
    );

    expect(useDocumentStore.getState().pages[0].annotations).toHaveLength(2);
    useDocumentStore.getState().undo();
    expect(useDocumentStore.getState().pages[0].annotations).toHaveLength(0);
  });
});
