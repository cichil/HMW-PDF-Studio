import { app, shell } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { spawn } from 'node:child_process';
import type {
  UpdateAssetInfo,
  UpdateCheckResult,
  UpdateDownloadProgress,
  UpdateInstallResult,
} from '../src/types/electron';
import {
  buildPortableUpdateBatchScript,
  compareSemver,
  isAllowedUpdateDownloadUrl,
  parseSha256Digest,
  parseSha256SumsFile,
  pickBestWindowsAsset,
  type GitHubReleaseAssetLike,
} from '../src/lib/updateHelpers';

export const GITHUB_REPO_OWNER = 'cichil';
export const GITHUB_REPO_NAME = 'HMW-PDF-Studio';
const GITHUB_RELEASES_LATEST_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
const GITHUB_RELEASES_LIST_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases?per_page=8`;
const GITHUB_RELEASES_WEB_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases`;

interface GitHubReleaseRaw {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubReleaseAssetLike[];
}

function fetchJsonHttps<T>(url: string, timeoutMs = 12000): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': `HMW-PDF-Studio/${app.getVersion()} (Windows; HMW Studios)`,
          Accept: 'application/vnd.github+json',
        },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          if (!isAllowedUpdateDownloadUrl(res.headers.location)) {
            reject(new Error('Redirect host tidak diizinkan.'));
            return;
          }
          fetchJsonHttps<T>(res.headers.location, timeoutMs).then(resolve, reject);
          return;
        }

        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf-8');
          if (status < 200 || status >= 300) {
            reject(new Error(`HTTP ${status}: ${text.slice(0, 180)}`));
            return;
          }
          try {
            resolve(JSON.parse(text) as T);
          } catch {
            reject(new Error('Respons server pembaruan bukan JSON valid.'));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Waktu pemeriksaan pembaruan habis (timeout).'));
    });
    req.on('error', (err) => reject(err));
  });
}

function fetchTextHttps(url: string, timeoutMs = 10000): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': `HMW-PDF-Studio/${app.getVersion()} (Windows; HMW Studios)`,
          Accept: 'text/plain, application/octet-stream, */*',
        },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          if (!isAllowedUpdateDownloadUrl(res.headers.location)) {
            reject(new Error('Redirect host tidak diizinkan.'));
            return;
          }
          fetchTextHttps(res.headers.location, timeoutMs).then(resolve, reject);
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf-8');
          if (status < 200 || status >= 300) {
            reject(new Error(`HTTP ${status}`));
            return;
          }
          resolve(text);
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Timeout')));
    req.on('error', (err) => reject(err));
  });
}

async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fsSync.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', (err) => reject(err));
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
  });
}

let activeDownloadAbort: { cancel: () => void } | null = null;
let lastDownloadedFilePath: string | null = null;
let lastVerifiedDownloadSha256: string | null = null;

export function getUpdateRuntimeMode(): {
  isPortable: boolean;
  isWindowsStore: boolean;
  portableExePath?: string;
} {
  if (Boolean(process.windowsStore)) {
    return { isPortable: false, isWindowsStore: true };
  }
  const portablePath = process.env.PORTABLE_EXECUTABLE_FILE;
  if (portablePath && fsSync.existsSync(portablePath)) {
    return { isPortable: true, isWindowsStore: false, portableExePath: portablePath };
  }
  return { isPortable: false, isWindowsStore: false };
}

/**
 * Memeriksa pembaruan terbaru dari GitHub Releases HMW-PDF-Studio.
 * Jika berjalan sebagai paket Microsoft Store (process.windowsStore === true),
 * patuhi kebijakan Store 10.2.5 dengan menyerahkan pembaruan otomatis ke Microsoft Store.
 */
