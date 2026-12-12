import type { UpdateAssetInfo } from '@/types/electron';

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
  'codeload.github.com',
]);

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string;
}

export interface GitHubReleaseAssetLike {
  name?: string;
  browser_download_url?: string;
  size?: number;
  digest?: string | null;
}

/**
 * Mengurai nilai digest SHA-256 (mis. "sha256:64hex..." dari GitHub Releases API atau string 64-hex murni).
 */
export function parseSha256Digest(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().toLowerCase();
  const hex = trimmed.startsWith('sha256:') ? trimmed.slice(7).trim() : trimmed;
  return /^[a-f0-9]{64}$/.test(hex) ? hex : undefined;
}

/**
 * Mengekstrak checksum SHA-256 untuk nama berkas tertentu dari isi berkas SHA256SUMS.txt.
 */
export function parseSha256SumsFile(
  sumsText: string | null | undefined,
  targetFileName: string
): string | undefined {
  if (!sumsText || !targetFileName) return undefined;
  const needle = targetFileName.trim().toLowerCase();
  for (const rawLine of sumsText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (!match) continue;
    const hash = match[1].toLowerCase();
    const filePart = match[2].trim().replace(/^.*[\\/]/, '').toLowerCase();
    if (filePart === needle) {
      return hash;
    }
  }
  return undefined;
}

/**
 * Mengurai string semver seperti "v2.2.0", "2.10.3", atau "2.2.0-beta.1".
 */
export function parseSemver(raw: string): ParsedSemver {
  const cleaned = String(raw || '').trim().replace(/^v/i, '');
  const [corePart, ...preParts] = cleaned.split('-');
  const nums = corePart.split('.').map((n) => {
    const parsed = parseInt(n, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  return {
    major: nums[0] ?? 0,
    minor: nums[1] ?? 0,
    patch: nums[2] ?? 0,
    prerelease: preParts.join('-').trim(),
  };
}

/**
 * Membandingkan dua versi semver.
 * Mengembalikan >0 jika a > b, <0 jika a < b, 0 jika sama.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;

  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  return pa.prerelease.localeCompare(pb.prerelease);
}

/**
 * Memastikan URL unduhan pembaruan hanya berasal dari HTTPS host resmi GitHub.
 */
export function isAllowedUpdateDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      ALLOWED_DOWNLOAD_HOSTS.has(host) ||
      host.endsWith('.githubusercontent.com') ||
      host.endsWith('.github.com')
    );
  } catch {
    return false;
  }
}

/**
 * Memilih berkas aset Windows .exe terbaik dari daftar aset GitHub Release
 * sesuai mode aplikasi pengguna ('installer' untuk Setup NSIS atau 'portable' untuk Portable .exe).
 */
export function pickBestWindowsAsset(
  assets: GitHubReleaseAssetLike[] | undefined,
  preference: 'installer' | 'portable' = 'portable'
): UpdateAssetInfo | undefined {
  if (!Array.isArray(assets) || assets.length === 0) return undefined;
  const exeAssets = assets.filter(
    (a) =>
      typeof a.name === 'string' &&
      a.name.toLowerCase().endsWith('.exe') &&
      typeof a.browser_download_url === 'string' &&
      isAllowedUpdateDownloadUrl(a.browser_download_url)
  );
  if (exeAssets.length === 0) return undefined;

  const preferred =
    preference === 'installer'
      ? exeAssets.find((a) => /hmw-pdf-studio.*setup\.exe$/i.test(a.name!)) ??
        exeAssets.find((a) => /setup\.exe$/i.test(a.name!)) ??
        exeAssets.find((a) => /hmw-pdf-studio.*portable\.exe$/i.test(a.name!)) ??
        exeAssets[0]
      : exeAssets.find((a) => /hmw-pdf-studio.*portable\.exe$/i.test(a.name!)) ??
        exeAssets.find((a) => /portable\.exe$/i.test(a.name!)) ??
        exeAssets.find((a) => /hmw-pdf-studio.*setup\.exe$/i.test(a.name!)) ??
        exeAssets[0];

  const sha256 = parseSha256Digest(preferred.digest);
  return {
    fileName: preferred.name!,
    downloadUrl: preferred.browser_download_url!,
    sizeBytes: Number(preferred.size) || 0,
    ...(sha256 ? { sha256 } : {}),
  };
}

/**
 * Membangun skrip Windows batch aman untuk mengganti file Portable .exe setelah proses lama keluar,
 * lalu meluncurkan versi terbaru secara otomatis.
 */
export function buildPortableUpdateBatchScript(params: {
  downloadedExePath: string;
  currentPortableExePath: string;
  targetFinalExePath: string;
  pidToWait: number;
}): string {
  const esc = (s: string) => s.replace(/%/g, '%%');
  const dl = esc(params.downloadedExePath);
  const curr = esc(params.currentPortableExePath);
  const finalTarget = esc(params.targetFinalExePath);
  const isSamePath =
    params.currentPortableExePath.toLowerCase() === params.targetFinalExePath.toLowerCase();

  return [
    '@echo off',
    'chcp 65001 >nul',
    'setlocal',
    `set "DL=${dl}"`,
    `set "CURR=${curr}"`,
    `set "FINAL=${finalTarget}"`,
    'set /a TRIES=0',
    ':WAIT_EXIT',
    `tasklist /FI "PID eq ${params.pidToWait}" 2>nul | find "${params.pidToWait}" >nul`,
    'if not errorlevel 1 (',
    '  set /a TRIES+=1',
    '  if %TRIES% LSS 40 (',
    '    timeout /t 1 /nobreak >nul',
    '    goto WAIT_EXIT',
    '  )',
    ')',
    'timeout /t 1 /nobreak >nul',
    'set /a CTRIES=0',
    ':COPY_LOOP',
    'copy /Y "%DL%" "%FINAL%" >nul 2>&1',
    'if errorlevel 1 (',
    '  set /a CTRIES+=1',
    '  if %CTRIES% LSS 15 (',
    '    timeout /t 1 /nobreak >nul',
    '    goto COPY_LOOP',
    '  )',
    '  start "" "%DL%"',
    '  goto CLEANUP',
    ')',
    ...(isSamePath ? [] : ['del /F /Q "%CURR%" >nul 2>&1']),
    'start "" "%FINAL%"',
    'del /F /Q "%DL%" >nul 2>&1',
    ':CLEANUP',
    'del /F /Q "%~f0" >nul 2>&1',
    '',
  ].join('\r\n');
}
