import { create } from 'zustand';
import type {
  CustomPdfBookmark,
  DocumentPageNumberConfig,
  DocumentWatermarkConfig,
  LoadedSourcePdf,
  MergePosition,
  PageAnnotation,
  PageCropInsets,
  PdfOutlineItem,
  PdfSecurityConfig,
  RotationAngle,
  SearchMatch,
  ToolMode,
  ToolStyleSettings,
  VirtualPage,
} from '@/types/pdf';
import type {
  UpdateCheckResult,
  UpdateDownloadProgress,
} from '@/types/electron';
import {
  normalizeRotation,
  rotateAnnotationWithPage,
  rotateCropInsets,
} from '@/lib/coordinates';
import { releasePdfSourceCache } from '@/lib/pdfLoader';
import {
  createDefaultPageNumberConfig,
  createDefaultWatermarkConfig,
} from '@/lib/pdfWatermarkAndNumbers';

export type ConvertSuiteTab = 'excel' | 'img2pdf' | 'pdf2img' | 'searchable';

export interface PersistedTabEntry {
  filePath: string;
  activePageIndex: number;
  zoom: number;
  fitMode: 'custom' | 'fit-width' | 'fit-page';
}

export interface PersistedSessionState {
  activeFilePath?: string;
  tabs: PersistedTabEntry[];
}

export interface HistorySnapshot {
  pages: VirtualPage[];
  activePageId: string | null;
  selectedPageIds: string[];
  watermarkConfig: DocumentWatermarkConfig;
  pageNumberConfig: DocumentPageNumberConfig;
  customBookmarks: CustomPdfBookmark[];
  actionLabel: string;
  timestamp: number;
}

export interface DocumentTabSession {
  id: string;
  documentName: string;
  currentFilePath?: string;
  isDirty: boolean;
  sources: Map<string, LoadedSourcePdf>;
  pages: VirtualPage[];
  past: HistorySnapshot[];
  future: HistorySnapshot[];
  currentActionLabel: string;
  currentActionTimestamp: number;
  activePageId: string | null;
  selectedPageIds: string[];
  selectedAnnotationId: string | null;
  zoom: number;
  fitMode: 'custom' | 'fit-width' | 'fit-page';
  securityConfig: PdfSecurityConfig;
  watermarkConfig: DocumentWatermarkConfig;
  pageNumberConfig: DocumentPageNumberConfig;
  customBookmarks: CustomPdfBookmark[];
  sanitizeMetadataOnSave: boolean;
}

export function createDefaultSecurityConfig(openPassword?: string): PdfSecurityConfig {
  const hasPass = Boolean(openPassword && openPassword.length > 0);
  return {
    enabled: hasPass,
    userPassword: openPassword ?? '',
    ownerPassword: openPassword ?? '',
    algorithm: 'AES-256',
    allowPrinting: 'highResolution',
    allowCopying: true,
    allowModifying: true,
    allowAnnotatingAndForms: true,
  };
}

const MAX_HISTORY = 40;
const SAVED_SIGNATURES_KEY = 'hmw_pdf_studio_signatures_v1';
const THEME_STORAGE_KEY = 'hmw_pdf_studio_theme_v2';
const SKIPPED_UPDATE_KEY = 'hmw_pdf_studio_skipped_update_v1';
const AUTORESTORE_PREF_KEY = 'hmw_pdf_studio_autorestore_v1';
const AUTO_OCR_SCAN_PREF_KEY = 'hmw_pdf_studio_auto_ocr_scan_v1';
const LAST_SESSION_TABS_KEY = 'hmw_pdf_studio_last_session_v1';

function loadAutoRestorePref(): boolean {
  try {
    const raw = localStorage.getItem(AUTORESTORE_PREF_KEY);
    if (raw === '0' || raw === 'false') return false;
  } catch {
    // Abaikan
  }
  return true;
}

function loadAutoOcrScanPref(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_OCR_SCAN_PREF_KEY);
    if (raw === '0' || raw === 'false') return false;
  } catch {
    // Abaikan
  }
  return true;
}