export async function checkForAppUpdates(): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion();
  const checkedAt = Date.now();
  const runtime = getUpdateRuntimeMode();

  if (runtime.isWindowsStore) {
    return {
      status: 'up-to-date',
      currentVersion,
      latestVersion: currentVersion,
      hasUpdate: false,
      releaseUrl: 'ms-windows-store://downloadsandupdates',
      checkedAt,
      isPortableMode: false,
      isWindowsStore: true,
    };
  }

  try {
    let release: GitHubReleaseRaw | null = null;
    try {
      release = await fetchJsonHttps<GitHubReleaseRaw>(GITHUB_RELEASES_LATEST_URL);
    } catch {
      // Fallback jika belum ada release dengan flag "latest"
      const list = await fetchJsonHttps<GitHubReleaseRaw[]>(GITHUB_RELEASES_LIST_URL);
      if (Array.isArray(list)) {
        release = list.find((r) => !r.draft && !r.prerelease) ?? list.find((r) => !r.draft) ?? null;
      }
    }

    if (!release || !release.tag_name) {
      return {
        status: 'up-to-date',
        currentVersion,
        latestVersion: currentVersion,
        hasUpdate: false,
        releaseUrl: GITHUB_RELEASES_WEB_URL,
        checkedAt,
        isPortableMode: runtime.isPortable,
      };
    }

    const latestVersion = release.tag_name.replace(/^v/i, '').trim();
    const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;
    const asset = pickBestWindowsAsset(
      release.assets,
      runtime.isPortable ? 'portable' : 'installer'
    );

    if (hasUpdate && asset && !asset.sha256 && Array.isArray(release.assets)) {
      const sumsAsset = release.assets.find(
        (a) =>
          typeof a.name === 'string' &&
          /^sha256sums\.txt$/i.test(a.name) &&
          typeof a.browser_download_url === 'string' &&
          isAllowedUpdateDownloadUrl(a.browser_download_url)
      );
      if (sumsAsset?.browser_download_url) {
        try {
          const sumsText = await fetchTextHttps(sumsAsset.browser_download_url);
          const parsedSha = parseSha256SumsFile(sumsText, asset.fileName);
          if (parsedSha) {
            asset.sha256 = parsedSha;
          }
        } catch {
          // Lanjutkan bila SHA256SUMS.txt belum tersedia pada rilis lama
        }
      }
    }

    return {
      status: hasUpdate ? 'update-available' : 'up-to-date',
      currentVersion,
      latestVersion,
      releaseName: release.name || `HMW PDF Studio v${latestVersion}`,
      releaseNotes: (release.body || '').trim(),
      publishedAt: release.published_at,
      releaseUrl: release.html_url || `${GITHUB_RELEASES_WEB_URL}/tag/v${latestVersion}`,
      hasUpdate,
      asset,
      checkedAt,
      isPortableMode: runtime.isPortable,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isOffline =
      /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH|ETIMEDOUT|timeout|network/i.test(message);

    return {
      status: isOffline ? 'offline' : 'error',
      currentVersion,
      latestVersion: currentVersion,
      hasUpdate: false,
      releaseUrl: GITHUB_RELEASES_WEB_URL,
      checkedAt,
      isPortableMode: runtime.isPortable,
      errorMessage: isOffline
        ? 'Tidak terhubung ke internet. HMW PDF Studio tetap dapat digunakan 100% offline.'
        : `Gagal memeriksa pembaruan: ${message}`,
    };
  }
}

export function cancelActiveUpdateDownload(): void {
  if (activeDownloadAbort) {
    activeDownloadAbort.cancel();
    activeDownloadAbort = null;
  }
}

function sanitizeExeFileName(rawName: string): string {
  const base = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '-');
  return base.toLowerCase().endsWith('.exe') ? base : `${base}.exe`;
}

/**
 * Mengunduh file .exe pembaruan secara streaming dengan laporan progres real-time
 * serta validasi ukuran & magic header PE ("MZ").
 */
