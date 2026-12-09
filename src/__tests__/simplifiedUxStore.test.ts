import { describe, expect, it } from 'vitest';
import { useDocumentStore } from '@/store/useDocumentStore';

describe('Simplified Option A UX State Machine', () => {
  it('auto-hides Properties panel in Reading Mode and auto-opens it when editing or selecting an annotation', () => {
    // Reset kondisi UX ke default
    useDocumentStore.setState({
      propertiesOpen: false,
      propertiesPinnedByUser: false,
      editModeOpen: false,
      focusMode: false,
      activeTool: 'select',
      selectedAnnotationId: null,
    });

    const store = useDocumentStore.getState();
    expect(store.propertiesOpen).toBe(false);
    expect(store.editModeOpen).toBe(false);

    // Memilih alat edit (mis. stabilo) otomatis membuka Edit Dock & Panel Properti
    store.setActiveTool('highlight');
    expect(useDocumentStore.getState().editModeOpen).toBe(true);
    expect(useDocumentStore.getState().propertiesOpen).toBe(true);

    // Keluar dari Mode Edit (Selesai) otomatis mengembalikan alat ke select & menutup panel properti (bila tidak di-pin)
    useDocumentStore.getState().setEditModeOpen(false);
    expect(useDocumentStore.getState().activeTool).toBe('select');
    expect(useDocumentStore.getState().propertiesOpen).toBe(false);

    // Mengklik anotasi otomatis membuka panel properti, melepas klik menutup kembali
    useDocumentStore.getState().setSelectedAnnotation('ann_demo');
    expect(useDocumentStore.getState().propertiesOpen).toBe(true);
    useDocumentStore.getState().setSelectedAnnotation(null);
    expect(useDocumentStore.getState().propertiesOpen).toBe(false);
  });

  it('respects manual Properties pin, Focus Mode, and Command Palette toggles', () => {
    useDocumentStore.setState({
      propertiesOpen: false,
      propertiesPinnedByUser: false,
      editModeOpen: false,
      focusMode: false,
      commandPaletteOpen: false,
    });

    // Pin manual properti
    useDocumentStore.getState().toggleProperties();
    expect(useDocumentStore.getState().propertiesOpen).toBe(true);
    expect(useDocumentStore.getState().propertiesPinnedByUser).toBe(true);

    // Masuk Mode Edit lalu Selesai -> Properti tetap terbuka karena di-pin manual
    useDocumentStore.getState().setEditModeOpen(true);
    useDocumentStore.getState().setEditModeOpen(false);
    expect(useDocumentStore.getState().propertiesOpen).toBe(true);

    // Mode Fokus mematikan edit mode & mengaktifkan focusMode
    useDocumentStore.getState().setEditModeOpen(true);
    useDocumentStore.getState().toggleFocusMode();
    expect(useDocumentStore.getState().focusMode).toBe(true);
    expect(useDocumentStore.getState().editModeOpen).toBe(false);

    // Command Palette (Ctrl+K)
    useDocumentStore.getState().setCommandPaletteOpen(true);
    expect(useDocumentStore.getState().commandPaletteOpen).toBe(true);
    useDocumentStore.getState().setCommandPaletteOpen(false);
    expect(useDocumentStore.getState().commandPaletteOpen).toBe(false);
  });
});