export function loadPersistedSessionFromStorage(): PersistedSessionState | null {
  try {
    const raw = localStorage.getItem(LAST_SESSION_TABS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedSessionState;
    if (!parsed || !Array.isArray(parsed.tabs) || parsed.tabs.length === 0) return null;
    const validTabs = parsed.tabs
      .filter((t) => typeof t?.filePath === 'string' && t.filePath.trim().length > 0)
      .slice(0, 12)
      .map((t) => ({
        filePath: t.filePath,
        activePageIndex:
          typeof t.activePageIndex === 'number' && Number.isFinite(t.activePageIndex)
            ? Math.max(0, Math.floor(t.activePageIndex))
            : 0,
        zoom:
          typeof t.zoom === 'number' && Number.isFinite(t.zoom)
            ? Math.min(3.5, Math.max(0.35, t.zoom))
            : 1.15,
        fitMode:
          t.fitMode === 'custom' || t.fitMode === 'fit-width' || t.fitMode === 'fit-page'
            ? t.fitMode
            : ('fit-width' as const),
      }));
    if (validTabs.length === 0) return null;
    return {
      activeFilePath: typeof parsed.activeFilePath === 'string' ? parsed.activeFilePath : undefined,
      tabs: validTabs,
    };
  } catch {
    return null;
  }
}

function saveSessionTabsToStorage(tabs: DocumentTabSession[], activeTabId: string | null): void {
  try {
    const diskTabs: PersistedTabEntry[] = [];
    let activeFilePath: string | undefined;

    for (const t of tabs) {
      if (!t.currentFilePath) continue;
      const pageIdx = Math.max(
        0,
        t.pages.findIndex((p) => p.id === t.activePageId)
      );
      diskTabs.push({
        filePath: t.currentFilePath,
        activePageIndex: pageIdx,
        zoom: t.zoom,
        fitMode: t.fitMode,
      });
      if (t.id === activeTabId) {
        activeFilePath = t.currentFilePath;
      }
    }

    if (diskTabs.length === 0) {
      localStorage.removeItem(LAST_SESSION_TABS_KEY);
    } else {
      localStorage.setItem(
        LAST_SESSION_TABS_KEY,
        JSON.stringify({
          activeFilePath: activeFilePath ?? diskTabs[diskTabs.length - 1]?.filePath,
          tabs: diskTabs.slice(-12),
        } satisfies PersistedSessionState)
      );
    }
  } catch {
    // Abaikan jika localStorage tidak tersedia (mis. unit test tanpa DOM storage penuh)
  }
}

export function seedCustomBookmarksFromOutline(
  outline: PdfOutlineItem[],
  pages: VirtualPage[]
): CustomPdfBookmark[] {
  const result: CustomPdfBookmark[] = [];
  const walk = (items: PdfOutlineItem[], depth: number) => {
    for (const item of items) {
      const targetPage = pages.find(
        (p) => p.sourceDocId === item.sourceDocId && p.sourcePageIndex === item.sourcePageIndex
      );
      const cleanTitle = (item.title || '').trim();
      if (targetPage && cleanTitle) {
        const prefix = depth > 0 ? `${'  '.repeat(Math.min(3, depth))}• ` : '';
        result.push({
          id: `bm_${crypto.randomUUID()}`,
          title: `${prefix}${cleanTitle}`,
          pageId: targetPage.id,
        });
      }
      if (item.items && item.items.length > 0) {
        walk(item.items, depth + 1);
      }
    }
  };
  walk(outline, 0);
  return result;
}

function loadSkippedUpdateVersion(): string {
  try {
    return localStorage.getItem(SKIPPED_UPDATE_KEY) || '';
  } catch {
    return '';
  }
}

function clonePages(pages: VirtualPage[]): VirtualPage[] {
  return pages.map((p) => ({
    ...p,
    cropInsets: p.cropInsets ? { ...p.cropInsets } : undefined,
    annotations: p.annotations.map((a) =>
      a.type === 'draw' ? { ...a, points: a.points.map((pt) => ({ ...pt })) } : { ...a }
    ),
    formValues: { ...p.formValues },
  }));
}

function loadSavedSignatures(): string[] {
  try {
    const raw = localStorage.getItem(SAVED_SIGNATURES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function loadInitialTheme(): 'dark' | 'light' {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Abaikan jika localStorage tidak tersedia
  }
  return 'light';
}

export interface DocumentStoreState {
  tabs: DocumentTabSession[];
  activeTabId: string | null;

  sources: Map<string, LoadedSourcePdf>;
  pages: VirtualPage[];
  documentName: string;
  currentFilePath?: string;
  isDirty: boolean;

  past: HistorySnapshot[];
  future: HistorySnapshot[];
  currentActionLabel: string;
  currentActionTimestamp: number;

  activePageId: string | null;
  selectedPageIds: string[];
  selectedAnnotationId: string | null;
  securityConfig: PdfSecurityConfig;
  watermarkConfig: DocumentWatermarkConfig;
  pageNumberConfig: DocumentPageNumberConfig;
  customBookmarks: CustomPdfBookmark[];
  sanitizeMetadataOnSave: boolean;

  activeTool: ToolMode;
  toolStyles: ToolStyleSettings;
  pendingStampImage: {
    dataUrl: string;
    mimeType: 'image/png' | 'image/jpeg';
    aspectRatio: number;
    isSignature?: boolean;
    isStamp?: boolean;
    isQuickMark?: boolean;
    isQrCode?: boolean;
  } | null;

  zoom: number;
  fitMode: 'custom' | 'fit-width' | 'fit-page';
  theme: 'dark' | 'light';
  nightPageFilter: boolean;
  sidebarOpen: boolean;
  propertiesOpen: boolean;
  propertiesPinnedByUser: boolean;
  editModeOpen: boolean;
  focusMode: boolean;
  commandPaletteOpen: boolean;
  flattenFormsOnSave: boolean;
  autoRestoreSession: boolean;
  autoOcrScannedPages: boolean;

  searchOpen: boolean;
  searchQuery: string;
  searchMatches: SearchMatch[];
  activeSearchIndex: number;

  signatureModalOpen: boolean;
  splitModalOpen: boolean;
  gridModalOpen: boolean;
  wordOcrModalOpen: boolean;
  protectModalOpen: boolean;
  historyModalOpen: boolean;
  compressModalOpen: boolean;
  watermarkModalOpen: boolean;
  convertSuiteModalOpen: boolean;
  convertSuiteTab: ConvertSuiteTab;
  cropModalOpen: boolean;
  stampModalOpen: boolean;
  compareModalOpen: boolean;
  qrModalOpen: boolean;
  extractImagesModalOpen: boolean;
  updateModalOpen: boolean;
  updateChecking: boolean;
  updateInfo: UpdateCheckResult | null;
  updateBannerDismissed: boolean;
  skippedUpdateVersion: string;
  updateDownloading: boolean;
  updateDownloadProgress: UpdateDownloadProgress | null;
  updateDownloadedPath: string | null;
  updateError: string | null;
  savedSignatures: string[];

  toastMessage: { text: string; kind: 'info' | 'success' | 'error' } | null;

  showToast: (text: string, kind?: 'info' | 'success' | 'error') => void;
  clearToast: () => void;

  openDocumentsInTabs: (
    docs: Array<{ source: LoadedSourcePdf; pages: VirtualPage[] }>
  ) => void;
  openNewDocument: (source: LoadedSourcePdf, pages: VirtualPage[]) => void;
  switchTab: (tabId: string) => void;
  stepTab: (delta: 1 | -1) => void;
  closeTab: (tabId: string) => void;

  mergeDocumentPages: (
    newSources: Array<{ source: LoadedSourcePdf; pages: VirtualPage[] }>,
    position?: MergePosition
  ) => void;
  closeDocument: () => void;
  markSaved: (filePath?: string, fileName?: string) => void;

  setActivePage: (pageId: string, multiMode?: 'single' | 'toggle' | 'range') => void;
  selectAllPages: () => void;

  rotatePages: (pageIds: string[], delta: 90 | -90) => void;
  rotateAllPages: (delta: 90 | -90) => void;
  deletePages: (pageIds: string[]) => boolean;
  reorderPages: (activeId: string, overId: string) => void;
  duplicatePage: (pageId: string) => void;

  setCropInsetsForPages: (pageIds: string[], insets: PageCropInsets | undefined) => void;
  setWatermarkConfig: (config: DocumentWatermarkConfig) => void;
  setPageNumberConfig: (config: DocumentPageNumberConfig) => void;
  setSanitizeMetadataOnSave: (sanitize: boolean) => void;

  addAnnotation: (pageId: string, annotation: PageAnnotation) => void;
  addAnnotationsBatch: (
    pageId: string,
    annotations: PageAnnotation[],
    actionLabel?: string
  ) => void;
  updateAnnotation: (
    pageId: string,
    annotationId: string,
    updater: (prev: PageAnnotation) => PageAnnotation,
    recordHistory?: boolean
  ) => void;
  commitHistoryCheckpoint: () => void;
  deleteAnnotation: (pageId: string, annotationId: string) => void;
  setSelectedAnnotation: (annotationId: string | null) => void;

  setFormFieldValue: (pageId: string, fieldName: string, value: string | boolean) => void;

  undo: () => void;
  redo: () => void;
  jumpToTimelineStep: (stepIndex: number) => void;

  setActiveTool: (tool: ToolMode) => void;
  updateToolStyles: (patch: Partial<ToolStyleSettings>) => void;
  setPendingStampImage: (stamp: DocumentStoreState['pendingStampImage']) => void;

  setZoom: (zoom: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  setFitMode: (mode: 'custom' | 'fit-width' | 'fit-page', computedZoom?: number) => void;

  toggleTheme: () => void;
  toggleNightPageFilter: () => void;
  toggleSidebar: () => void;
  toggleProperties: () => void;
  setEditModeOpen: (open: boolean) => void;
  toggleEditMode: () => void;
  setFocusMode: (on: boolean) => void;
  toggleFocusMode: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setFlattenFormsOnSave: (flatten: boolean) => void;

  setSearchOpen: (open: boolean) => void;
  setSearchResults: (query: string, matches: SearchMatch[]) => void;
  setActiveSearchIndex: (index: number) => string | null;
  stepSearchMatch: (delta: 1 | -1) => string | null;

  setSignatureModalOpen: (open: boolean) => void;
  setSplitModalOpen: (open: boolean) => void;
  setGridModalOpen: (open: boolean) => void;
  setWordOcrModalOpen: (open: boolean) => void;
  setProtectModalOpen: (open: boolean) => void;
  setHistoryModalOpen: (open: boolean) => void;
  setCompressModalOpen: (open: boolean) => void;
  setWatermarkModalOpen: (open: boolean) => void;
  setConvertSuiteModalOpen: (open: boolean) => void;
  openConvertSuiteModal: (tab: ConvertSuiteTab) => void;
  setCropModalOpen: (open: boolean) => void;
  setStampModalOpen: (open: boolean) => void;
  setCompareModalOpen: (open: boolean) => void;
  setQrModalOpen: (open: boolean) => void;
  setExtractImagesModalOpen: (open: boolean) => void;
  setAutoRestoreSession: (enabled: boolean) => void;
  setAutoOcrScannedPages: (enabled: boolean) => void;
  restoreTabViewportState: (
    filePath: string,
    view: {
      activePageIndex: number;
      zoom: number;
      fitMode: 'custom' | 'fit-width' | 'fit-page';
    }
  ) => void;
  addBookmark: (title: string, pageId?: string) => void;
  updateBookmark: (
    id: string,
    patch: Partial<Pick<CustomPdfBookmark, 'title' | 'pageId'>>
  ) => void;
  deleteBookmark: (id: string) => void;
  moveBookmark: (id: string, direction: -1 | 1) => void;
  setUpdateModalOpen: (open: boolean) => void;
  dismissUpdateBanner: () => void;
  skipUpdateVersion: (version: string) => void;
  checkForUpdates: (options?: {
    silent?: boolean;
    openModalIfAvailable?: boolean;
  }) => Promise<UpdateCheckResult | null>;
  startUpdateDownload: () => Promise<void>;
  cancelUpdateDownload: () => Promise<void>;
  installDownloadedUpdate: () => Promise<void>;
  setUpdateDownloadProgress: (progress: UpdateDownloadProgress | null) => void;
  setSecurityConfig: (config: PdfSecurityConfig) => void;
  addSavedSignature: (dataUrl: string) => void;
  removeSavedSignature: (dataUrl: string) => void;
}

function syncActiveFieldsIntoTabs(
  tabs: DocumentTabSession[],
  activeTabId: string | null,
  patch: Partial<DocumentTabSession>
): DocumentTabSession[] {
  if (!activeTabId) return tabs;
  return tabs.map((t) => (t.id === activeTabId ? { ...t, ...patch } : t));
}

function extractCurrentTabSnapshot(state: DocumentStoreState): Partial<DocumentTabSession> {
  return {
    documentName: state.documentName,
    currentFilePath: state.currentFilePath,
    isDirty: state.isDirty,
    sources: state.sources,
    pages: state.pages,
    past: state.past,
    future: state.future,
    currentActionLabel: state.currentActionLabel,
    currentActionTimestamp: state.currentActionTimestamp,
    activePageId: state.activePageId,
    selectedPageIds: state.selectedPageIds,
    selectedAnnotationId: state.selectedAnnotationId,
    zoom: state.zoom,
    fitMode: state.fitMode,
    securityConfig: state.securityConfig,
    watermarkConfig: state.watermarkConfig,
    pageNumberConfig: state.pageNumberConfig,
    customBookmarks: state.customBookmarks,
    sanitizeMetadataOnSave: state.sanitizeMetadataOnSave,
  };
}

function tabToTopLevelFields(tab: DocumentTabSession) {
  return {
    activeTabId: tab.id,
    sources: tab.sources,
    pages: tab.pages,
    documentName: tab.documentName,
    currentFilePath: tab.currentFilePath,
    isDirty: tab.isDirty,
    past: tab.past,
    future: tab.future,
    currentActionLabel: tab.currentActionLabel,
    currentActionTimestamp: tab.currentActionTimestamp,
    activePageId: tab.activePageId,
    selectedPageIds: tab.selectedPageIds,
    selectedAnnotationId: tab.selectedAnnotationId,
    zoom: tab.zoom,
    fitMode: tab.fitMode,
    securityConfig: tab.securityConfig,
    watermarkConfig: tab.watermarkConfig,
    pageNumberConfig: tab.pageNumberConfig,
    customBookmarks: tab.customBookmarks,
    sanitizeMetadataOnSave: tab.sanitizeMetadataOnSave,
  };
}

export const useDocumentStore = create<DocumentStoreState>((set, get) => {
  const pushSnapshot = (): HistorySnapshot => {
    const s = get();
    return {
      pages: clonePages(s.pages),
      activePageId: s.activePageId,
      selectedPageIds: [...s.selectedPageIds],
      watermarkConfig: { ...s.watermarkConfig },
      pageNumberConfig: { ...s.pageNumberConfig },
      customBookmarks: s.customBookmarks.map((b) => ({ ...b })),
      actionLabel: s.currentActionLabel || 'Kondisi Awal Dokumen',
      timestamp: s.currentActionTimestamp || Date.now(),
    };
  };

  const setActiveTabMutation = (patch: Partial<DocumentStoreState>) => {
    set((s) => {
      const merged = { ...s, ...patch } as DocumentStoreState;
      const updatedTabs = syncActiveFieldsIntoTabs(
        s.tabs,
        s.activeTabId,
        extractCurrentTabSnapshot(merged)
      );
      if (
        'currentFilePath' in patch ||
        'activePageId' in patch ||
        'zoom' in patch ||
        'fitMode' in patch
      ) {
        saveSessionTabsToStorage(updatedTabs, s.activeTabId);
      }
      return {
        ...patch,
        tabs: updatedTabs,
      };
    });
  };

  return {
    tabs: [],
    activeTabId: null,

    sources: new Map(),
    pages: [],
    documentName: '',
    currentFilePath: undefined,
    isDirty: false,

    past: [],
    future: [],
    currentActionLabel: 'Kondisi Awal Dokumen',
    currentActionTimestamp: Date.now(),

    activePageId: null,
    selectedPageIds: [],
    selectedAnnotationId: null,
    securityConfig: createDefaultSecurityConfig(),
    watermarkConfig: createDefaultWatermarkConfig(),
    pageNumberConfig: createDefaultPageNumberConfig(),
    customBookmarks: [],
    sanitizeMetadataOnSave: false,

    activeTool: 'select',
    toolStyles: {
      textColor: '#15161b',
      textBgColor: 'transparent',
      fontSizePt: 14,
      fontFamily: 'Helvetica',
      bold: false,
      italic: false,
      whiteoutColor: '#ffffff',
      highlightColor: '#fde047',
      highlightOpacity: 0.38,
      drawColor: '#dc2626',
      drawStrokeWidthPt: 2.5,
      shapeColor: '#15161b',
      shapeFillColor: 'transparent',
      shapeStrokeWidthPt: 2.2,
      noteColor: '#ffd8c2',
      redactColor: '#000000',
    },
    pendingStampImage: null,

    zoom: 1.15,
    fitMode: 'fit-width',
    theme: loadInitialTheme(),
    nightPageFilter: false,
    sidebarOpen: true,
    propertiesOpen: false,
    propertiesPinnedByUser: false,
    editModeOpen: false,
    focusMode: false,
    commandPaletteOpen: false,
    flattenFormsOnSave: false,
    autoRestoreSession: loadAutoRestorePref(),
    autoOcrScannedPages: loadAutoOcrScanPref(),

    searchOpen: false,
    searchQuery: '',
    searchMatches: [],
    activeSearchIndex: 0,

    signatureModalOpen: false,
    splitModalOpen: false,
    gridModalOpen: false,
    wordOcrModalOpen: false,
    protectModalOpen: false,
    historyModalOpen: false,
    compressModalOpen: false,
    watermarkModalOpen: false,
    convertSuiteModalOpen: false,
    convertSuiteTab: 'excel',
    cropModalOpen: false,
    stampModalOpen: false,
    compareModalOpen: false,
    qrModalOpen: false,
    extractImagesModalOpen: false,
    updateModalOpen: false,
    updateChecking: false,
    updateInfo: null,
    updateBannerDismissed: false,
    skippedUpdateVersion: loadSkippedUpdateVersion(),
    updateDownloading: false,
    updateDownloadProgress: null,
    updateDownloadedPath: null,
    updateError: null,
    savedSignatures: loadSavedSignatures(),

    toastMessage: null,

    showToast: (text, kind = 'info') => {
      set({ toastMessage: { text, kind } });
    },
    clearToast: () => set({ toastMessage: null }),

    openDocumentsInTabs: (docs) => {
      if (docs.length === 0) return;
      const state = get();

      let nextTabs = syncActiveFieldsIntoTabs(
        state.tabs,
        state.activeTabId,
        extractCurrentTabSnapshot(state)
      );

      let targetTabToFocus: DocumentTabSession | null = null;

      for (const item of docs) {
        const existingSamePath =
          item.source.filePath &&
          nextTabs.find(
            (t) =>
              t.currentFilePath &&
              t.currentFilePath.toLowerCase() === item.source.filePath!.toLowerCase()
          );

        if (existingSamePath) {
          releasePdfSourceCache(item.source.id);
          targetTabToFocus = existingSamePath;
          continue;
        }

        const srcMap = new Map<string, LoadedSourcePdf>();
        srcMap.set(item.source.id, item.source);
        const firstPageId = item.pages[0]?.id ?? null;

        const newTab: DocumentTabSession = {
          id: `tab_${crypto.randomUUID()}`,
          documentName: item.source.fileName,
          currentFilePath: item.source.filePath,
          isDirty: false,
          sources: srcMap,
          pages: item.pages,
          past: [],
          future: [],
          currentActionLabel: 'Buka Dokumen',
          currentActionTimestamp: Date.now(),
          activePageId: firstPageId,
          selectedPageIds: firstPageId ? [firstPageId] : [],
          selectedAnnotationId: null,
          zoom: 1.15,
          fitMode: 'fit-width',
          securityConfig: createDefaultSecurityConfig(item.source.openPassword),
          watermarkConfig: createDefaultWatermarkConfig(),
          pageNumberConfig: createDefaultPageNumberConfig(),
          customBookmarks: seedCustomBookmarksFromOutline(item.source.outline, item.pages),
          sanitizeMetadataOnSave: false,
        };

        nextTabs = [...nextTabs, newTab];
        targetTabToFocus = newTab;
      }

      if (!targetTabToFocus) return;

      saveSessionTabsToStorage(nextTabs, targetTabToFocus.id);

      set({
        tabs: nextTabs,
        ...tabToTopLevelFields(targetTabToFocus),
        activeTool: 'select',
        pendingStampImage: null,
        searchMatches: [],
        searchQuery: '',
      });
    },

    openNewDocument: (source, pages) => {
      get().openDocumentsInTabs([{ source, pages }]);
    },

    switchTab: (tabId) => {
      const state = get();
      if (state.activeTabId === tabId) return;
      const syncedTabs = syncActiveFieldsIntoTabs(
        state.tabs,
        state.activeTabId,
        extractCurrentTabSnapshot(state)
      );
      const target = syncedTabs.find((t) => t.id === tabId);
      if (!target) return;

      saveSessionTabsToStorage(syncedTabs, target.id);

      set({
        tabs: syncedTabs,
        ...tabToTopLevelFields(target),
        pendingStampImage: null,
        searchMatches: [],
        searchQuery: '',
      });
    },

    stepTab: (delta) => {
      const state = get();
      if (state.tabs.length <= 1 || !state.activeTabId) return;
      const idx = state.tabs.findIndex((t) => t.id === state.activeTabId);
      if (idx < 0) return;
      const nextIdx = (idx + delta + state.tabs.length) % state.tabs.length;
      state.switchTab(state.tabs[nextIdx].id);
    },

    closeTab: (tabId) => {
      const state = get();
      const syncedTabs = syncActiveFieldsIntoTabs(
        state.tabs,
        state.activeTabId,
        extractCurrentTabSnapshot(state)
      );
      const closingIdx = syncedTabs.findIndex((t) => t.id === tabId);
      if (closingIdx < 0) return;

      const closingTab = syncedTabs[closingIdx];
      const remainingTabs = syncedTabs.filter((t) => t.id !== tabId);

      const stillUsedSourceIds = new Set<string>();
      for (const t of remainingTabs) {
        for (const sid of t.sources.keys()) {
          stillUsedSourceIds.add(sid);
        }
      }
      for (const sid of closingTab.sources.keys()) {
        if (!stillUsedSourceIds.has(sid)) {
          releasePdfSourceCache(sid);
        }
      }

      if (remainingTabs.length === 0) {
        saveSessionTabsToStorage([], null);
        set({
          tabs: [],
          activeTabId: null,
          sources: new Map(),
          pages: [],
          documentName: '',
          currentFilePath: undefined,
          isDirty: false,
          past: [],
          future: [],
          currentActionLabel: 'Kondisi Awal Dokumen',
          currentActionTimestamp: Date.now(),
          activePageId: null,
          selectedPageIds: [],
          selectedAnnotationId: null,
          securityConfig: createDefaultSecurityConfig(),
          watermarkConfig: createDefaultWatermarkConfig(),
          pageNumberConfig: createDefaultPageNumberConfig(),
          customBookmarks: [],
          sanitizeMetadataOnSave: false,
          pendingStampImage: null,
          searchMatches: [],
          searchQuery: '',
        });
        return;
      }

      if (state.activeTabId && state.activeTabId !== tabId) {
        saveSessionTabsToStorage(remainingTabs, state.activeTabId);
        set({ tabs: remainingTabs });
        return;
      }

      const nextFocusTab =
        remainingTabs[Math.min(closingIdx, remainingTabs.length - 1)];
      saveSessionTabsToStorage(remainingTabs, nextFocusTab.id);
      set({
        tabs: remainingTabs,
        ...tabToTopLevelFields(nextFocusTab),
        pendingStampImage: null,
        searchMatches: [],
        searchQuery: '',
      });
    },

    mergeDocumentPages: (incoming, position = 'end') => {
      if (incoming.length === 0) return;
      const state = get();

      if (state.pages.length === 0 || !state.activeTabId) {
        const nextSources = new Map<string, LoadedSourcePdf>();
        const allPages: VirtualPage[] = [];
        const seededBookmarks: CustomPdfBookmark[] = [];
        for (const item of incoming) {
          nextSources.set(item.source.id, item.source);
          allPages.push(...item.pages);
          seededBookmarks.push(
            ...seedCustomBookmarksFromOutline(item.source.outline, item.pages)
          );
        }
        const firstId = allPages[0]?.id ?? null;
        const newTab: DocumentTabSession = {
          id: `tab_${crypto.randomUUID()}`,
          documentName:
            incoming.length > 1
              ? `Gabungan-${incoming[0].source.fileName}`
              : incoming[0].source.fileName,
          currentFilePath: incoming.length === 1 ? incoming[0].source.filePath : undefined,
          isDirty: incoming.length > 1,
          sources: nextSources,
          pages: allPages,
          past: [],
          future: [],
          currentActionLabel: 'Gabung Dokumen PDF',
          currentActionTimestamp: Date.now(),
          activePageId: firstId,
          selectedPageIds: firstId ? [firstId] : [],
          selectedAnnotationId: null,
          zoom: 1.15,
          fitMode: 'fit-width',
          securityConfig: createDefaultSecurityConfig(),
          watermarkConfig: createDefaultWatermarkConfig(),
          pageNumberConfig: createDefaultPageNumberConfig(),
          customBookmarks: seededBookmarks,
          sanitizeMetadataOnSave: false,
        };

        saveSessionTabsToStorage([newTab], newTab.id);
        set({
          tabs: [newTab],
          ...tabToTopLevelFields(newTab),
        });
        return;
      }

      const snap = pushSnapshot();
      const nextSources = new Map(state.sources);
      const addedPages: VirtualPage[] = [];
      const incomingBookmarks: CustomPdfBookmark[] = [];
      for (const item of incoming) {
        nextSources.set(item.source.id, item.source);
        addedPages.push(...item.pages);
        incomingBookmarks.push(
          ...seedCustomBookmarksFromOutline(item.source.outline, item.pages)
        );
      }

      let nextPages: VirtualPage[];
      if (position === 'start') {
        nextPages = [...addedPages, ...state.pages];
      } else if (position === 'after-active' && state.activePageId) {
        const idx = state.pages.findIndex((p) => p.id === state.activePageId);
        if (idx >= 0) {
          nextPages = [
            ...state.pages.slice(0, idx + 1),
            ...addedPages,
            ...state.pages.slice(idx + 1),
          ];
        } else {
          nextPages = [...state.pages, ...addedPages];
        }
      } else {
        nextPages = [...state.pages, ...addedPages];
      }

      const focusId = addedPages[0]?.id ?? state.activePageId;
      setActiveTabMutation({
        sources: nextSources,
        pages: nextPages,
        customBookmarks: [...state.customBookmarks, ...incomingBookmarks],
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: `Gabung PDF (+${addedPages.length} hal)`,
        currentActionTimestamp: Date.now(),
        isDirty: true,
        activePageId: focusId,
        selectedPageIds: addedPages.map((p) => p.id),
      });
    },

    closeDocument: () => {
      const s = get();
      if (s.activeTabId) {
        s.closeTab(s.activeTabId);
      }
    },

    markSaved: (filePath, fileName) => {
      const s = get();
      setActiveTabMutation({
        isDirty: false,
        currentFilePath: filePath ?? s.currentFilePath,
        documentName: fileName ?? s.documentName,
      });
    },

    setActivePage: (pageId, multiMode = 'single') => {
      const state = get();
      if (multiMode === 'toggle') {
        const exists = state.selectedPageIds.includes(pageId);
        const nextSel = exists
          ? state.selectedPageIds.length > 1
            ? state.selectedPageIds.filter((id) => id !== pageId)
            : state.selectedPageIds
          : [...state.selectedPageIds, pageId];
        setActiveTabMutation({
          activePageId: pageId,
          selectedPageIds: nextSel,
          selectedAnnotationId: null,
        });
        return;
      }

      if (multiMode === 'range' && state.activePageId) {
        const idxA = state.pages.findIndex((p) => p.id === state.activePageId);
        const idxB = state.pages.findIndex((p) => p.id === pageId);
        if (idxA >= 0 && idxB >= 0) {
          const lo = Math.min(idxA, idxB);
          const hi = Math.max(idxA, idxB);
          const rangeIds = state.pages.slice(lo, hi + 1).map((p) => p.id);
          setActiveTabMutation({
            selectedPageIds: rangeIds,
            selectedAnnotationId: null,
          });
          return;
        }
      }

      setActiveTabMutation({
        activePageId: pageId,
        selectedPageIds: [pageId],
        selectedAnnotationId: null,
      });
    },

    selectAllPages: () => {
      setActiveTabMutation({
        selectedPageIds: get().pages.map((p) => p.id),
      });
    },

    rotatePages: (pageIds, delta) => {
      const state = get();
      const targetSet = new Set(pageIds);
      if (targetSet.size === 0) return;

      const snap = pushSnapshot();
      const nextPages = state.pages.map((p) => {
        if (!targetSet.has(p.id)) return p;
        const nextAdded: RotationAngle = normalizeRotation(p.addedRotation + delta);
        const rotatedAnnots = p.annotations.map((a) => rotateAnnotationWithPage(a, delta));
        const rotatedCrop = rotateCropInsets(p.cropInsets, delta);
        return {
          ...p,
          addedRotation: nextAdded,
          cropInsets: rotatedCrop,
          annotations: rotatedAnnots,
        };
      });

      setActiveTabMutation({
        pages: nextPages,
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: `Putar ${targetSet.size} halaman (${delta > 0 ? '+90°' : '-90°'})`,
        currentActionTimestamp: Date.now(),
        isDirty: true,
      });
    },

    rotateAllPages: (delta) => {
      const ids = get().pages.map((p) => p.id);
      get().rotatePages(ids, delta);
    },

    deletePages: (pageIds) => {
      const state = get();
      const removeSet = new Set(pageIds);
      if (removeSet.size === 0) return false;
      if (removeSet.size >= state.pages.length) {
        state.showToast('Dokumen minimal harus menyisakan 1 halaman.', 'error');
        return false;
      }

      const snap = pushSnapshot();
      const firstRemovedIdx = state.pages.findIndex((p) => removeSet.has(p.id));
      const nextPages = state.pages.filter((p) => !removeSet.has(p.id));
      const fallbackIdx = Math.min(Math.max(0, firstRemovedIdx), nextPages.length - 1);
      const nextActive =
        state.activePageId && !removeSet.has(state.activePageId)
          ? state.activePageId
          : nextPages[fallbackIdx]?.id ?? null;

      setActiveTabMutation({
        pages: nextPages,
        customBookmarks: state.customBookmarks.filter((b) => !removeSet.has(b.pageId)),
        activePageId: nextActive,
        selectedPageIds: nextActive ? [nextActive] : [],
        selectedAnnotationId: null,
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: `Hapus ${removeSet.size} halaman`,
        currentActionTimestamp: Date.now(),
        isDirty: true,
      });
      return true;
    },

    reorderPages: (activeId, overId) => {
      if (activeId === overId) return;
      const state = get();
      const oldIdx = state.pages.findIndex((p) => p.id === activeId);
      const newIdx = state.pages.findIndex((p) => p.id === overId);
      if (oldIdx < 0 || newIdx < 0) return;

      const snap = pushSnapshot();
      const next = [...state.pages];
      const [moved] = next.splice(oldIdx, 1);
      next.splice(newIdx, 0, moved);

      setActiveTabMutation({
        pages: next,
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: `Pindah halaman ${oldIdx + 1} ke ${newIdx + 1}`,
        currentActionTimestamp: Date.now(),
        isDirty: true,
      });
    },

    duplicatePage: (pageId) => {
      const state = get();
      const idx = state.pages.findIndex((p) => p.id === pageId);
      if (idx < 0) return;

      const snap = pushSnapshot();
      const target = state.pages[idx];
      const cloned: VirtualPage = {
        ...target,
        id: `page_${crypto.randomUUID()}`,
        cropInsets: target.cropInsets ? { ...target.cropInsets } : undefined,
        annotations: target.annotations.map((a) => ({
          ...(a.type === 'draw' ? { ...a, points: a.points.map((pt) => ({ ...pt })) } : a),
          id: `ann_${crypto.randomUUID()}`,
        })),
        formValues: { ...target.formValues },
      };

      const next = [
        ...state.pages.slice(0, idx + 1),
        cloned,
        ...state.pages.slice(idx + 1),
      ];

      setActiveTabMutation({
        pages: next,
        activePageId: cloned.id,
        selectedPageIds: [cloned.id],
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: `Duplikat halaman ${idx + 1}`,
        currentActionTimestamp: Date.now(),
        isDirty: true,
      });
    },

    setCropInsetsForPages: (pageIds, insets) => {
      const state = get();
      const targetSet = new Set(pageIds);
      if (targetSet.size === 0) return;

      const snap = pushSnapshot();
      const nextPages = state.pages.map((p) =>
        targetSet.has(p.id)
          ? { ...p, cropInsets: insets ? { ...insets } : undefined }
          : p
      );

      setActiveTabMutation({
        pages: nextPages,
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: insets
          ? `Potong margin (${targetSet.size} hal)`
          : `Reset margin crop (${targetSet.size} hal)`,
        currentActionTimestamp: Date.now(),
        isDirty: true,
      });
    },

    setWatermarkConfig: (config) => {
      const state = get();
      const snap = pushSnapshot();
      setActiveTabMutation({
        watermarkConfig: { ...config },
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: config.enabled ? 'Pasang Watermark' : 'Hapus Watermark',
        currentActionTimestamp: Date.now(),
        isDirty: true,
      });
    },

    setPageNumberConfig: (config) => {
      const state = get();
      const snap = pushSnapshot();
      setActiveTabMutation({
        pageNumberConfig: { ...config },
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: config.enabled
          ? 'Pasang Nomor Halaman'
          : 'Nonaktifkan Nomor Halaman',
        currentActionTimestamp: Date.now(),
        isDirty: true,
      });
    },

    setSanitizeMetadataOnSave: (sanitize) => {
      setActiveTabMutation({
        sanitizeMetadataOnSave: sanitize,
        isDirty: true,
      });
    },

    addAnnotation: (pageId, annotation) => {
      const state = get();
      const snap = pushSnapshot();
      const nextPages = state.pages.map((p) =>
        p.id === pageId ? { ...p, annotations: [...p.annotations, annotation] } : p
      );
      const labelMap: Record<PageAnnotation['type'], string> = {
        text:
          annotation.type === 'text' && annotation.isDirectEdit
            ? 'Ubah Teks PDF Langsung'
            : 'Tambah Teks',
        link: 'Tambah Tautan (Hyperlink)',
        whiteout: 'Tambah Whiteout',
        highlight: 'Tambah Highlight',
        draw: 'Tambah Coretan',
        rect: 'Tambah Bentuk Kotak',
        ellipse: 'Tambah Bentuk Lingkaran',
        arrow: 'Tambah Panah Penunjuk',
        note: 'Tambah Sticky Note',
        redact: 'Tandai Sensor Permanen (Redact)',
        image:
          annotation.type === 'image' && annotation.isSignature
            ? 'Tambah Tanda Tangan'
            : annotation.type === 'image' && annotation.isStamp
              ? 'Tempel Stempel Bisnis'
              : 'Tambah Gambar',
      };
      setActiveTabMutation({
        pages: nextPages,
        selectedAnnotationId: annotation.id,
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: labelMap[annotation.type],
        currentActionTimestamp: Date.now(),
        isDirty: true,
      });
    },

    addAnnotationsBatch: (pageId, annotations, actionLabel) => {
      if (annotations.length === 0) return;
      const state = get();
      const snap = pushSnapshot();
      const nextPages = state.pages.map((p) =>
        p.id === pageId
          ? { ...p, annotations: [...p.annotations, ...annotations] }
          : p
      );
      setActiveTabMutation({
        pages: nextPages,
        selectedAnnotationId: null,
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: actionLabel || 'Tambah Anotasi dari Seleksi Teks',
        currentActionTimestamp: Date.now(),
        isDirty: true,
      });
    },

    commitHistoryCheckpoint: () => {
      const state = get();
      const snap = pushSnapshot();
      setActiveTabMutation({
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: 'Geser / Ubah Ukuran Objek',
        currentActionTimestamp: Date.now(),
      });
    },

    updateAnnotation: (pageId, annotationId, updater, recordHistory = false) => {
      const state = get();
      const snap = recordHistory ? pushSnapshot() : null;
      const nextPages = state.pages.map((p) => {
        if (p.id !== pageId) return p;
        return {
          ...p,
          annotations: p.annotations.map((a) => (a.id === annotationId ? updater(a) : a)),
        };
      });

      setActiveTabMutation({
        pages: nextPages,
        ...(snap
          ? {
              past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
              future: [],
              currentActionLabel: 'Ubah Properti Objek',
              currentActionTimestamp: Date.now(),
            }
          : {}),
        isDirty: true,
      });
    },

    deleteAnnotation: (pageId, annotationId) => {
      const state = get();
      const snap = pushSnapshot();
      const nextPages = state.pages.map((p) =>
        p.id === pageId
          ? { ...p, annotations: p.annotations.filter((a) => a.id !== annotationId) }
          : p
      );
      setActiveTabMutation({
        pages: nextPages,
        selectedAnnotationId:
          state.selectedAnnotationId === annotationId ? null : state.selectedAnnotationId,
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: 'Hapus Objek Anotasi',
        currentActionTimestamp: Date.now(),
        isDirty: true,
      });
    },

    setSelectedAnnotation: (annotationId) => {
      const s = get();
      const shouldShowProps =
        annotationId !== null
          ? !s.focusMode
          : s.propertiesPinnedByUser ||
            (s.editModeOpen && s.activeTool !== 'select' && s.activeTool !== 'pan');
      setActiveTabMutation({
        selectedAnnotationId: annotationId,
        propertiesOpen: shouldShowProps,
      });
    },

    setFormFieldValue: (pageId, fieldName, value) => {
      const state = get();
      const targetPage = state.pages.find((p) => p.id === pageId);
      if (!targetPage) return;

      const nextPages = state.pages.map((p) => {
        if (p.sourceDocId !== targetPage.sourceDocId) return p;
        if (p.id !== pageId && !(fieldName in p.formValues)) return p;
        return {
          ...p,
          formValues: {
            ...p.formValues,
            [fieldName]: value,
          },
        };
      });

      setActiveTabMutation({
        pages: nextPages,
        isDirty: true,
      });
    },

    undo: () => {
      const state = get();
      if (state.past.length === 0) return;
      const prev = state.past[state.past.length - 1];
      const currentSnap = pushSnapshot();
      setActiveTabMutation({
        pages: prev.pages,
        activePageId: prev.activePageId,
        selectedPageIds: prev.selectedPageIds,
        watermarkConfig: prev.watermarkConfig,
        pageNumberConfig: prev.pageNumberConfig,
        customBookmarks: prev.customBookmarks,
        selectedAnnotationId: null,
        past: state.past.slice(0, -1),
        future: [currentSnap, ...state.future.slice(0, MAX_HISTORY - 1)],
        currentActionLabel: prev.actionLabel,
        currentActionTimestamp: prev.timestamp,
        isDirty: true,
      });
    },

    redo: () => {
      const state = get();
      if (state.future.length === 0) return;
      const next = state.future[0];
      const currentSnap = pushSnapshot();
      setActiveTabMutation({
        pages: next.pages,
        activePageId: next.activePageId,
        selectedPageIds: next.selectedPageIds,
        watermarkConfig: next.watermarkConfig,
        pageNumberConfig: next.pageNumberConfig,
        customBookmarks: next.customBookmarks,
        selectedAnnotationId: null,
        past: [...state.past.slice(-(MAX_HISTORY - 1)), currentSnap],
        future: state.future.slice(1),
        currentActionLabel: next.actionLabel,
        currentActionTimestamp: next.timestamp,
        isDirty: true,
      });
    },

    jumpToTimelineStep: (stepIndex) => {
      const currentIdx = get().past.length;
      if (stepIndex === currentIdx || stepIndex < 0) return;
      if (stepIndex < currentIdx) {
        const stepsBack = currentIdx - stepIndex;
        for (let i = 0; i < stepsBack; i++) {
          get().undo();
        }
      } else {
        const stepsForward = stepIndex - currentIdx;
        for (let i = 0; i < stepsForward; i++) {
          get().redo();
        }
      }
    },

    setActiveTool: (tool) =>
      set((s) => {
        const isEditingTool = tool !== 'select' && tool !== 'pan';
        return {
          activeTool: tool,
          editModeOpen: isEditingTool ? true : s.editModeOpen,
          focusMode: isEditingTool ? false : s.focusMode,
          propertiesOpen: isEditingTool
            ? true
            : s.propertiesPinnedByUser || s.selectedAnnotationId !== null,
          selectedAnnotationId: tool === 'select' ? s.selectedAnnotationId : null,
          pendingStampImage:
            tool === 'image' || tool === 'signature' || tool === 'stamp'
              ? s.pendingStampImage
              : null,
        };
      }),

    updateToolStyles: (patch) =>
      set((s) => ({
        toolStyles: { ...s.toolStyles, ...patch },
      })),

    setPendingStampImage: (stamp) => set({ pendingStampImage: stamp }),

    setZoom: (zoom) => {
      const clamped = Math.min(3.5, Math.max(0.35, Number(zoom.toFixed(2))));
      setActiveTabMutation({ zoom: clamped, fitMode: 'custom' });
    },

    zoomIn: () => {
      const next = Math.min(3.5, Number((get().zoom + 0.15).toFixed(2)));
      setActiveTabMutation({ zoom: next, fitMode: 'custom' });
    },

    zoomOut: () => {
      const next = Math.max(0.35, Number((get().zoom - 0.15).toFixed(2)));
      setActiveTabMutation({ zoom: next, fitMode: 'custom' });
    },

    setFitMode: (mode, computedZoom) => {
      const s = get();
      setActiveTabMutation({
        fitMode: mode,
        zoom: computedZoom
          ? Math.min(3.5, Math.max(0.35, Number(computedZoom.toFixed(2))))
          : s.zoom,
      });
    },

    toggleTheme: () => {
      const next = get().theme === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Abaikan
      }
      document.documentElement.setAttribute('data-theme', next);
      set({ theme: next });
    },

    toggleNightPageFilter: () => set((s) => ({ nightPageFilter: !s.nightPageFilter })),
    toggleSidebar: () =>
      set((s) => ({
        sidebarOpen: !s.sidebarOpen,
        focusMode: false,
      })),
    toggleProperties: () =>
      set((s) => {
        const nextOpen = !s.propertiesOpen;
        return {
          propertiesOpen: nextOpen,
          propertiesPinnedByUser: nextOpen,
          focusMode: nextOpen ? false : s.focusMode,
        };
      }),
    setEditModeOpen: (open) =>
      set((s) => ({
        editModeOpen: open,
        focusMode: open ? false : s.focusMode,
        activeTool: open ? s.activeTool : 'select',
        pendingStampImage: open ? s.pendingStampImage : null,
        selectedAnnotationId: open ? s.selectedAnnotationId : null,
        propertiesOpen: open
          ? s.propertiesOpen || s.activeTool !== 'select'
          : s.propertiesPinnedByUser,
      })),
    toggleEditMode: () => {
      const next = !get().editModeOpen;
      get().setEditModeOpen(next);
    },
    setFocusMode: (on) =>
      set((s) => ({
        focusMode: on,
        ...(on
          ? {
              editModeOpen: false,
              activeTool: 'select' as ToolMode,
              pendingStampImage: null,
              selectedAnnotationId: null,
            }
          : {}),
      })),
    toggleFocusMode: () => {
      const next = !get().focusMode;
      get().setFocusMode(next);
    },
    setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
    setFlattenFormsOnSave: (flatten) => set({ flattenFormsOnSave: flatten }),

    setSearchOpen: (open) => set({ searchOpen: open }),
    setSearchResults: (query, matches) =>
      set({
        searchQuery: query,
        searchMatches: matches,
        activeSearchIndex: 0,
      }),
    setActiveSearchIndex: (index) => {
      const state = get();
      if (index < 0 || index >= state.searchMatches.length) return null;
      const match = state.searchMatches[index];
      setActiveTabMutation({
        activePageId: match.virtualPageId,
        selectedPageIds: [match.virtualPageId],
      });
      set({ activeSearchIndex: index });
      return match.virtualPageId;
    },
    stepSearchMatch: (delta) => {
      const state = get();
      if (state.searchMatches.length === 0) return null;
      const nextIdx =
        (state.activeSearchIndex + delta + state.searchMatches.length) %
        state.searchMatches.length;
      const match = state.searchMatches[nextIdx];
      setActiveTabMutation({
        activePageId: match.virtualPageId,
        selectedPageIds: [match.virtualPageId],
      });
      set({ activeSearchIndex: nextIdx });
      return match.virtualPageId;
    },

    setSignatureModalOpen: (open) => set({ signatureModalOpen: open }),
    setSplitModalOpen: (open) => set({ splitModalOpen: open }),
    setGridModalOpen: (open) => set({ gridModalOpen: open }),
    setWordOcrModalOpen: (open) => set({ wordOcrModalOpen: open }),
    setProtectModalOpen: (open) => set({ protectModalOpen: open }),
    setHistoryModalOpen: (open) => set({ historyModalOpen: open }),
    setCompressModalOpen: (open) => set({ compressModalOpen: open }),
    setWatermarkModalOpen: (open) => set({ watermarkModalOpen: open }),
    setConvertSuiteModalOpen: (open) => set({ convertSuiteModalOpen: open }),
    openConvertSuiteModal: (tab) =>
      set({ convertSuiteTab: tab, convertSuiteModalOpen: true }),
    setCropModalOpen: (open) => set({ cropModalOpen: open }),
    setStampModalOpen: (open) => set({ stampModalOpen: open }),
    setCompareModalOpen: (open) => set({ compareModalOpen: open }),
    setQrModalOpen: (open) => set({ qrModalOpen: open }),
    setExtractImagesModalOpen: (open) => set({ extractImagesModalOpen: open }),
    setAutoRestoreSession: (enabled) => {
      try {
        localStorage.setItem(AUTORESTORE_PREF_KEY, enabled ? '1' : '0');
      } catch {
        // Abaikan
      }
      set({ autoRestoreSession: enabled });
    },
    setAutoOcrScannedPages: (enabled) => {
      try {
        localStorage.setItem(AUTO_OCR_SCAN_PREF_KEY, enabled ? '1' : '0');
      } catch {
        // Abaikan
      }
      set({ autoOcrScannedPages: enabled });
    },
    restoreTabViewportState: (filePath, view) => {
      const state = get();
      const lower = filePath.toLowerCase();
      const updatedTabs = state.tabs.map((t) => {
        if (!t.currentFilePath || t.currentFilePath.toLowerCase() !== lower) return t;
        const clampedIdx = Math.max(0, Math.min(t.pages.length - 1, view.activePageIndex));
        const targetPageId = t.pages[clampedIdx]?.id ?? t.activePageId;
        return {
          ...t,
          activePageId: targetPageId,
          selectedPageIds: targetPageId ? [targetPageId] : [],
          zoom: view.zoom,
          fitMode: view.fitMode,
        };
      });

      const activeTab = updatedTabs.find((t) => t.id === state.activeTabId);
      saveSessionTabsToStorage(updatedTabs, state.activeTabId);
      set({
        tabs: updatedTabs,
        ...(activeTab ? tabToTopLevelFields(activeTab) : {}),
      });
    },
    addBookmark: (title, pageId) => {
      const state = get();
      const cleanTitle = title.trim();
      const targetPageId = pageId || state.activePageId || state.pages[0]?.id;
      if (!cleanTitle || !targetPageId) return;

      const snap = pushSnapshot();
      const newBookmark: CustomPdfBookmark = {
        id: `bm_${crypto.randomUUID()}`,
        title: cleanTitle,
        pageId: targetPageId,
      };
      setActiveTabMutation({
        customBookmarks: [...state.customBookmarks, newBookmark],
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: `Tambah Bookmark "${cleanTitle}"`,
        currentActionTimestamp: Date.now(),
        isDirty: true,
      });
    },
    updateBookmark: (id, patch) => {
      const state = get();
      const snap = pushSnapshot();
      const next = state.customBookmarks.map((b) =>
        b.id === id
          ? {
              ...b,
              ...(patch.title !== undefined ? { title: patch.title } : {}),
              ...(patch.pageId !== undefined ? { pageId: patch.pageId } : {}),
            }
          : b
      );
      setActiveTabMutation({
        customBookmarks: next,
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: 'Ubah Bookmark Daftar Isi',
        currentActionTimestamp: Date.now(),
        isDirty: true,
      });
    },
    deleteBookmark: (id) => {
      const state = get();
      const snap = pushSnapshot();
      setActiveTabMutation({
        customBookmarks: state.customBookmarks.filter((b) => b.id !== id),
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: 'Hapus Bookmark Daftar Isi',
        currentActionTimestamp: Date.now(),
        isDirty: true,
      });
    },
    moveBookmark: (id, direction) => {
      const state = get();
      const idx = state.customBookmarks.findIndex((b) => b.id === id);
      const targetIdx = idx + direction;
      if (idx < 0 || targetIdx < 0 || targetIdx >= state.customBookmarks.length) return;

      const snap = pushSnapshot();
      const next = [...state.customBookmarks];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);

      setActiveTabMutation({
        customBookmarks: next,
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
        currentActionLabel: 'Urutkan Bookmark Daftar Isi',
        currentActionTimestamp: Date.now(),
        isDirty: true,
      });
    },
    setUpdateModalOpen: (open) => set({ updateModalOpen: open }),
    dismissUpdateBanner: () => set({ updateBannerDismissed: true }),
    skipUpdateVersion: (version) => {
      try {
        localStorage.setItem(SKIPPED_UPDATE_KEY, version);
      } catch {
        // Abaikan
      }
      set({
        skippedUpdateVersion: version,
        updateBannerDismissed: true,
        updateModalOpen: false,
      });
    },
    setUpdateDownloadProgress: (progress) => set({ updateDownloadProgress: progress }),
    checkForUpdates: async (options) => {
      const silent = options?.silent ?? false;
      if (get().updateChecking) return get().updateInfo;

      set({ updateChecking: true, updateError: null });
      try {
        if (!window.electronAPI?.checkForUpdates) {
          const fallback: UpdateCheckResult = {
            status: 'up-to-date',
            currentVersion: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.2.0',
            latestVersion: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.2.0',
            hasUpdate: false,
            releaseUrl: 'https://github.com/cichil/HMW-PDF-Studio/releases',
            checkedAt: Date.now(),
            isPortableMode: false,
          };
          set({ updateChecking: false, updateInfo: fallback });
          return fallback;
        }

        const result = await window.electronAPI.checkForUpdates();
        const skipped = get().skippedUpdateVersion;
        const shouldShowBanner =
          result.hasUpdate && (!silent || result.latestVersion !== skipped);

        set({
          updateChecking: false,
          updateInfo: result,
          updateBannerDismissed: shouldShowBanner ? false : get().updateBannerDismissed,
          updateError: result.status === 'error' ? result.errorMessage ?? null : null,
          ...(options?.openModalIfAvailable && result.hasUpdate ? { updateModalOpen: true } : {}),
        });
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memeriksa pembaruan.';
        set({
          updateChecking: false,
          updateError: silent ? null : msg,
        });
        return null;
      }
    },
    startUpdateDownload: async () => {
      const info = get().updateInfo;
      if (!info?.asset || !window.electronAPI?.downloadUpdate) return;
      if (get().updateDownloading) return;

      set({
        updateDownloading: true,
        updateError: null,
        updateDownloadedPath: null,
        updateDownloadProgress: {
          percent: 0,
          transferredBytes: 0,
          totalBytes: info.asset.sizeBytes,
          bytesPerSecond: 0,
        },
      });

      const res = await window.electronAPI.downloadUpdate(info.asset);
      if (res.downloaded && res.filePath) {
        set({
          updateDownloading: false,
          updateDownloadedPath: res.filePath,
          updateError: null,
        });
        get().showToast(
          `Pembaruan v${info.latestVersion} selesai diunduh & siap dipasang!`,
          'success'
        );
      } else if (res.cancelled) {
        set({
          updateDownloading: false,
          updateDownloadProgress: null,
          updateError: null,
        });
      } else {
        set({
          updateDownloading: false,
          updateError: res.error || 'Gagal mengunduh file pembaruan.',
        });
      }
    },
    cancelUpdateDownload: async () => {
      if (window.electronAPI?.cancelUpdateDownload) {
        await window.electronAPI.cancelUpdateDownload();
      }
      set({
        updateDownloading: false,
        updateDownloadProgress: null,
      });
    },
    installDownloadedUpdate: async () => {
      const filePath = get().updateDownloadedPath;
      if (!filePath || !window.electronAPI?.installUpdateAndRestart) return;
      const res = await window.electronAPI.installUpdateAndRestart(filePath);
      if (!res.started && res.error) {
        set({ updateError: res.error });
        get().showToast(res.error, 'error');
      }
    },
    setSecurityConfig: (config) =>
      setActiveTabMutation({
        securityConfig: config,
        isDirty: true,
      }),

    addSavedSignature: (dataUrl) => {
      const state = get();
      const next = [dataUrl, ...state.savedSignatures.filter((x) => x !== dataUrl)].slice(0, 8);
      try {
        localStorage.setItem(SAVED_SIGNATURES_KEY, JSON.stringify(next));
      } catch {
        // Abaikan
      }
      set({ savedSignatures: next });
    },

    removeSavedSignature: (dataUrl) => {
      const next = get().savedSignatures.filter((x) => x !== dataUrl);
      try {
        localStorage.setItem(SAVED_SIGNATURES_KEY, JSON.stringify(next));
      } catch {
        // Abaikan
      }
      set({ savedSignatures: next });
    },
  };
});
