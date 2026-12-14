import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } from 'electron';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  MenuActionType,
  OpenedFilePayload,
  OpenedImagePayload,
  RecentFileEntry,
  UpdateAssetInfo,
} from '../src/types/electron';
import {
  recognizePageImageOffline,
  shutdownOcrWorker,
  type OcrLanguageCode,
} from './ocrService';
import {
  applyDownloadedUpdateAndRestart,
  cancelActiveUpdateDownload,
  checkForAppUpdates,
  downloadUpdateAsset,
} from './updateService';

let mainWindow: BrowserWindow | null = null;
let isDocumentDirty = false;
const MAX_PDF_READ_BYTES = 512 * 1024 * 1024; // 512 MB guard
const authorizedWritablePdfPaths = new Set<string>();

function normalizeWinPath(p: string): string {
  return path.resolve(p).toLowerCase();
}

function authorizePdfWritePath(filePath: string): void {
  if (filePath && path.extname(filePath).toLowerCase() === '.pdf') {
    authorizedWritablePdfPaths.add(normalizeWinPath(filePath));
  }
}

function isAuthorizedPdfWritePath(filePath: string): boolean {
  return authorizedWritablePdfPaths.has(normalizeWinPath(filePath));
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || rawUrl.length > 2048) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return Boolean(parsed.hostname && parsed.hostname.length > 0);
    }
    if (parsed.protocol === 'mailto:') {
      return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\?[a-zA-Z0-9=&%._+-]*)?$/.test(
        rawUrl.slice('mailto:'.length)
      );
    }
    if (parsed.protocol === 'ms-windows-store:') return true;
    return false;
  } catch {
    return false;
  }
}

function assertTrustedIpcSender(event: Electron.IpcMainInvokeEvent): void {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) {
    throw new Error('Pengirim IPC tidak diotorisasi.');
  }
}

function resolveAppIcon(): string | undefined {
  const candidates = [
    path.join(__dirname, '../resources/icon.ico'),
    path.join(process.resourcesPath, 'icon.ico'),
    path.join(__dirname, '../resources/icon.png'),
  ];
  return candidates.find((p) => fsSync.existsSync(p));
}

function getRecentFilePath(): string {
  return path.join(app.getPath('userData'), 'recent-files.json');
}

const MAX_RECENT_FILES = 50;

function sortRecentEntries(list: RecentFileEntry[]): RecentFileEntry[] {
  return [...list].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) {
      return a.pinned ? -1 : 1;
    }
    return b.openedAt - a.openedAt;
  });
}

async function loadRecentFiles(): Promise<RecentFileEntry[]> {
  try {
    const raw = await fs.readFile(getRecentFilePath(), 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortRecentEntries(parsed).slice(0, MAX_RECENT_FILES);
  } catch {
    return [];
  }
}

async function saveRecentFiles(list: RecentFileEntry[]): Promise<void> {
  try {
    await fs.mkdir(path.dirname(getRecentFilePath()), { recursive: true });
    const sorted = sortRecentEntries(list).slice(0, MAX_RECENT_FILES);
    await fs.writeFile(getRecentFilePath(), JSON.stringify(sorted, null, 2), 'utf-8');
  } catch {
    // Abaikan kesalahan penulisan riwayat non-kritis
  }
}

async function recordRecentFile(filePath: string): Promise<void> {
  try {
    const stat = await fs.stat(filePath);
    const list = await loadRecentFiles();
    const prev = list.find((item) => item.filePath.toLowerCase() === filePath.toLowerCase());
    const filtered = list.filter((item) => item.filePath.toLowerCase() !== filePath.toLowerCase());
    filtered.unshift({
      filePath,
      fileName: path.basename(filePath),
      openedAt: Date.now(),
      sizeBytes: stat.size,
      pinned: prev?.pinned ?? false,
    });
    await saveRecentFiles(filtered);
  } catch {
    // Abaikan jika file tidak dapat diakses
  }
}

async function readPdfPayload(filePath: string): Promise<OpenedFilePayload | null> {
  try {
    if (typeof filePath !== 'string' || !filePath.trim()) return null;
    const resolved = path.resolve(filePath);
    if (path.extname(resolved).toLowerCase() !== '.pdf') {
      return null;
    }
    const stat = await fs.stat(resolved);
    if (!stat.isFile() || stat.size > MAX_PDF_READ_BYTES) {
      return null;
    }
    const buf = await fs.readFile(resolved);
    authorizePdfWritePath(resolved);
    await recordRecentFile(resolved);
    return {
      filePath: resolved,
      fileName: path.basename(resolved),
      bytes: new Uint8Array(buf),
    };
  } catch {
    const list = await loadRecentFiles();
    await saveRecentFiles(list.filter((r) => r.filePath.toLowerCase() !== filePath.toLowerCase()));
    return null;
  }
}

async function readImagePayload(fp: string): Promise<OpenedImagePayload> {
  const buf = await fs.readFile(fp);
  const ext = path.extname(fp).toLowerCase();
  const mimeType =
    ext === '.png'
      ? 'image/png'
      : ext === '.webp'
        ? 'image/webp'
        : 'image/jpeg';
  const dataUrl = `data:${mimeType};base64,${buf.toString('base64')}`;
  return {
    fileName: path.basename(fp),
    mimeType,
    bytes: new Uint8Array(buf),
    dataUrl,
  };
}

function sendMenuAction(action: MenuActionType): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('menu:action', action);
  }
}

function buildIndonesianMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Berkas',
      submenu: [
        {
          label: 'Buka PDF (Bisa Banyak File)...',
          accelerator: 'CmdOrCtrl+O',
          click: () => sendMenuAction('open'),
        },
        {
          label: 'Gambar ke PDF (JPG / PNG / WebP)...',
          click: () => sendMenuAction('images-to-pdf'),
        },
        {
          label: 'Riwayat Dokumen & Edit...',
          accelerator: 'CmdOrCtrl+H',
          click: () => sendMenuAction('open-history'),
        },
        {
          label: 'Tab PDF Kosong Baru',
          accelerator: 'CmdOrCtrl+N',
          click: () => sendMenuAction('new-blank'),
        },
        { type: 'separator' },
        {
          label: 'Simpan',
          accelerator: 'CmdOrCtrl+S',
          click: () => sendMenuAction('save'),
        },
        {
          label: 'Simpan Sebagai...',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => sendMenuAction('save-as'),
        },
        {
          label: 'Cetak Dokumen (Print)...',
          accelerator: 'CmdOrCtrl+P',
          click: () => sendMenuAction('print'),
        },
        { type: 'separator' },
        {
          label: 'Tutup Tab Aktif',
          accelerator: 'CmdOrCtrl+W',
          click: () => sendMenuAction('close-tab'),
        },
        {
          label: 'Tab Berikutnya',
          accelerator: 'Ctrl+Tab',
          click: () => sendMenuAction('next-tab'),
        },
        {
          label: 'Tab Sebelumnya',
          accelerator: 'Ctrl+Shift+Tab',
          click: () => sendMenuAction('prev-tab'),
        },
        { type: 'separator' },
        {
          label: 'Keluar',
          role: 'quit',
        },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        {
          label: 'Urungkan (Undo)',
          accelerator: 'CmdOrCtrl+Z',
          click: () => sendMenuAction('undo'),
        },
        {
          label: 'Ulangi (Redo)',
          accelerator: 'CmdOrCtrl+Y',
          click: () => sendMenuAction('redo'),
        },
        { type: 'separator' },
        {
          label: 'Potong (Cut)',
          role: 'cut',
        },
        {
          label: 'Salin Teks (Copy)',
          role: 'copy',
        },
        {
          label: 'Tempel (Paste)',
          role: 'paste',
        },
        {
          label: 'Pilih Semua Teks (Select All)',
          role: 'selectAll',
        },
        { type: 'separator' },
        {
          label: 'Cari Teks & OCR Gambar...',
          accelerator: 'CmdOrCtrl+F',
          click: () => sendMenuAction('find'),
        },
        {
          label: 'Pustaka Stempel Bisnis...',
          click: () => sendMenuAction('stamp-library'),
        },
      ],
    },
    {
      label: 'Halaman',
      submenu: [
        {
          label: 'Gabung PDF ke Dokumen Aktif (Merge)...',
          accelerator: 'CmdOrCtrl+M',
          click: () => sendMenuAction('merge'),
        },
        {
          label: 'Split / Ekstrak Halaman...',
          accelerator: 'CmdOrCtrl+Shift+E',
          click: () => sendMenuAction('split'),
        },
        {
          label: 'Potong Margin Halaman (Crop)...',
          click: () => sendMenuAction('crop-pages'),
        },
        { type: 'separator' },
        {
          label: 'Putar Kiri (-90°)',
          accelerator: 'CmdOrCtrl+Shift+L',
          click: () => sendMenuAction('rotate-left'),
        },
        {
          label: 'Putar Kanan (+90°)',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: () => sendMenuAction('rotate-right'),
        },
        {
          label: 'Hapus Halaman Aktif',
          click: () => sendMenuAction('delete-page'),
        },
        { type: 'separator' },
        {
          label: 'Kelola Grid Halaman',
          accelerator: 'CmdOrCtrl+G',
          click: () => sendMenuAction('grid-view'),
        },
      ],
    },
    {
      label: 'Alat Pro',
      submenu: [
        {
          label: 'Kompres Ukuran PDF...',
          click: () => sendMenuAction('compress-pdf'),
        },
        {
          label: 'Watermark & Nomor Halaman Otomatis...',
          click: () => sendMenuAction('watermark-pagenum'),
        },
        {
          label: 'Proteksi & Password PDF (AES-256)...',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => sendMenuAction('protect-pdf'),
        },
        { type: 'separator' },
        {
          label: 'Konversi PDF ke Word (.docx / OCR 300 DPI)...',
          accelerator: 'CmdOrCtrl+Shift+W',
          click: () => sendMenuAction('export-word'),
        },
        {
          label: 'Konversi PDF ke Excel (.xlsx / Tabel OCR)...',
          click: () => sendMenuAction('export-excel'),
        },
        {
          label: 'Ekspor PDF ke Gambar HD (PNG / JPG 300 DPI)...',
          click: () => sendMenuAction('pdf-to-images'),
        },
        {
          label: 'Buat Searchable PDF (Suntik Lapisan Teks OCR)...',
          click: () => sendMenuAction('searchable-pdf'),
        },
        { type: 'separator' },
        {
          label: 'Buat & Tempel QR Code...',
          click: () => sendMenuAction('qr-generator'),
        },
        {
          label: 'Ekstrak Semua Gambar dari PDF...',
          click: () => sendMenuAction('extract-images'),
        },
        {
          label: 'Bandingkan 2 Dokumen PDF (Split-Screen)...',
          accelerator: 'CmdOrCtrl+Shift+C',
          click: () => sendMenuAction('compare-pdfs'),
        },
      ],
    },
    {
      label: 'Tampilan',
      submenu: [
        {
          label: 'Perbesar (Zoom In)',
          accelerator: 'CmdOrCtrl+Plus',
          click: () => sendMenuAction('zoom-in'),
        },
        {
          label: 'Perkecil (Zoom Out)',
          accelerator: 'CmdOrCtrl+-',
          click: () => sendMenuAction('zoom-out'),
        },
        {
          label: 'Pas Lebar Halaman',
          accelerator: 'CmdOrCtrl+1',
          click: () => sendMenuAction('zoom-fit-width'),
        },
        {
          label: 'Pas Satu Halaman',
          accelerator: 'CmdOrCtrl+0',
          click: () => sendMenuAction('zoom-fit-page'),
        },
        { type: 'separator' },
        {
          label: 'Mode Baca Fokus (Sembunyikan Panel)',
          accelerator: 'CmdOrCtrl+Shift+F',
          click: () => sendMenuAction('toggle-focus'),
        },
        {
          label: 'Pencarian Aksi Cepat (Command Palette)...',
          accelerator: 'CmdOrCtrl+K',
          click: () => sendMenuAction('command-palette'),
        },
        {
          label: 'Ganti Tema Gelap / Terang',
          accelerator: 'CmdOrCtrl+Shift+D',
          click: () => sendMenuAction('toggle-theme'),
        },
        { type: 'separator' },
        { label: 'Layar Penuh', role: 'togglefullscreen' },
        ...(app.isPackaged
          ? []
          : ([{ label: 'Alat Pengembang (DevTools)', role: 'toggleDevTools' }] as Electron.MenuItemConstructorOptions[])),
      ],
    },
    {
      label: 'Bantuan',
      submenu: [
        {
          label: 'Periksa Pembaruan Aplikasi...',
          click: () => sendMenuAction('check-updates'),
        },
        { type: 'separator' },
        {
          label: 'Tentang HMW PDF Studio',
          click: () => {
            if (!mainWindow) return;
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'Tentang HMW PDF Studio',
              message: `HMW PDF Studio v${app.getVersion()} — HMW Studios`,
              detail:
                'Bagian dari produk HMW Studios.\nStudio PDF Desktop lokal lengkap: Baca Multi-Tab, Edit, Kompres, Watermark & Nomor Halaman, Crop, Stempel, Sensor Permanen (True Redaction), AES-256 Password, Bandingkan PDF, serta Konversi Word/Excel/Searchable OCR 300 DPI secara 100% offline.',
            });
          },
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

async function createMainWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 890,
    minWidth: 960,
    minHeight: 620,
    title: 'HMW PDF Studio — HMW Studios',
    icon: resolveAppIcon(),
    backgroundColor: '#fbfcff',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  const allowedDevOrigin = process.env.ELECTRON_RENDERER_URL
    ? (() => {
        try {
          return new URL(process.env.ELECTRON_RENDERER_URL).origin;
        } catch {
          return null;
        }
      })()
    : null;

  mainWindow.webContents.on('will-navigate', (event, navigationUrl) => {
    if (!app.isPackaged && allowedDevOrigin && navigationUrl.startsWith(allowedDevOrigin)) {
      return;
    }
    event.preventDefault();
    if (isSafeExternalUrl(navigationUrl)) {
      void shell.openExternal(navigationUrl);
    }
  });

  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Menu Klik Kanan (Context Menu) Native Bahasa Indonesia untuk Salin Teks PDF & Input
  mainWindow.webContents.on('context-menu', (_event, params) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const hasSelection = Boolean(params.selectionText && params.selectionText.trim().length > 0);
    const items: Electron.MenuItemConstructorOptions[] = [];

    if (params.isEditable) {
      items.push(
        { label: 'Potong (Cut)', role: 'cut', enabled: params.editFlags.canCut },
        { label: 'Salin (Copy)', role: 'copy', enabled: params.editFlags.canCopy },
        { label: 'Tempel (Paste)', role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { label: 'Pilih Semua', role: 'selectAll', enabled: params.editFlags.canSelectAll }
      );
    } else if (hasSelection) {
      items.push(
        {
          label: 'Salin Teks (Ctrl+C)',
          role: 'copy',
        },
        {
          label: 'Cari Teks di Dokumen...',
          click: () => sendMenuAction('find'),
        },
        { type: 'separator' },
        {
          label: 'Pilih Semua Teks',
          role: 'selectAll',
        }
      );
    } else {
      return;
    }

    const ctxMenu = Menu.buildFromTemplate(items);
    ctxMenu.popup({ window: mainWindow });
  });

  mainWindow.on('close', (e) => {
    if (!isDocumentDirty || !mainWindow) return;
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'question',
      buttons: ['Batal', 'Keluar Tanpa Menyimpan'],
      defaultId: 0,
      cancelId: 0,
      title: 'Perubahan Belum Disimpan',
      message: 'Dokumen PDF saat ini memiliki perubahan yang belum disimpan.',
      detail: 'Apakah Anda yakin ingin keluar tanpa menyimpan perubahan?',
    });
    if (choice === 0) {
      e.preventDefault();
    } else {
      isDocumentDirty = false;
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const devServerUrl = process.env.ELECTRON_RENDERER_URL;
  if (devServerUrl) {
    await mainWindow.loadURL(devServerUrl);
  } else {
    const indexHtml = path.join(__dirname, '../dist/index.html');
    await mainWindow.loadFile(indexHtml);
  }
}

function resolveSafeChildFilePath(folderPath: string, rawFileName: string, forcePdfExt = false): string {
  const baseFolder = path.resolve(folderPath);
  const cleanedBase = path.basename(String(rawFileName || 'Dokumen')).replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').trim() || 'Dokumen';
  const finalName = forcePdfExt && !cleanedBase.toLowerCase().endsWith('.pdf') ? `${cleanedBase}.pdf` : cleanedBase;
  const candidate = path.resolve(baseFolder, finalName);
  const rel = path.relative(baseFolder, candidate);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Nama file keluaran tidak aman.');
  }
  return candidate;
}