export async function downloadUpdateAsset(params: {
  asset: UpdateAssetInfo;
  onProgress: (progress: UpdateDownloadProgress) => void;
}): Promise<{ downloaded: boolean; filePath?: string; cancelled?: boolean; error?: string }> {
  const { asset, onProgress } = params;

  if (!isAllowedUpdateDownloadUrl(asset.downloadUrl)) {
    return {
      downloaded: false,
      error: 'URL unduhan tidak berasal dari server rilis GitHub resmi.',
    };
  }

  cancelActiveUpdateDownload();

  const runtime = getUpdateRuntimeMode();
  const safeName = sanitizeExeFileName(asset.fileName);
  const targetDir = runtime.isPortable
    ? path.join(app.getPath('temp'), 'hmw-pdf-studio-updates')
    : path.join(app.getPath('downloads'), 'HMW-PDF-Studio-Updates');

  await fs.mkdir(targetDir, { recursive: true });
  const finalPath = path.join(targetDir, safeName);
  const partPath = `${finalPath}.part`;

  try {
    await fs.rm(partPath, { force: true });
  } catch {
    // Abaikan
  }

  return new Promise((resolve) => {
    let cancelled = false;
    let settled = false;
    let currentReq: ReturnType<typeof https.get> | null = null;
    let writeStream: fsSync.WriteStream | null = null;

    const finish = (res: {
      downloaded: boolean;
      filePath?: string;
      cancelled?: boolean;
      error?: string;
    }) => {
      if (settled) return;
      settled = true;
      activeDownloadAbort = null;
      resolve(res);
    };

    activeDownloadAbort = {
      cancel: () => {
        cancelled = true;
        try {
          currentReq?.destroy();
        } catch {
          // Abaikan
        }
        try {
          writeStream?.destroy();
        } catch {
          // Abaikan
        }
        void fs.rm(partPath, { force: true }).catch(() => {});
        finish({ downloaded: false, cancelled: true });
      },
    };

    const startGet = (urlStr: string, redirectsLeft: number) => {
      if (cancelled) return;
      if (redirectsLeft < 0) {
        finish({ downloaded: false, error: 'Terlalu banyak pengalihan URL unduhan.' });
        return;
      }

      currentReq = https.get(
        urlStr,
        {
          headers: {
            'User-Agent': `HMW-PDF-Studio/${app.getVersion()} (Windows; HMW Studios)`,
            Accept: 'application/octet-stream',
          },
          timeout: 30000,
        },
        (res) => {
          if (cancelled) {
            res.resume();
            return;
          }

          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.resume();
            const nextUrl = res.headers.location;
            if (!isAllowedUpdateDownloadUrl(nextUrl)) {
              finish({ downloaded: false, error: 'Host pengalihan unduhan tidak dipercaya.' });
              return;
            }
            startGet(nextUrl, redirectsLeft - 1);
            return;
          }

          if (status < 200 || status >= 300) {
            res.resume();
            finish({ downloaded: false, error: `Server menolak unduhan (HTTP ${status}).` });
            return;
          }

          const headerLen = Number(res.headers['content-length']) || 0;
          const totalBytes = headerLen > 0 ? headerLen : asset.sizeBytes;
          let transferredBytes = 0;
          const startedAt = Date.now();
          let lastEmitAt = 0;
          const sha256Hasher = crypto.createHash('sha256');
          const expectedSha256 = parseSha256Digest(asset.sha256);

          writeStream = fsSync.createWriteStream(partPath);

          res.on('data', (chunk: Buffer) => {
            if (cancelled) return;
            sha256Hasher.update(chunk);
            transferredBytes += chunk.length;
            const now = Date.now();
            if (now - lastEmitAt >= 120 || (totalBytes > 0 && transferredBytes >= totalBytes)) {
              lastEmitAt = now;
              const elapsedSec = Math.max(0.15, (now - startedAt) / 1000);
              const bytesPerSecond = Math.round(transferredBytes / elapsedSec);
              const percent =
                totalBytes > 0
                  ? Math.min(99, Math.round((transferredBytes / totalBytes) * 100))
                  : 0;
              onProgress({
                percent,
                transferredBytes,
                totalBytes,
                bytesPerSecond,
              });
            }
          });

          res.on('error', (err) => {
            writeStream?.destroy();
            void fs.rm(partPath, { force: true }).catch(() => {});
            finish({ downloaded: false, error: `Koneksi unduhan terputus: ${err.message}` });
          });

          writeStream.on('error', (err) => {
            void fs.rm(partPath, { force: true }).catch(() => {});
            finish({ downloaded: false, error: `Gagal menyimpan file pembaruan: ${err.message}` });
          });

          writeStream.on('finish', async () => {
            if (cancelled) return;
            try {
              const stat = await fs.stat(partPath);
              if (stat.size < 1024 * 512) {
                throw new Error('Ukuran file pembaruan terlalu kecil / rusak.');
              }
              if (totalBytes > 0 && Math.abs(stat.size - totalBytes) > 4096) {
                throw new Error('Ukuran file yang diunduh tidak cocok dengan server.');
              }

              // Validasi magic header Windows PE executable ("MZ")
              const fh = await fs.open(partPath, 'r');
              const magic = Buffer.alloc(2);
              await fh.read(magic, 0, 2, 0);
              await fh.close();
              if (magic[0] !== 0x4d || magic[1] !== 0x5a) {
                throw new Error('File yang diunduh bukan aplikasi Windows (.exe) yang valid.');
              }

              // Verifikasi integritas kriptografi SHA-256
              const computedSha256 = sha256Hasher.digest('hex').toLowerCase();
              if (expectedSha256 && computedSha256 !== expectedSha256) {
                throw new Error(
                  'Verifikasi integritas kriptografi SHA-256 gagal! File pembaruan ditolak demi keamanan.'
                );
              }

              await fs.rm(finalPath, { force: true });
              await fs.rename(partPath, finalPath);
              lastDownloadedFilePath = finalPath;
              lastVerifiedDownloadSha256 = computedSha256;

              onProgress({
                percent: 100,
                transferredBytes: stat.size,
                totalBytes: stat.size,
                bytesPerSecond: 0,
              });

              finish({ downloaded: true, filePath: finalPath });
            } catch (verifyErr) {
              await fs.rm(partPath, { force: true }).catch(() => {});
              finish({
                downloaded: false,
                error:
                  verifyErr instanceof Error
                    ? verifyErr.message
                    : 'Verifikasi file pembaruan gagal.',
              });
            }
          });

          res.pipe(writeStream);
        }
      );

      currentReq.on('timeout', () => {
        currentReq?.destroy(new Error('Unduhan terhenti (timeout).'));
      });
      currentReq.on('error', (err) => {
        if (!cancelled) {
          finish({ downloaded: false, error: `Gagal mengunduh pembaruan: ${err.message}` });
        }
      });
    };

    startGet(asset.downloadUrl, 5);
  });
}

