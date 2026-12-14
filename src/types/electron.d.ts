export interface OpenedFilePayload {
  filePath: string;
  fileName: string;
  bytes: Uint8Array;
}

export interface OpenedImagePayload {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  dataUrl: string;
}

export interface RecentFileEntry {
  filePath: string;
  fileName: string;
  openedAt: number;
  sizeBytes?: number;
  pinned?: boolean;
}

export type MenuActionType =
  | 'open'
  | 'open-history'
  | 'new-blank'
  | 'close-tab'
  | 'next-tab'
  | 'prev-tab'
  | 'merge'
  | 'save'
  | 'save-as'
  | 'print'
  | 'protect-pdf'
  | 'export-word'
  | 'export-excel'
  | 'images-to-pdf'
  | 'pdf-to-images'
  | 'searchable-pdf'
  | 'compress-pdf'
  | 'watermark-pagenum'
  | 'crop-pages'
  | 'stamp-library'
  | 'qr-generator'
  | 'extract-images'
  | 'compare-pdfs'
  | 'split'
  | 'undo'
  | 'redo'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-fit-width'
  | 'zoom-fit-page'
  | 'rotate-left'
  | 'rotate-right'
  | 'delete-page'
  | 'grid-view'
  | 'find'
  | 'command-palette'
  | 'toggle-focus'
  | 'check-updates'
  | 'toggle-theme';

export interface UpdateAssetInfo {
  fileName: string;
  downloadUrl: string;
  sizeBytes: number;
  sha256?: string;
}

export interface UpdateCheckResult {
  status: 'update-available' | 'up-to-date' | 'offline' | 'error';
  currentVersion: string;
  latestVersion: string;
  releaseName?: string;
  releaseNotes?: string;
  publishedAt?: string;
  releaseUrl: string;
  hasUpdate: boolean;
  asset?: UpdateAssetInfo;
  checkedAt: number;
  isPortableMode: boolean;
  isWindowsStore?: boolean;
  errorMessage?: string;
}

export interface UpdateDownloadProgress {
  percent: number;
  transferredBytes: number;
  totalBytes: number;
  bytesPerSecond: number;
}

export interface UpdateInstallResult {
  started: boolean;
  mode: 'portable-replace' | 'launch-new-exe';
  launchedPath?: string;
  error?: string;
}

export interface OcrWordBox {
  text: string;
  confidence: number;
  /** Pixel coordinates relative to input image */
  left: number;
  top: number;
  width: number;
  height: number;
  blockNum?: number;
  parNum?: number;
  lineNum?: number;
  wordNum?: number;
}

export interface ElectronAPI {
  openPdfDialog: (options?: { multi?: boolean; title?: string }) => Promise<OpenedFilePayload[]>;
  readPdfByPath: (filePath: string) => Promise<OpenedFilePayload | null>;
  openImageDialog: () => Promise<OpenedImagePayload | null>;
  openMultiImagesDialog: () => Promise<OpenedImagePayload[]>;
  savePdfFile: (payload: {
    bytes: Uint8Array;
    defaultPath?: string;
    forceDialog?: boolean;
  }) => Promise<{ saved: boolean; filePath?: string; fileName?: string }>;
  saveSplitFilesDialog: (payload: {
    files: Array<{ fileName: string; bytes: Uint8Array }>;
  }) => Promise<{ saved: boolean; folderPath?: string; count: number }>;
  saveBinaryFilesToFolder: (payload: {
    files: Array<{ fileName: string; bytes: Uint8Array }>;
    title?: string;
  }) => Promise<{ saved: boolean; folderPath?: string; count: number }>;
  saveDocxFile: (payload: {
    bytes: Uint8Array;
    defaultPath?: string;
  }) => Promise<{ saved: boolean; filePath?: string; fileName?: string }>;
  saveXlsxFile: (payload: {
    bytes: Uint8Array;
    defaultPath?: string;
  }) => Promise<{ saved: boolean; filePath?: string; fileName?: string }>;
  saveIcsFile: (payload: {
    content: string;
    defaultPath?: string;
  }) => Promise<{ saved: boolean; filePath?: string; fileName?: string }>;
  readSessionPdfs: (filePaths: string[]) => Promise<OpenedFilePayload[]>;
  printPdfBytes: (payload: {
    bytes: Uint8Array;
    documentName?: string;
  }) => Promise<{ printed: boolean }>;
  recognizeOcr: (payload: {
    imageBytes: Uint8Array;
    lang: 'ind+eng' | 'ind' | 'eng';
    includeWordBoxes?: boolean;
    dpi?: number;
  }) => Promise<{ text: string; confidence: number; words: OcrWordBox[] }>;
  getRecentFiles: () => Promise<RecentFileEntry[]>;
  togglePinRecentFile: (filePath: string) => Promise<RecentFileEntry[]>;
  showFileInFolder: (filePath: string) => Promise<void>;
  removeRecentFile: (filePath: string) => Promise<RecentFileEntry[]>;
  clearRecentFiles: (includePinned?: boolean) => Promise<RecentFileEntry[]>;
  setDocumentDirty: (isDirty: boolean, title?: string) => Promise<void>;
  getStartupPdf: () => Promise<OpenedFilePayload | null>;
  getPathForDroppedFile: (file: File) => string;
  onMenuAction: (callback: (action: MenuActionType) => void) => () => void;
  onOpenExternalPdf: (callback: (file: OpenedFilePayload) => void) => () => void;
  checkForUpdates: () => Promise<UpdateCheckResult>;
  downloadUpdate: (
    asset: UpdateAssetInfo
  ) => Promise<{ downloaded: boolean; filePath?: string; cancelled?: boolean; error?: string }>;
  cancelUpdateDownload: () => Promise<void>;
  installUpdateAndRestart: (filePath?: string) => Promise<UpdateInstallResult>;
  openExternalUrl: (url: string) => Promise<void>;
  onUpdateProgress: (callback: (progress: UpdateDownloadProgress) => void) => () => void;
}

declare global {
  const __APP_VERSION__: string;

  interface Window {
    electronAPI?: ElectronAPI;
  }
}
