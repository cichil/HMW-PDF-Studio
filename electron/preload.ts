import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  ElectronAPI,
  MenuActionType,
  UpdateDownloadProgress,
} from '../src/types/electron';

const api: ElectronAPI = {
  openPdfDialog: (options) => ipcRenderer.invoke('dialog:openPdfs', options),
  readPdfByPath: (filePath) => ipcRenderer.invoke('fs:readPdfByPath', filePath),
  openImageDialog: () => ipcRenderer.invoke('dialog:openImage'),
  openMultiImagesDialog: () => ipcRenderer.invoke('dialog:openMultiImages'),
  savePdfFile: (payload) => ipcRenderer.invoke('dialog:savePdf', payload),
  saveSplitFilesDialog: (payload) => ipcRenderer.invoke('dialog:saveSplitFiles', payload),
  saveBinaryFilesToFolder: (payload) => ipcRenderer.invoke('dialog:saveBinaryFilesToFolder', payload),
  saveDocxFile: (payload) => ipcRenderer.invoke('dialog:saveDocx', payload),
  saveXlsxFile: (payload) => ipcRenderer.invoke('dialog:saveXlsx', payload),
  saveIcsFile: (payload) => ipcRenderer.invoke('dialog:saveIcs', payload),
  readSessionPdfs: (filePaths) => ipcRenderer.invoke('fs:readSessionPdfs', filePaths),
  printPdfBytes: (payload) => ipcRenderer.invoke('window:printPdf', payload),
  recognizeOcr: (payload) => ipcRenderer.invoke('ocr:recognizePage', payload),
  getRecentFiles: () => ipcRenderer.invoke('recent:list'),
  togglePinRecentFile: (filePath) => ipcRenderer.invoke('recent:togglePin', filePath),
  showFileInFolder: (filePath) => ipcRenderer.invoke('shell:showInFolder', filePath),
  removeRecentFile: (filePath) => ipcRenderer.invoke('recent:remove', filePath),
  clearRecentFiles: (includePinned) => ipcRenderer.invoke('recent:clear', includePinned),
  setDocumentDirty: (isDirty, title) => ipcRenderer.invoke('window:setDirty', { isDirty, title }),
  getStartupPdf: () => ipcRenderer.invoke('app:getStartupPdf'),
  getPathForDroppedFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },
  onMenuAction: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, action: MenuActionType) => {
      callback(action);
    };
    ipcRenderer.on('menu:action', handler);
    return () => {
      ipcRenderer.removeListener('menu:action', handler);
    };
  },
  onOpenExternalPdf: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: Parameters<typeof callback>[0]
    ) => {
      callback(payload);
    };
    ipcRenderer.on('app:openPdfFromArg', handler);
    return () => {
      ipcRenderer.removeListener('app:openPdfFromArg', handler);
    };
  },
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: (asset) => ipcRenderer.invoke('update:download', asset),
  cancelUpdateDownload: () => ipcRenderer.invoke('update:cancelDownload'),
  installUpdateAndRestart: (filePath) => ipcRenderer.invoke('update:installAndRestart', filePath),
  openExternalUrl: (url) => ipcRenderer.invoke('shell:openExternal', url),
  onUpdateProgress: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, progress: UpdateDownloadProgress) => {
      callback(progress);
    };
    ipcRenderer.on('update:progress', handler);
    return () => {
      ipcRenderer.removeListener('update:progress', handler);
    };
  },
};

contextBridge.exposeInMainWorld('electronAPI', api);
