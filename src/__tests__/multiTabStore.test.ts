import { beforeEach, describe, expect, it } from 'vitest';
import { useDocumentStore } from '@/store/useDocumentStore';
import type { LoadedSourcePdf, VirtualPage } from '@/types/pdf';

function makeMockDoc(name: string, pageCount: number, filePath?: string): {
  source: LoadedSourcePdf;
  pages: VirtualPage[];
} {
  const srcId = `src_${name}`;
  const source: LoadedSourcePdf = {
    id: srcId,
    fileName: name,
    filePath,
    bytes: new Uint8Array([1, 2, 3]),
    pageCount,
    outline: [],
  };
  const pages: VirtualPage[] = Array.from({ length: pageCount }, (_, i) => ({
    id: `${srcId}_p${i}`,
    sourceDocId: srcId,
    sourcePageIndex: i,
    baseRotation: 0,
    addedRotation: 0,
    widthPt: 595,
    heightPt: 842,
    cropXPt: 0,
    cropYPt: 0,
    annotations: [],
    formValues: {},
  }));
  return { source, pages };
}

describe('multi-tab document store isolation & navigation', () => {
  beforeEach(() => {
    const s = useDocumentStore.getState();
    for (const tab of [...s.tabs]) {
      useDocumentStore.getState().closeTab(tab.id);
    }
  });

  it('opens multiple PDF documents simultaneously as independent tabs and isolates edits + undo', () => {
    const doc1 = makeMockDoc('Kontrak.pdf', 3, 'D:\\Docs\\Kontrak.pdf');
    const doc2 = makeMockDoc('Invoice.pdf', 2, 'D:\\Docs\\Invoice.pdf');
    const doc3 = makeMockDoc('Lampiran.pdf', 4, 'D:\\Docs\\Lampiran.pdf');

    useDocumentStore.getState().openDocumentsInTabs([doc1, doc2, doc3]);

    let state = useDocumentStore.getState();
    expect(state.tabs).toHaveLength(3);
    expect(state.documentName).toBe('Lampiran.pdf');
    expect(state.pages).toHaveLength(4);
    expect(state.theme).toBe('light');

    const tab1Id = state.tabs[0].id;
    const tab2Id = state.tabs[1].id;

    // Pindah ke Tab 1 (Kontrak.pdf), putar halaman pertama +90°
    state.switchTab(tab1Id);
    state = useDocumentStore.getState();
    expect(state.documentName).toBe('Kontrak.pdf');
    expect(state.pages).toHaveLength(3);

    state.rotatePages([state.pages[0].id], 90);
    state = useDocumentStore.getState();
    expect(state.isDirty).toBe(true);
    expect(state.pages[0].addedRotation).toBe(90);

    // Pindah ke Tab 2 (Invoice.pdf): harus tetap bersih (isDirty = false) & tidak terpengaruh
    state.switchTab(tab2Id);
    state = useDocumentStore.getState();
    expect(state.documentName).toBe('Invoice.pdf');
    expect(state.isDirty).toBe(false);
    expect(state.pages).toHaveLength(2);
    expect(state.pages[0].addedRotation).toBe(0);
    expect(state.past).toHaveLength(0);

    // Kembali ke Tab 1: rotasi & riwayat Undo Tab 1 tetap terjaga utuh
    state.switchTab(tab1Id);
    state = useDocumentStore.getState();
    expect(state.documentName).toBe('Kontrak.pdf');
    expect(state.isDirty).toBe(true);
    expect(state.pages[0].addedRotation).toBe(90);

    state.undo();
    state = useDocumentStore.getState();
    expect(state.pages[0].addedRotation).toBe(0);
  });

  it('cycles tabs with stepTab, deduplicates same filePath, and closes tabs cleanly', () => {
    const doc1 = makeMockDoc('Satu.pdf', 1, 'D:\\Satu.pdf');
    const doc2 = makeMockDoc('Dua.pdf', 2, 'D:\\Dua.pdf');

    useDocumentStore.getState().openDocumentsInTabs([doc1, doc2]);
    expect(useDocumentStore.getState().documentName).toBe('Dua.pdf');

    // Membuka lagi path yang sama hanya memfokuskan tab yang sudah ada tanpa menggandakan tab
    const doc1Again = makeMockDoc('Satu.pdf', 1, 'D:\\Satu.pdf');
    useDocumentStore.getState().openDocumentsInTabs([doc1Again]);
    expect(useDocumentStore.getState().tabs).toHaveLength(2);
    expect(useDocumentStore.getState().documentName).toBe('Satu.pdf');

    // Navigasi tab berikutnya
    useDocumentStore.getState().stepTab(1);
    expect(useDocumentStore.getState().documentName).toBe('Dua.pdf');

    // Tutup tab aktif -> otomatis pindah ke tab yang tersisa
    const activeId = useDocumentStore.getState().activeTabId!;
    useDocumentStore.getState().closeTab(activeId);
    expect(useDocumentStore.getState().tabs).toHaveLength(1);
    expect(useDocumentStore.getState().documentName).toBe('Satu.pdf');

    // Tutup tab terakhir -> kembali ke layar kosong (Welcome Screen)
    useDocumentStore.getState().closeTab(useDocumentStore.getState().activeTabId!);
    expect(useDocumentStore.getState().tabs).toHaveLength(0);
    expect(useDocumentStore.getState().pages).toHaveLength(0);
  });

  it('tracks labeled Indonesian edit timeline and jumps backward/forward to any step', () => {
    const doc = makeMockDoc('Proposal.pdf', 3, 'D:\\Proposal.pdf');
    useDocumentStore.getState().openDocumentsInTabs([doc]);

    let s = useDocumentStore.getState();
    expect(s.currentActionLabel).toBe('Buka Dokumen');

    // Langkah 1: Putar halaman 1
    s.rotatePages([s.pages[0].id], 90);
    // Langkah 2: Tambah Teks
    s = useDocumentStore.getState();
    s.addAnnotation(s.pages[0].id, {
      id: 'txt_1',
      type: 'text',
      x: 0.2,
      y: 0.2,
      width: 0.3,
      height: 0.08,
      orientation: 0,
      text: 'Catatan Penting',
      fontSizePt: 14,
      fontFamily: 'Helvetica',
      bold: false,
      italic: false,
      color: '#000000',
    });
    // Langkah 3: Hapus halaman ke-3
    s = useDocumentStore.getState();
    s.deletePages([s.pages[2].id]);

    s = useDocumentStore.getState();
    expect(s.past).toHaveLength(3);
    expect(s.past.map((p) => p.actionLabel)).toEqual([
      'Buka Dokumen',
      'Putar 1 halaman (+90°)',
      'Tambah Teks',
    ]);
    expect(s.currentActionLabel).toBe('Hapus 1 halaman');
    expect(s.pages).toHaveLength(2);

    // Lompat mundur langsung ke langkah 0 ('Buka Dokumen')
    s.jumpToTimelineStep(0);
    s = useDocumentStore.getState();
    expect(s.past).toHaveLength(0);
    expect(s.future).toHaveLength(3);
    expect(s.currentActionLabel).toBe('Buka Dokumen');
    expect(s.pages).toHaveLength(3);
    expect(s.pages[0].addedRotation).toBe(0);

    // Lompat maju kembali ke langkah 3 ('Hapus 1 halaman')
    s.jumpToTimelineStep(3);
    s = useDocumentStore.getState();
    expect(s.past).toHaveLength(3);
    expect(s.future).toHaveLength(0);
    expect(s.currentActionLabel).toBe('Hapus 1 halaman');
    expect(s.pages).toHaveLength(2);
    expect(s.pages[0].addedRotation).toBe(90);
    expect(s.pages[0].annotations).toHaveLength(1);
  });
});