function registerIpcHandlers(): void {
  ipcMain.handle(
    'dialog:openPdfs',
    async (event, options?: { multi?: boolean; title?: string }): Promise<OpenedFilePayload[]> => {
      assertTrustedIpcSender(event);
      if (!mainWindow) return [];
      const res = await dialog.showOpenDialog(mainWindow, {
        title: options?.title ?? 'Pilih Dokumen PDF',
        filters: [{ name: 'Dokumen PDF', extensions: ['pdf'] }],
        properties: options?.multi ? ['openFile', 'multiSelections'] : ['openFile'],
      });
      if (res.canceled || res.filePaths.length === 0) return [];
      const results: OpenedFilePayload[] = [];
      for (const fp of res.filePaths) {
        const item = await readPdfPayload(fp);
        if (item) results.push(item);
      }
      return results;
    }
  );

  ipcMain.handle('fs:readPdfByPath', async (event, filePath: string) => {
    assertTrustedIpcSender(event);
    return readPdfPayload(filePath);
  });

  ipcMain.handle('fs:readSessionPdfs', async (event, filePaths: string[]): Promise<OpenedFilePayload[]> => {
    assertTrustedIpcSender(event);
    if (!Array.isArray(filePaths)) return [];
    const results: OpenedFilePayload[] = [];
    const seen = new Set<string>();
    for (const rawPath of filePaths.slice(0, 12)) {
      if (typeof rawPath !== 'string' || !rawPath.trim()) continue;
      const key = normalizeWinPath(rawPath);
      if (seen.has(key)) continue;
      seen.add(key);
      const item = await readPdfPayload(rawPath);
      if (item) {
        results.push(item);
      }
    }
    return results;
  });

  ipcMain.handle('dialog:openImage', async (event): Promise<OpenedImagePayload | null> => {
    assertTrustedIpcSender(event);
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Pilih Gambar atau Stempel',
      filters: [{ name: 'Gambar (PNG, JPG, WebP)', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      properties: ['openFile'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return readImagePayload(res.filePaths[0]);
  });

  ipcMain.handle('dialog:openMultiImages', async (event): Promise<OpenedImagePayload[]> => {
    assertTrustedIpcSender(event);
    if (!mainWindow) return [];
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Pilih Satu atau Beberapa Gambar untuk Dijadikan PDF',
      filters: [{ name: 'Gambar (PNG, JPG, WebP)', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      properties: ['openFile', 'multiSelections'],
    });
    if (res.canceled || res.filePaths.length === 0) return [];
    const items: OpenedImagePayload[] = [];
    for (const fp of res.filePaths) {
      items.push(await readImagePayload(fp));
    }
    return items;
  });

  ipcMain.handle(
    'dialog:savePdf',
    async (
      event,
      payload: { bytes: Uint8Array; defaultPath?: string; forceDialog?: boolean }
    ): Promise<{ saved: boolean; filePath?: string; fileName?: string }> => {
      assertTrustedIpcSender(event);
      let targetPath = payload.defaultPath;
      const canSilentOverwrite =
        Boolean(targetPath) && !payload.forceDialog && isAuthorizedPdfWritePath(targetPath!);

      if (!targetPath || payload.forceDialog || !canSilentOverwrite) {
        if (!mainWindow) return { saved: false };
        const res = await dialog.showSaveDialog(mainWindow, {
          title: 'Simpan Dokumen PDF',
          defaultPath: targetPath || 'Dokumen-Hasil.pdf',
          filters: [{ name: 'Dokumen PDF', extensions: ['pdf'] }],
        });
        if (res.canceled || !res.filePath) {
          return { saved: false };
        }
        targetPath = res.filePath;
      }

      if (!targetPath.toLowerCase().endsWith('.pdf')) {
        targetPath += '.pdf';
      }

      const resolvedTarget = path.resolve(targetPath);
      await fs.writeFile(resolvedTarget, Buffer.from(payload.bytes));
      authorizePdfWritePath(resolvedTarget);
      await recordRecentFile(resolvedTarget);
      return {
        saved: true,
        filePath: resolvedTarget,
        fileName: path.basename(resolvedTarget),
      };
    }
  );

  ipcMain.handle(
    'dialog:saveSplitFiles',
    async (
      event,
      payload: { files: Array<{ fileName: string; bytes: Uint8Array }> }
    ): Promise<{ saved: boolean; folderPath?: string; count: number }> => {
      assertTrustedIpcSender(event);
      if (!mainWindow) return { saved: false, count: 0 };
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Pilih Folder Tujuan untuk Hasil Split PDF',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled || res.filePaths.length === 0) {
        return { saved: false, count: 0 };
      }
      const folderPath = res.filePaths[0];
      for (const f of payload.files) {
        const dest = resolveSafeChildFilePath(folderPath, f.fileName, true);
        await fs.writeFile(dest, Buffer.from(f.bytes));
      }
      return { saved: true, folderPath, count: payload.files.length };
    }
  );

  ipcMain.handle(
    'dialog:saveBinaryFilesToFolder',
    async (
      event,
      payload: { files: Array<{ fileName: string; bytes: Uint8Array }>; title?: string }
    ): Promise<{ saved: boolean; folderPath?: string; count: number }> => {
      assertTrustedIpcSender(event);
      if (!mainWindow) return { saved: false, count: 0 };
      const res = await dialog.showOpenDialog(mainWindow, {
        title: payload.title ?? 'Pilih Folder Tujuan Penyimpanan File',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled || res.filePaths.length === 0) {
        return { saved: false, count: 0 };
      }
      const folderPath = res.filePaths[0];
      for (const f of payload.files) {
        const dest = resolveSafeChildFilePath(folderPath, f.fileName, false);
        await fs.writeFile(dest, Buffer.from(f.bytes));
      }
      return { saved: true, folderPath, count: payload.files.length };
    }
  );

  ipcMain.handle(
    'dialog:saveDocx',
    async (
      event,
      payload: { bytes: Uint8Array; defaultPath?: string }
    ): Promise<{ saved: boolean; filePath?: string; fileName?: string }> => {
      assertTrustedIpcSender(event);
      if (!mainWindow) return { saved: false };
      const res = await dialog.showSaveDialog(mainWindow, {
        title: 'Simpan Dokumen Microsoft Word (.docx)',
        defaultPath: payload.defaultPath || 'Hasil-Konversi.docx',
        filters: [{ name: 'Dokumen Microsoft Word (*.docx)', extensions: ['docx'] }],
      });
      if (res.canceled || !res.filePath) {
        return { saved: false };
      }
      let targetPath = res.filePath;
      if (!targetPath.toLowerCase().endsWith('.docx')) {
        targetPath += '.docx';
      }
      await fs.writeFile(targetPath, Buffer.from(payload.bytes));
      return {
        saved: true,
        filePath: targetPath,
        fileName: path.basename(targetPath),
      };
    }
  );

  ipcMain.handle(
    'dialog:saveXlsx',
    async (
      event,
      payload: { bytes: Uint8Array; defaultPath?: string }
    ): Promise<{ saved: boolean; filePath?: string; fileName?: string }> => {
      assertTrustedIpcSender(event);
      if (!mainWindow) return { saved: false };
      const res = await dialog.showSaveDialog(mainWindow, {
        title: 'Simpan Spreadsheet Microsoft Excel (.xlsx)',
        defaultPath: payload.defaultPath || 'Hasil-Tabel.xlsx',
        filters: [{ name: 'Microsoft Excel (*.xlsx)', extensions: ['xlsx'] }],
      });
      if (res.canceled || !res.filePath) {
        return { saved: false };
      }
      let targetPath = res.filePath;
      if (!targetPath.toLowerCase().endsWith('.xlsx')) {
        targetPath += '.xlsx';
      }
      await fs.writeFile(targetPath, Buffer.from(payload.bytes));
      return {
        saved: true,
        filePath: targetPath,
        fileName: path.basename(targetPath),
      };
    }
  );

  ipcMain.handle(
    'dialog:saveIcs',
    async (
      event,
      payload: { content: string; defaultPath?: string }
    ): Promise<{ saved: boolean; filePath?: string; fileName?: string }> => {
      assertTrustedIpcSender(event);
      if (!mainWindow || typeof payload?.content !== 'string') return { saved: false };
      const res = await dialog.showSaveDialog(mainWindow, {
        title: 'Simpan Jadwal Rapat ke Kalender (.ics)',
        defaultPath: payload.defaultPath || 'Jadwal-Rapat-HMW.ics',
        filters: [{ name: 'Jadwal Kalender iCalendar (*.ics)', extensions: ['ics'] }],
      });
      if (res.canceled || !res.filePath) {
        return { saved: false };
      }
      let targetPath = res.filePath;
      if (!targetPath.toLowerCase().endsWith('.ics')) {
        targetPath += '.ics';
      }
      await fs.writeFile(targetPath, payload.content, 'utf-8');
      return {
        saved: true,
        filePath: targetPath,
        fileName: path.basename(targetPath),
      };
    }
  );

  ipcMain.handle(
    'window:printPdf',
    async (
      event,
      payload: { bytes: Uint8Array; documentName?: string }
    ): Promise<{ printed: boolean }> => {
      assertTrustedIpcSender(event);
      try {
        const tempPdfPath = path.join(
          app.getPath('temp'),
          `hmw-print-${Date.now()}.pdf`
        );
        await fs.writeFile(tempPdfPath, Buffer.from(payload.bytes));

        const printWin = new BrowserWindow({
          width: 980,
          height: 760,
          title: `Pratinjau Cetak — ${payload.documentName || 'Dokumen PDF'}`,
          icon: resolveAppIcon(),
          autoHideMenuBar: true,
          webPreferences: {
            plugins: true,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            devTools: false,
          },
        });

        printWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        printWin.webContents.on('will-navigate', (e) => e.preventDefault());

        await printWin.loadURL(pathToFileURL(tempPdfPath).toString());

        printWin.on('closed', () => {
          fs.unlink(tempPdfPath).catch(() => undefined);
        });

        return { printed: true };
      } catch {
        return { printed: false };
      }
    }
  );

  ipcMain.handle(
    'ocr:recognizePage',
    async (
      event,
      payload: {
        imageBytes: Uint8Array;
        lang: OcrLanguageCode;
        includeWordBoxes?: boolean;
        dpi?: number;
      }
    ) => {
      assertTrustedIpcSender(event);
      return recognizePageImageOffline(payload);
    }
  );

  ipcMain.handle('recent:list', async (event) => {
    assertTrustedIpcSender(event);
    const list = await loadRecentFiles();
    const existing = list.filter((item) => fsSync.existsSync(item.filePath));
    if (existing.length !== list.length) {
      await saveRecentFiles(existing);
    }
    return sortRecentEntries(existing);
  });

  ipcMain.handle('recent:togglePin', async (event, filePath: string) => {
    assertTrustedIpcSender(event);
    const list = await loadRecentFiles();
    const updated = list.map((item) =>
      item.filePath.toLowerCase() === filePath.toLowerCase()
        ? { ...item, pinned: !item.pinned }
        : item
    );
    await saveRecentFiles(updated);
    return sortRecentEntries(updated.filter((item) => fsSync.existsSync(item.filePath)));
  });

  ipcMain.handle('shell:showInFolder', (event, filePath: string) => {
    assertTrustedIpcSender(event);
    if (typeof filePath !== 'string' || !filePath.trim()) return;
    const resolved = path.resolve(filePath);
    if (fsSync.existsSync(resolved)) {
      shell.showItemInFolder(resolved);
    }
  });

  ipcMain.handle('recent:remove', async (event, filePath: string) => {
    assertTrustedIpcSender(event);
    const list = await loadRecentFiles();
    const next = list.filter((item) => item.filePath.toLowerCase() !== filePath.toLowerCase());
    await saveRecentFiles(next);
    return sortRecentEntries(next);
  });

  ipcMain.handle('recent:clear', async (event, includePinned?: boolean) => {
    assertTrustedIpcSender(event);
    const list = await loadRecentFiles();
    const kept = includePinned ? [] : list.filter((item) => item.pinned);
    await saveRecentFiles(kept);
    return sortRecentEntries(kept);
  });

  ipcMain.handle(
    'window:setDirty',
    (event, payload: { isDirty: boolean; title?: string }) => {
      assertTrustedIpcSender(event);
      isDocumentDirty = Boolean(payload?.isDirty);
      if (mainWindow && !mainWindow.isDestroyed() && typeof payload?.title === 'string') {
        mainWindow.setTitle(payload.title.slice(0, 200));
      }
    }
  );

  ipcMain.handle('app:getStartupPdf', async (event) => {
    assertTrustedIpcSender(event);
    const pdfArg = process.argv
      .slice(1)
      .find((arg) => !arg.startsWith('-') && arg.toLowerCase().endsWith('.pdf'));
    if (pdfArg && fsSync.existsSync(pdfArg)) {
      return readPdfPayload(path.resolve(pdfArg));
    }
    return null;
  });

  ipcMain.handle('shell:openExternal', async (event, rawUrl: string) => {
    assertTrustedIpcSender(event);
    if (isSafeExternalUrl(rawUrl)) {
      await shell.openExternal(rawUrl);
    }
  });

  ipcMain.handle('update:check', async (event) => {
    assertTrustedIpcSender(event);
    return checkForAppUpdates();
  });

  ipcMain.handle('update:download', async (event, asset: UpdateAssetInfo) => {
    assertTrustedIpcSender(event);
    return downloadUpdateAsset({
      asset,
      onProgress: (progress) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('update:progress', progress);
        }
      },
    });
  });

  ipcMain.handle('update:cancelDownload', (event) => {
    assertTrustedIpcSender(event);
    cancelActiveUpdateDownload();
  });

  ipcMain.handle('update:installAndRestart', async (event, downloadedFilePath?: string) => {
    assertTrustedIpcSender(event);
    return applyDownloadedUpdateAndRestart({
      downloadedFilePath,
      onBeforeQuit: () => {
        isDocumentDirty = false;
      },
    });
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', async (_event, commandLine) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();

      const pdfArg = commandLine
        .slice(1)
        .find((arg) => !arg.startsWith('-') && arg.toLowerCase().endsWith('.pdf'));
      if (pdfArg && fsSync.existsSync(pdfArg)) {
        const payload = await readPdfPayload(path.resolve(pdfArg));
        if (payload && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('app:openPdfFromArg', payload);
        }
      }
    }
  });

  app.whenReady().then(async () => {
    if (process.platform === 'win32') {
      app.setAppUserModelId('com.hmwstudios.pdfstudio');
    }

    // Tolak seluruh permintaan izin perangkat keras/sensor (kamera, mikrofon, geolokasi, USB, notifikasi, dll.)
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false);
    });
    session.defaultSession.setPermissionCheckHandler(() => false);

    buildIndonesianMenu();
    registerIpcHandlers();
    await createMainWindow();

    app.on('activate', async () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        await createMainWindow();
      }
    });
  });
}

app.on('will-quit', () => {
  void shutdownOcrWorker();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