/**
 * Memasang pembaruan yang telah diunduh dan memulai ulang ke versi terbaru.
 */
export async function applyDownloadedUpdateAndRestart(params: {
  downloadedFilePath?: string;
  onBeforeQuit?: () => void;
}): Promise<UpdateInstallResult> {
  // Keamanan IPC: Hanya izinkan eksekusi file yang benar-benar baru diunduh & diverifikasi oleh sesi ini
  if (
    !lastDownloadedFilePath ||
    !lastVerifiedDownloadSha256 ||
    (params.downloadedFilePath &&
      path.resolve(params.downloadedFilePath).toLowerCase() !==
        path.resolve(lastDownloadedFilePath).toLowerCase())
  ) {
    return {
      started: false,
      mode: 'portable-replace',
      error: 'Otorisasi keamanan pembaruan tidak valid. Silakan unduh ulang pembaruan resmi.',
    };
  }

  const filePath = lastDownloadedFilePath;
  if (!fsSync.existsSync(filePath)) {
    return {
      started: false,
      mode: 'portable-replace',
      error: 'File pembaruan tidak ditemukan. Silakan unduh ulang.',
    };
  }

  // Re-verifikasi SHA-256 tepat sebelum eksekusi untuk mencegah manipulasi file sementara (anti-TOCTOU)
  try {
    const currentHash = await computeFileSha256(filePath);
    if (currentHash !== lastVerifiedDownloadSha256) {
      await fs.rm(filePath, { force: true }).catch(() => {});
      lastDownloadedFilePath = null;
      lastVerifiedDownloadSha256 = null;
      return {
        started: false,
        mode: 'portable-replace',
        error: 'Integritas file pembaruan berubah (SHA-256 tidak cocok). Eksekusi dibatalkan.',
      };
    }
  } catch {
    return {
      started: false,
      mode: 'portable-replace',
      error: 'Gagal memverifikasi ulang integritas SHA-256 file pembaruan.',
    };
  }

  const runtime = getUpdateRuntimeMode();

  if (runtime.isPortable && runtime.portableExePath) {
    const portableDir = path.dirname(runtime.portableExePath);
    const oldBaseName = path.basename(runtime.portableExePath);
    const newBaseName = path.basename(filePath);

    // Jika nama file lama berformat versi bawaan (HMW-PDF-Studio-X.Y.Z-Portable.exe),
    // gunakan nama berversi terbaru di folder yang sama; jika pengguna menamainya khusus (mis. HMW-PDF.exe),
    // timpa persis di tempat agar shortcut Desktop/Taskbar tetap bekerja.
    const isVersionedDefaultName = /^hmw-pdf-studio-\d+\.\d+\.\d+.*-portable\.exe$/i.test(
      oldBaseName
    );
    const finalTargetPath = isVersionedDefaultName
      ? path.join(portableDir, newBaseName)
      : runtime.portableExePath;

    const scriptDir = path.join(app.getPath('temp'), 'hmw-pdf-studio-updates');
    await fs.mkdir(scriptDir, { recursive: true });
    const scriptPath = path.join(scriptDir, `apply-update-${Date.now()}.cmd`);

    const scriptContent = buildPortableUpdateBatchScript({
      downloadedExePath: filePath,
      currentPortableExePath: runtime.portableExePath,
      targetFinalExePath: finalTargetPath,
      pidToWait: process.pid,
    });

    await fs.writeFile(scriptPath, scriptContent, 'utf-8');

    const child = spawn('cmd.exe', ['/c', scriptPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();

    params.onBeforeQuit?.();
    setTimeout(() => {
      app.exit(0);
    }, 180);

    return {
      started: true,
      mode: 'portable-replace',
      launchedPath: finalTargetPath,
    };
  }

  // Mode terinstal (NSIS Setup) / unpacked: luncurkan Setup.exe (atau .exe baru) & tutup versi lama
  try {
    const child = spawn(filePath, [], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
  } catch {
    const openErr = await shell.openPath(filePath);
    if (openErr) {
      shell.showItemInFolder(filePath);
      return {
        started: false,
        mode: 'launch-new-exe',
        launchedPath: filePath,
        error: `Tidak dapat meluncurkan installer otomatis (${openErr}). Folder file telah dibuka.`,
      };
    }
  }

  params.onBeforeQuit?.();
  setTimeout(() => {
    app.exit(0);
  }, 300);

  return {
    started: true,
    mode: 'launch-new-exe',
    launchedPath: filePath,
  };
}
