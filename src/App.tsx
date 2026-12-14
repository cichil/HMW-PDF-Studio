import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  loadPersistedSessionFromStorage,
  useDocumentStore,
  type DocumentTabSession,
} from '@/store/useDocumentStore';
import {
  loadPdfSourceFromBytes,
  normalizeImageDataUrlToPngOrJpeg,
  PdfPasswordRequiredError,
} from '@/lib/pdfLoader';
import type { MergePosition } from '@/types/pdf';
import type { MenuActionType } from '@/types/electron';
import { WelcomeScreen } from '@/components/WelcomeScreen';
import { DocumentTabsBar } from '@/components/DocumentTabsBar';
import { TopToolbar } from '@/components/TopToolbar';
import { FloatingEditDock } from '@/components/FloatingEditDock';
import { FloatingBottomDock } from '@/components/FloatingBottomDock';
import { SidebarThumbnails } from '@/components/SidebarThumbnails';
import { PdfViewport } from '@/components/PdfViewport';
import { PropertiesPanel } from '@/components/PropertiesPanel';
import { SearchBar } from '@/components/SearchBar';
import type { PasswordPromptState } from '@/components/PasswordPromptModal';

const CommandPaletteModal = lazy(() =>
  import('@/components/CommandPaletteModal').then((m) => ({ default: m.CommandPaletteModal }))
);
const SignatureModal = lazy(() =>
  import('@/components/SignatureModal').then((m) => ({ default: m.SignatureModal }))
);
const SplitExtractModal = lazy(() =>
  import('@/components/SplitExtractModal').then((m) => ({ default: m.SplitExtractModal }))
);
const PageGridModal = lazy(() =>
  import('@/components/PageGridModal').then((m) => ({ default: m.PageGridModal }))
);
const ExportWordOcrModal = lazy(() =>
  import('@/components/ExportWordOcrModal').then((m) => ({ default: m.ExportWordOcrModal }))
);
const ProtectPdfModal = lazy(() =>
  import('@/components/ProtectPdfModal').then((m) => ({ default: m.ProtectPdfModal }))
);
const HistoryModal = lazy(() =>
  import('@/components/HistoryModal').then((m) => ({ default: m.HistoryModal }))
);
const CompressPdfModal = lazy(() =>
  import('@/components/CompressPdfModal').then((m) => ({ default: m.CompressPdfModal }))
);
const WatermarkPageNumModal = lazy(() =>
  import('@/components/WatermarkPageNumModal').then((m) => ({ default: m.WatermarkPageNumModal }))
);
const ConvertSuiteModal = lazy(() =>
  import('@/components/ConvertSuiteModal').then((m) => ({ default: m.ConvertSuiteModal }))
);
const CropPageModal = lazy(() =>
  import('@/components/CropPageModal').then((m) => ({ default: m.CropPageModal }))
);
const StampModal = lazy(() =>
  import('@/components/StampModal').then((m) => ({ default: m.StampModal }))
);
const ComparePdfModal = lazy(() =>
  import('@/components/ComparePdfModal').then((m) => ({ default: m.ComparePdfModal }))
);
const QrGeneratorModal = lazy(() =>
  import('@/components/QrGeneratorModal').then((m) => ({ default: m.QrGeneratorModal }))
);
const ExtractImagesModal = lazy(() =>
  import('@/components/ExtractImagesModal').then((m) => ({ default: m.ExtractImagesModal }))
);
const UpdateModal = lazy(() =>
  import('@/components/UpdateModal').then((m) => ({ default: m.UpdateModal }))
);
const UpdateNotificationToast = lazy(() =>
  import('@/components/UpdateModal').then((m) => ({ default: m.UpdateNotificationToast }))
);
const PasswordPromptModal = lazy(() =>
  import('@/components/PasswordPromptModal').then((m) => ({ default: m.PasswordPromptModal }))
);

function downloadBytesInBrowser(bytes: Uint8Array, fileName: string) {
  const blob = new Blob([bytes.slice()], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const App: React.FC = () => {
  const tabs = useDocumentStore((s) => s.tabs);
  const pages = useDocumentStore((s) => s.pages);
  const documentName = useDocumentStore((s) => s.documentName);
  const isDirty = useDocumentStore((s) => s.isDirty);
  const theme = useDocumentStore((s) => s.theme);
  const sidebarOpen = useDocumentStore((s) => s.sidebarOpen);
  const propertiesOpen = useDocumentStore((s) => s.propertiesOpen);
  const editModeOpen = useDocumentStore((s) => s.editModeOpen);
  const focusMode = useDocumentStore((s) => s.focusMode);
  const commandPaletteOpen = useDocumentStore((s) => s.commandPaletteOpen);
  const signatureModalOpen = useDocumentStore((s) => s.signatureModalOpen);
  const splitModalOpen = useDocumentStore((s) => s.splitModalOpen);
  const gridModalOpen = useDocumentStore((s) => s.gridModalOpen);
  const wordOcrModalOpen = useDocumentStore((s) => s.wordOcrModalOpen);
  const protectModalOpen = useDocumentStore((s) => s.protectModalOpen);
  const historyModalOpen = useDocumentStore((s) => s.historyModalOpen);
  const compressModalOpen = useDocumentStore((s) => s.compressModalOpen);
  const watermarkModalOpen = useDocumentStore((s) => s.watermarkModalOpen);
  const convertSuiteModalOpen = useDocumentStore((s) => s.convertSuiteModalOpen);
  const cropModalOpen = useDocumentStore((s) => s.cropModalOpen);
  const stampModalOpen = useDocumentStore((s) => s.stampModalOpen);
  const compareModalOpen = useDocumentStore((s) => s.compareModalOpen);
  const qrModalOpen = useDocumentStore((s) => s.qrModalOpen);
  const extractImagesModalOpen = useDocumentStore((s) => s.extractImagesModalOpen);
  const updateModalOpen = useDocumentStore((s) => s.updateModalOpen);
  const hasUpdateAvailable = useDocumentStore((s) => Boolean(s.updateInfo?.hasUpdate));
  const toastMessage = useDocumentStore((s) => s.toastMessage);
  const clearToast = useDocumentStore((s) => s.clearToast);
  const showToast = useDocumentStore((s) => s.showToast);

  const openDocumentsInTabs = useDocumentStore((s) => s.openDocumentsInTabs);
  const closeTab = useDocumentStore((s) => s.closeTab);
  const mergeDocumentPages = useDocumentStore((s) => s.mergeDocumentPages);
  const markSaved = useDocumentStore((s) => s.markSaved);
  const setActivePage = useDocumentStore((s) => s.setActivePage);
  const setActiveTool = useDocumentStore((s) => s.setActiveTool);
  const setPendingStampImage = useDocumentStore((s) => s.setPendingStampImage);

  const pageElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const browserPdfInputRef = useRef<HTMLInputElement | null>(null);
  const browserMergeInputRef = useRef<HTMLInputElement | null>(null);
  const browserImageInputRef = useRef<HTMLInputElement | null>(null);
  const pendingMergePositionRef = useRef<MergePosition>('end');

  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [passwordPrompt, setPasswordPrompt] = useState<PasswordPromptState | null>(null);

  const askPasswordForFile = useCallback(
    (fileName: string, incorrectAttempt: boolean): Promise<string | null> => {
      return new Promise((resolve) => {
        setPasswordPrompt({
          fileName,
          incorrectAttempt,
          resolve: (value) => {
            setPasswordPrompt(null);
            resolve(value);
          },
        });
      });
    },
    []
  );

  const loadPdfWithPasswordPrompt = useCallback(
    async (params: { fileName: string; filePath?: string; bytes: Uint8Array }) => {
      let attemptPassword: string | undefined;
      let hadWrongAttempt = false;

      while (true) {
        try {
          return await loadPdfSourceFromBytes({
            ...params,
            password: attemptPassword,
          });
        } catch (err) {
          if (err instanceof PdfPasswordRequiredError) {
            const entered = await askPasswordForFile(
              params.fileName,
              hadWrongAttempt || err.reason === 'incorrect-password'
            );
            if (entered === null) {
              return null;
            }
            attemptPassword = entered;
            hadWrongAttempt = true;
            continue;
          }
          throw err;
        }
      }
    },
    [askPasswordForFile]
  );

  const registerPageElement = useCallback((pageId: string, el: HTMLDivElement | null) => {
    if (el) {
      pageElementsRef.current.set(pageId, el);
    } else {
      pageElementsRef.current.delete(pageId);
    }
  }, []);

  const scrollToPageId = useCallback((pageId: string) => {
    const el = pageElementsRef.current.get(pageId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleJumpToPageId = useCallback(
    (pageId: string, multiMode: 'single' | 'toggle' | 'range' = 'single') => {
      setActivePage(pageId, multiMode);
      if (multiMode === 'single') {
        scrollToPageId(pageId);
      }
    },
    [setActivePage, scrollToPageId]
  );

  const handleJumpToPageIndex = useCallback(
    (zeroBasedIdx: number) => {
      const target = useDocumentStore.getState().pages[zeroBasedIdx];
      if (target) {
        setActivePage(target.id, 'single');
        scrollToPageId(target.id);
      }
    },
    [setActivePage, scrollToPageId]
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const anyTabDirty = isDirty || tabs.some((t) => t.isDirty);
    const tabSuffix = tabs.length > 1 ? ` [${tabs.length} Tab]` : '';
    const title = documentName
      ? `${isDirty ? '● ' : ''}${documentName}${tabSuffix} — HMW PDF Studio (HMW Studios)`
      : 'HMW PDF Studio — HMW Studios';
    document.title = title;
    void window.electronAPI?.setDocumentDirty(anyTabDirty, title);
  }, [isDirty, documentName, tabs]);

  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => clearToast(), 3600);
    return () => clearTimeout(t);
  }, [toastMessage, clearToast]);

  const startupInitializedRef = useRef(false);

  useEffect(() => {
    if (!window.electronAPI || startupInitializedRef.current) return;
    startupInitializedRef.current = true;

    const initialStore = useDocumentStore.getState();
    const persisted = initialStore.autoRestoreSession
      ? loadPersistedSessionFromStorage()
      : null;

    void (async () => {
      const startupPayload = await window.electronAPI!.getStartupPdf().catch(() => null);

      if (persisted && persisted.tabs.length > 0 && window.electronAPI?.readSessionPdfs) {
        try {
          const sessionPayloads = await window.electronAPI.readSessionPdfs(
            persisted.tabs.map((t) => t.filePath)
          );
          const restoredBatch = [];
          for (const item of sessionPayloads) {
            try {
              const loaded = await loadPdfWithPasswordPrompt(item);
              if (loaded) restoredBatch.push(loaded);
            } catch {
              // Lewati file sesi lama yang rusak
            }
          }

          if (restoredBatch.length > 0) {
            openDocumentsInTabs(restoredBatch);
            const st = useDocumentStore.getState();
            for (const entry of persisted.tabs) {
              st.restoreTabViewportState(entry.filePath, {
                activePageIndex: entry.activePageIndex,
                zoom: entry.zoom,
                fitMode: entry.fitMode,
              });
            }

            if (!startupPayload && persisted.activeFilePath) {
              const targetTab = useDocumentStore
                .getState()
                .tabs.find(
                  (t) =>
                    t.currentFilePath &&
                    t.currentFilePath.toLowerCase() === persisted.activeFilePath!.toLowerCase()
                );
              if (targetTab) {
                useDocumentStore.getState().switchTab(targetTab.id);
              }
            }

            window.setTimeout(() => {
              const aid = useDocumentStore.getState().activePageId;
              if (aid) scrollToPageId(aid);
            }, 140);
          }
        } catch {
          // Abaikan kegagalan pemulihan sesi
        }
      }

      if (startupPayload) {
        try {
          const loaded = await loadPdfWithPasswordPrompt(startupPayload);
          if (loaded) openDocumentsInTabs([loaded]);
        } catch {
          showToast('Gagal membuka file PDF dari argumen startup.', 'error');
        }
      }
    })();
  }, [loadPdfWithPasswordPrompt, openDocumentsInTabs, scrollToPageId, showToast]);

  const handleRequestCloseTab = useCallback(
    (tab: DocumentTabSession) => {
      const latestIsDirty =
        tab.id === useDocumentStore.getState().activeTabId
          ? useDocumentStore.getState().isDirty
          : tab.isDirty;

      if (latestIsDirty) {
        const ok = window.confirm(
          `Tab "${tab.documentName}" memiliki perubahan yang belum disimpan.\nTutup tab ini tanpa menyimpan?`
        );
        if (!ok) return;
      }
      closeTab(tab.id);
    },
    [closeTab]
  );

  const handleOpenPdf = useCallback(async () => {
    try {
      if (window.electronAPI) {
        const files = await window.electronAPI.openPdfDialog({
          multi: true,
          title: 'Buka Satu atau Beberapa Dokumen PDF',
        });
        if (files.length === 0) return;
        const loadedBatch = [];
        for (const f of files) {
          const item = await loadPdfWithPasswordPrompt(f);
          if (item) loadedBatch.push(item);
        }
        if (loadedBatch.length === 0) return;
        openDocumentsInTabs(loadedBatch);
        showToast(
          loadedBatch.length === 1
            ? `Membuka ${loadedBatch[0].source.fileName} (${loadedBatch[0].pages.length} halaman)`
            : `Membuka ${loadedBatch.length} dokumen PDF di tab terpisah`,
          'info'
        );
      } else {
        browserPdfInputRef.current?.click();
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal membaca dokumen PDF.',
        'error'
      );
    }
  }, [loadPdfWithPasswordPrompt, openDocumentsInTabs, showToast]);

  const handleOpenRecentPath = useCallback(
    async (filePath: string) => {
      if (!window.electronAPI) return;
      try {
        const payload = await window.electronAPI.readPdfByPath(filePath);
        if (!payload) {
          showToast('File tidak ditemukan lagi di disk.', 'error');
          return;
        }
        const loaded = await loadPdfWithPasswordPrompt(payload);
        if (loaded) openDocumentsInTabs([loaded]);
      } catch {
        showToast('Gagal membuka dokumen PDF.', 'error');
      }
    },
    [loadPdfWithPasswordPrompt, openDocumentsInTabs, showToast]
  );

  const handleMergePdf = useCallback(
    async (position: MergePosition = 'end') => {
      try {
        pendingMergePositionRef.current = position;
        if (window.electronAPI) {
          const files = await window.electronAPI.openPdfDialog({
            multi: true,
            title: 'Pilih Satu atau Beberapa PDF untuk Digabungkan (Merge)',
          });
          if (files.length === 0) return;
          const loadedBatch = [];
          let addedCount = 0;
          for (const f of files) {
            const res = await loadPdfWithPasswordPrompt(f);
            if (res) {
              loadedBatch.push(res);
              addedCount += res.pages.length;
            }
          }
          if (loadedBatch.length === 0) return;
          mergeDocumentPages(loadedBatch, position);
          showToast(
            `Berhasil menggabungkan ${loadedBatch.length} file PDF (+${addedCount} halaman).`,
            'success'
          );
        } else {
          browserMergeInputRef.current?.click();
        }
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Gagal menggabungkan file PDF.',
          'error'
        );
      }
    },
    [loadPdfWithPasswordPrompt, mergeDocumentPages, showToast]
  );

  const handleCreateBlankPdf = useCallback(async () => {
    const { PDFDocument } = await import('@cantoo/pdf-lib');
    const doc = await PDFDocument.create();
    doc.addPage([595.28, 841.89]);
    const bytes = await doc.save();
    const nextNum = useDocumentStore.getState().tabs.length + 1;
    const loaded = await loadPdfSourceFromBytes({
      fileName: `Dokumen-Baru-${nextNum}.pdf`,
      bytes,
    });
    openDocumentsInTabs([loaded]);
    showToast('Tab dokumen A4 kosong siap diedit.', 'info');
  }, [openDocumentsInTabs, showToast]);

  const handleInsertImage = useCallback(async () => {
    try {
      if (window.electronAPI) {
        const img = await window.electronAPI.openImageDialog();
        if (!img) return;
        const normalized = await normalizeImageDataUrlToPngOrJpeg(img.dataUrl, img.mimeType);
        setPendingStampImage({
          dataUrl: normalized.dataUrl,
          mimeType: normalized.mimeType,
          aspectRatio: normalized.aspectRatio,
          isSignature: false,
        });
        setActiveTool('image');
      } else {
        browserImageInputRef.current?.click();
      }
    } catch {
      showToast('Gagal memuat gambar.', 'error');
    }
  }, [setPendingStampImage, setActiveTool, showToast]);

  const handleSavePdf = useCallback(
    async (forceSaveAs: boolean) => {
      const state = useDocumentStore.getState();
      if (state.pages.length === 0) return;

      try {
        const { exportVirtualDocumentToPdfBytes } = await import('@/lib/pdfExporter');
        const exportedBytes = await exportVirtualDocumentToPdfBytes(
          state.pages,
          state.sources,
          {
            flattenForms: state.flattenFormsOnSave,
            security: state.securityConfig,
            watermark: state.watermarkConfig,
            pageNumbers: state.pageNumberConfig,
            bookmarks: state.customBookmarks,
            sanitizeMetadata: state.sanitizeMetadataOnSave,
            burnRedactions: true,
          }
        );

        if (window.electronAPI) {
          const res = await window.electronAPI.savePdfFile({
            bytes: exportedBytes,
            defaultPath: state.currentFilePath || state.documentName || 'Dokumen-Edit.pdf',
            forceDialog: forceSaveAs || !state.currentFilePath,
          });
          if (!res.saved) return;
          markSaved(res.filePath, res.fileName);
          showToast(`Dokumen berhasil disimpan ke ${res.fileName}`, 'success');
        } else {
          const outName = state.documentName || 'Dokumen-Edit.pdf';
          downloadBytesInBrowser(exportedBytes, outName);
          markSaved(undefined, outName);
          showToast(`Berhasil mengunduh ${outName}`, 'success');
        }
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Gagal menyimpan dokumen PDF.',
          'error'
        );
      }
    },
    [markSaved, showToast]
  );

  const handlePrintPdf = useCallback(async () => {
    const state = useDocumentStore.getState();
    if (state.pages.length === 0) return;

    try {
      const { exportVirtualDocumentToPdfBytes } = await import('@/lib/pdfExporter');
      const printBytes = await exportVirtualDocumentToPdfBytes(
        state.pages,
        state.sources,
        {
          flattenForms: true,
          security: undefined,
          watermark: state.watermarkConfig,
          pageNumbers: state.pageNumberConfig,
          burnRedactions: true,
        }
      );

      if (window.electronAPI) {
        const res = await window.electronAPI.printPdfBytes({
          bytes: printBytes,
          documentName: state.documentName,
        });
        if (!res.printed) {
          showToast('Gagal membuka jendela pratinjau cetak.', 'error');
        }
      } else {
        const blob = new Blob([printBytes.slice()], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
      }
    } catch {
      showToast('Gagal menyiapkan dokumen untuk dicetak.', 'error');
    }
  }, [showToast]);

  // Listener Menu Native Electron
  useEffect(() => {
    if (!window.electronAPI) return;
    const unsubscribe = window.electronAPI.onMenuAction((action: MenuActionType) => {
      const s = useDocumentStore.getState();
      const targetIds =
        s.selectedPageIds.length > 0
          ? s.selectedPageIds
          : s.activePageId
            ? [s.activePageId]
            : [];

      switch (action) {
        case 'open':
          void handleOpenPdf();
          break;
        case 'open-history':
          s.setHistoryModalOpen(true);
          break;
        case 'new-blank':
          void handleCreateBlankPdf();
          break;
        case 'close-tab': {
          const activeTab = s.tabs.find((t) => t.id === s.activeTabId);
          if (activeTab) handleRequestCloseTab(activeTab);
          break;
        }
        case 'next-tab':
          s.stepTab(1);
          break;
        case 'prev-tab':
          s.stepTab(-1);
          break;
        case 'merge':
          void handleMergePdf('after-active');
          break;
        case 'save':
          void handleSavePdf(false);
          break;
        case 'save-as':
          void handleSavePdf(true);
          break;
        case 'print':
          void handlePrintPdf();
          break;
        case 'protect-pdf':
          if (s.pages.length > 0) s.setProtectModalOpen(true);
          break;
        case 'export-word':
          if (s.pages.length > 0) s.setWordOcrModalOpen(true);
          break;
        case 'export-excel':
          if (s.pages.length > 0) s.openConvertSuiteModal('excel');
          break;
        case 'images-to-pdf':
          s.openConvertSuiteModal('img2pdf');
          break;
        case 'pdf-to-images':
          if (s.pages.length > 0) s.openConvertSuiteModal('pdf2img');
          break;
        case 'searchable-pdf':
          if (s.pages.length > 0) s.openConvertSuiteModal('searchable');
          break;
        case 'compress-pdf':
          if (s.pages.length > 0) s.setCompressModalOpen(true);
          break;
        case 'watermark-pagenum':
          if (s.pages.length > 0) s.setWatermarkModalOpen(true);
          break;
        case 'crop-pages':
          if (s.pages.length > 0) s.setCropModalOpen(true);
          break;
        case 'stamp-library':
          if (s.pages.length > 0) s.setStampModalOpen(true);
          break;
        case 'qr-generator':
          if (s.pages.length > 0) s.setQrModalOpen(true);
          break;
        case 'extract-images':
          if (s.pages.length > 0) s.setExtractImagesModalOpen(true);
          break;
        case 'compare-pdfs':
          s.setCompareModalOpen(true);
          break;
        case 'split':
          if (s.pages.length > 0) s.setSplitModalOpen(true);
          break;
        case 'undo':
          s.undo();
          break;
        case 'redo':
          s.redo();
          break;
        case 'zoom-in':
          s.zoomIn();
          break;
        case 'zoom-out':
          s.zoomOut();
          break;
        case 'zoom-fit-width':
          s.setFitMode('fit-width');
          break;
        case 'zoom-fit-page':
          s.setFitMode('fit-page');
          break;
        case 'rotate-left':
          s.rotatePages(targetIds, -90);
          break;
        case 'rotate-right':
          s.rotatePages(targetIds, 90);
          break;
        case 'delete-page':
          s.deletePages(targetIds);
          break;
        case 'grid-view':
          if (s.pages.length > 0) s.setGridModalOpen(!s.gridModalOpen);
          break;
        case 'find':
          if (s.pages.length > 0) s.setSearchOpen(true);
          break;
        case 'command-palette':
          s.setCommandPaletteOpen(!s.commandPaletteOpen);
          break;
        case 'toggle-focus':
          if (s.pages.length > 0) s.toggleFocusMode();
          break;
        case 'check-updates':
          s.setUpdateModalOpen(true);
          void s.checkForUpdates({ silent: false });
          break;
        case 'toggle-theme':
          s.toggleTheme();
          break;
      }
    });
    return unsubscribe;
  }, [
    handleOpenPdf,
    handleCreateBlankPdf,
    handleRequestCloseTab,
    handleMergePdf,
    handleSavePdf,
    handlePrintPdf,
  ]);

  // Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';
      const s = useDocumentStore.getState();

      if (e.key === 'Escape') {
        if (s.commandPaletteOpen) {
          s.setCommandPaletteOpen(false);
        } else if (s.pendingStampImage) {
          s.setPendingStampImage(null);
          s.setActiveTool('select');
        } else if (s.selectedAnnotationId) {
          s.setSelectedAnnotation(null);
        } else if (s.searchOpen) {
          s.setSearchOpen(false);
        } else if (s.activeTool !== 'select') {
          s.setActiveTool('select');
        } else if (s.focusMode) {
          s.setFocusMode(false);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        s.setCommandPaletteOpen(!s.commandPaletteOpen);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (s.pages.length > 0) s.toggleFocusMode();
        return;
      }

      if (!isTyping && (e.key === 'Delete' || e.key === 'Backspace')) {
        if (s.selectedAnnotationId && s.activePageId) {
          e.preventDefault();
          s.deleteAnnotation(s.activePageId, s.selectedAnnotationId);
          return;
        }
      }

      if (!window.electronAPI && (e.ctrlKey || e.metaKey)) {
        const k = e.key.toLowerCase();
        if (k === 'o') {
          e.preventDefault();
          void handleOpenPdf();
        } else if (k === 'm') {
          e.preventDefault();
          void handleMergePdf('after-active');
        } else if (k === 's') {
          e.preventDefault();
          void handleSavePdf(e.shiftKey);
        } else if (k === 'p' && !e.shiftKey) {
          e.preventDefault();
          void handlePrintPdf();
        } else if (k === 'z' && !isTyping) {
          e.preventDefault();
          s.undo();
        } else if (k === 'y' && !isTyping) {
          e.preventDefault();
          s.redo();
        } else if (k === 'f') {
          e.preventDefault();
          if (s.pages.length > 0) s.setSearchOpen(true);
        } else if (k === 'h') {
          e.preventDefault();
          s.setHistoryModalOpen(true);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleOpenPdf, handleMergePdf, handleSavePdf, handlePrintPdf]);

  // Konfirmasi visual saat pengguna menekan Ctrl+C / Klik Kanan -> Salin Teks dari halaman PDF
  useEffect(() => {
    const onNativeCopy = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return;
      const anchorEl =
        sel.anchorNode instanceof HTMLElement
          ? sel.anchorNode
          : sel.anchorNode?.parentElement;
      if (!anchorEl || !anchorEl.closest('.pdf-text-layer-host')) return;
      const copied = sel.toString().replace(/\u00a0/g, ' ').trim();
      if (copied.length > 0) {
        useDocumentStore
          .getState()
          .showToast(`Teks disalin ke clipboard (${copied.length} karakter)`, 'success');
      }
    };
    document.addEventListener('copy', onNativeCopy);
    return () => document.removeEventListener('copy', onNativeCopy);
  }, []);

  // Pemeriksaan pembaruan otomatis latar belakang (3.5 detik setelah buka + tiap 6 jam) & progres unduh
  useEffect(() => {
    const unsubProgress = window.electronAPI?.onUpdateProgress?.((prog) => {
      useDocumentStore.getState().setUpdateDownloadProgress(prog);
    });

    const unsubOpenExternal = window.electronAPI?.onOpenExternalPdf?.((payload) => {
      void loadPdfWithPasswordPrompt({
        fileName: payload.fileName,
        filePath: payload.filePath,
        bytes: payload.bytes,
      }).then((loaded) => {
        if (loaded) {
          openDocumentsInTabs([loaded]);
          showToast(`Membuka ${loaded.source.fileName} di tab baru`, 'info');
        }
      });
    });

    const initialTimer = window.setTimeout(() => {
      void useDocumentStore.getState().checkForUpdates({ silent: true });
    }, 3500);

    const periodicTimer = window.setInterval(() => {
      void useDocumentStore.getState().checkForUpdates({ silent: true });
    }, 6 * 60 * 60 * 1000);

    return () => {
      unsubProgress?.();
      unsubOpenExternal?.();
      window.clearTimeout(initialTimer);
      window.clearInterval(periodicTimer);
    };
  }, [loadPdfWithPasswordPrompt, openDocumentsInTabs, showToast]);

  // Drag & Drop File PDF / Gambar langsung ke Window Aplikasi
  const handleDropFiles = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const fileList = Array.from(e.dataTransfer.files);
    if (fileList.length === 0) return;

    const pdfFiles = fileList.filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    const imageFiles = fileList.filter((f) => f.type.startsWith('image/'));

    try {
      if (pdfFiles.length > 0) {
        const loadedBatch = [];
        for (const f of pdfFiles) {
          const diskPath = window.electronAPI?.getPathForDroppedFile(f) || undefined;
          const ab = await f.arrayBuffer();
          const res = await loadPdfWithPasswordPrompt({
            fileName: f.name,
            filePath: diskPath,
            bytes: new Uint8Array(ab),
          });
          if (res) loadedBatch.push(res);
        }
        if (loadedBatch.length === 0) return;

        openDocumentsInTabs(loadedBatch);
        showToast(
          loadedBatch.length === 1
            ? `Membuka ${loadedBatch[0].source.fileName} di tab baru`
            : `Membuka ${loadedBatch.length} dokumen PDF di tab terpisah`,
          'info'
        );
        return;
      }

      if (imageFiles.length > 0 && useDocumentStore.getState().pages.length > 0) {
        const imgFile = imageFiles[0];
        const reader = new FileReader();
        reader.onload = async () => {
          if (typeof reader.result !== 'string') return;
          const norm = await normalizeImageDataUrlToPngOrJpeg(reader.result, imgFile.type);
          setPendingStampImage({
            dataUrl: norm.dataUrl,
            mimeType: norm.mimeType,
            aspectRatio: norm.aspectRatio,
            isSignature: false,
          });
          setActiveTool('image');
        };
        reader.readAsDataURL(imgFile);
      }
    } catch {
      showToast('Gagal memuat file yang dijatuhkan.', 'error');
    }
  };

  return (
    <div
      className="app-shell mesh"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setIsDraggingFile(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsDraggingFile(false);
        }
      }}
      onDrop={handleDropFiles}
    >
      <input
        ref={browserPdfInputRef}
        type="file"
        accept="application/pdf"
        multiple
        style={{ display: 'none' }}
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length === 0) return;
          const batch = [];
          for (const f of files) {
            const ab = await f.arrayBuffer();
            const item = await loadPdfWithPasswordPrompt({
              fileName: f.name,
              bytes: new Uint8Array(ab),
            });
            if (item) batch.push(item);
          }
          if (batch.length > 0) openDocumentsInTabs(batch);
        }}
      />

      <input
        ref={browserMergeInputRef}
        type="file"
        accept="application/pdf"
        multiple
        style={{ display: 'none' }}
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length === 0) return;
          const batch = [];
          for (const f of files) {
            const ab = await f.arrayBuffer();
            const item = await loadPdfWithPasswordPrompt({
              fileName: f.name,
              bytes: new Uint8Array(ab),
            });
            if (item) batch.push(item);
          }
          if (batch.length > 0) {
            mergeDocumentPages(batch, pendingMergePositionRef.current);
          }
        }}
      />

      <input
        ref={browserImageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          const reader = new FileReader();
          reader.onload = async () => {
            if (typeof reader.result !== 'string') return;
            const norm = await normalizeImageDataUrlToPngOrJpeg(reader.result, file.type);
            setPendingStampImage({
              dataUrl: norm.dataUrl,
              mimeType: norm.mimeType,
              aspectRatio: norm.aspectRatio,
              isSignature: false,
            });
            setActiveTool('image');
          };
          reader.readAsDataURL(file);
        }}
      />

      {pages.length === 0 ? (
        <WelcomeScreen
          onOpenPdf={handleOpenPdf}
          onMergeMultiplePdfs={() => handleMergePdf('end')}
          onCreateBlankPdf={handleCreateBlankPdf}
          onOpenRecentPath={handleOpenRecentPath}
        />
      ) : (
        <>
          {!focusMode && (
            <DocumentTabsBar
              onOpenMorePdfs={handleOpenPdf}
              onCreateBlankTab={handleCreateBlankPdf}
              onRequestCloseTab={handleRequestCloseTab}
            />
          )}

          <TopToolbar
            onOpenPdf={handleOpenPdf}
            onMergePdf={handleMergePdf}
            onSavePdf={handleSavePdf}
            onPrintPdf={handlePrintPdf}
          />

          {editModeOpen && !focusMode && (
            <FloatingEditDock onInsertImage={handleInsertImage} />
          )}

          <div className="workspace-body">
            {sidebarOpen && !focusMode && (
              <SidebarThumbnails
                onJumpToPageId={handleJumpToPageId}
                onMergePdf={handleMergePdf}
              />
            )}

            <div className="viewport-stage">
              <PdfViewport registerPageElement={registerPageElement} />
              <FloatingBottomDock onJumpToPageIndex={handleJumpToPageIndex} />
              <SearchBar onScrollToPageId={scrollToPageId} />
            </div>

            {propertiesOpen && !focusMode && <PropertiesPanel onMergePdf={handleMergePdf} />}
          </div>
        </>
      )}

      <Suspense fallback={null}>
        {commandPaletteOpen && (
          <CommandPaletteModal
            onOpenPdf={handleOpenPdf}
            onMergePdf={handleMergePdf}
            onSavePdf={handleSavePdf}
            onPrintPdf={handlePrintPdf}
            onInsertImage={handleInsertImage}
          />
        )}
        {signatureModalOpen && <SignatureModal />}
        {splitModalOpen && <SplitExtractModal />}
        {gridModalOpen && <PageGridModal onMergePdf={handleMergePdf} />}
        {wordOcrModalOpen && <ExportWordOcrModal />}
        {protectModalOpen && <ProtectPdfModal onSaveNow={handleSavePdf} />}
        {historyModalOpen && <HistoryModal onOpenRecentPath={handleOpenRecentPath} />}
        {compressModalOpen && <CompressPdfModal />}
        {watermarkModalOpen && <WatermarkPageNumModal />}
        {convertSuiteModalOpen && <ConvertSuiteModal />}
        {cropModalOpen && <CropPageModal />}
        {stampModalOpen && <StampModal />}
        {compareModalOpen && <ComparePdfModal />}
        {qrModalOpen && <QrGeneratorModal />}
        {extractImagesModalOpen && <ExtractImagesModal />}
        {updateModalOpen && <UpdateModal />}
        {hasUpdateAvailable && <UpdateNotificationToast />}
        {passwordPrompt && <PasswordPromptModal promptState={passwordPrompt} />}
      </Suspense>

      {isDraggingFile && (
        <div className="drop-overlay">
          Lepaskan File PDF untuk Membuka di Tab Baru
        </div>
      )}

      {toastMessage && (
        <div className={`toast-banner ${toastMessage.kind}`}>{toastMessage.text}</div>
      )}
    </div>
  );
};
