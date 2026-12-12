import { describe, expect, it } from 'vitest';
import {
  buildPortableUpdateBatchScript,
  compareSemver,
  isAllowedUpdateDownloadUrl,
  parseSemver,
  parseSha256Digest,
  parseSha256SumsFile,
  pickBestWindowsAsset,
} from '@/lib/updateHelpers';
import { useDocumentStore } from '@/store/useDocumentStore';

describe('Auto-Update Semver, Security & Portable Self-Updater Helpers', () => {
  it('parses and compares semantic versions accurately including multi-digit & prerelease tags', () => {
    expect(parseSemver('v2.10.3')).toEqual({
      major: 2,
      minor: 10,
      patch: 3,
      prerelease: '',
    });
    expect(compareSemver('2.2.0', '2.1.0')).toBeGreaterThan(0);
    expect(compareSemver('v2.10.0', 'v2.2.0')).toBeGreaterThan(0);
    expect(compareSemver('2.2.0', '2.2.0-beta.1')).toBeGreaterThan(0);
    expect(compareSemver('v2.2.0', '2.2.0')).toBe(0);
    expect(compareSemver('2.1.9', '2.2.0')).toBeLessThan(0);
  });

  it('allows only HTTPS GitHub release/CDN hosts and blocks untrusted URLs', () => {
    expect(
      isAllowedUpdateDownloadUrl(
        'https://github.com/cichil/HMW-PDF-Studio/releases/download/v2.2.0/HMW-PDF-Studio-2.2.0-Portable.exe'
      )
    ).toBe(true);
    expect(
      isAllowedUpdateDownloadUrl(
        'https://objects.githubusercontent.com/github-production-release-asset-2e65be/abc'
      )
    ).toBe(true);
    expect(isAllowedUpdateDownloadUrl('http://github.com/cichil/HMW-PDF-Studio/file.exe')).toBe(
      false
    );
    expect(isAllowedUpdateDownloadUrl('https://evil-mirror.example.com/payload.exe')).toBe(false);
  });

  it('selects Setup.exe for installed mode and Portable.exe for portable mode from GitHub release assets', () => {
    const assets = [
      {
        name: 'checksums.txt',
        browser_download_url: 'https://github.com/cichil/HMW-PDF-Studio/releases/download/v2.2.1/checksums.txt',
        size: 120,
      },
      {
        name: 'HMW-PDF-Studio-2.2.1-Setup.exe',
        browser_download_url:
          'https://github.com/cichil/HMW-PDF-Studio/releases/download/v2.2.1/HMW-PDF-Studio-2.2.1-Setup.exe',
        size: 118_000_000,
      },
      {
        name: 'HMW-PDF-Studio-2.2.1-Portable.exe',
        browser_download_url:
          'https://github.com/cichil/HMW-PDF-Studio/releases/download/v2.2.1/HMW-PDF-Studio-2.2.1-Portable.exe',
        size: 125_000_000,
      },
    ];

    const portableAsset = pickBestWindowsAsset(assets, 'portable');
    expect(portableAsset?.fileName).toBe('HMW-PDF-Studio-2.2.1-Portable.exe');
    expect(portableAsset?.sizeBytes).toBe(125_000_000);

    const installerAsset = pickBestWindowsAsset(assets, 'installer');
    expect(installerAsset?.fileName).toBe('HMW-PDF-Studio-2.2.1-Setup.exe');
    expect(installerAsset?.sizeBytes).toBe(118_000_000);
  });

  it('generates safe Windows portable self-replacement batch scripts for both renamed and versioned filenames', () => {
    const versionedScript = buildPortableUpdateBatchScript({
      downloadedExePath: 'C:\\Temp\\HMW-PDF-Studio-2.3.0-Portable.exe',
      currentPortableExePath: 'D:\\Apps\\HMW-PDF-Studio-2.2.0-Portable.exe',
      targetFinalExePath: 'D:\\Apps\\HMW-PDF-Studio-2.3.0-Portable.exe',
      pidToWait: 9876,
    });
    expect(versionedScript).toContain('PID eq 9876');
    expect(versionedScript).toContain('copy /Y "%DL%" "%FINAL%"');
    expect(versionedScript).toContain('del /F /Q "%CURR%"');
    expect(versionedScript).toContain('start "" "%FINAL%"');

    const inPlaceScript = buildPortableUpdateBatchScript({
      downloadedExePath: 'C:\\Temp\\HMW-PDF-Studio-2.3.0-Portable.exe',
      currentPortableExePath: 'D:\\Apps\\HMW PDF Studio.exe',
      targetFinalExePath: 'D:\\Apps\\HMW PDF Studio.exe',
      pidToWait: 4321,
    });
    expect(inPlaceScript).not.toContain('del /F /Q "%CURR%"');
    expect(inPlaceScript).toContain('start "" "%FINAL%"');
  });

  it('tracks update dismissal, version skipping, and download progress cleanly in store', () => {
    useDocumentStore.setState({
      updateInfo: {
        status: 'update-available',
        currentVersion: '2.2.0',
        latestVersion: '2.3.0',
        hasUpdate: true,
        releaseUrl: 'https://github.com/cichil/HMW-PDF-Studio/releases/tag/v2.3.0',
        checkedAt: Date.now(),
        isPortableMode: true,
      },
      updateBannerDismissed: false,
      skippedUpdateVersion: '',
      updateModalOpen: true,
    });

    useDocumentStore.getState().setUpdateDownloadProgress({
      percent: 64,
      transferredBytes: 64_000_000,
      totalBytes: 100_000_000,
      bytesPerSecond: 8_000_000,
    });
    expect(useDocumentStore.getState().updateDownloadProgress?.percent).toBe(64);

    useDocumentStore.getState().skipUpdateVersion('2.3.0');
    expect(useDocumentStore.getState().skippedUpdateVersion).toBe('2.3.0');
    expect(useDocumentStore.getState().updateBannerDismissed).toBe(true);
    expect(useDocumentStore.getState().updateModalOpen).toBe(false);
  });

  it('extracts and validates cryptographic SHA-256 digests from GitHub API and SHA256SUMS.txt', () => {
    const validHex = 'a3f1e9c2b4d678901234567890abcdef1234567890abcdef1234567890abcdef';
    expect(parseSha256Digest(`sha256:${validHex.toUpperCase()}`)).toBe(validHex);
    expect(parseSha256Digest(validHex)).toBe(validHex);
    expect(parseSha256Digest('sha256:not-a-valid-hash')).toBeUndefined();
    expect(parseSha256Digest('1234')).toBeUndefined();

    const sumsContent = [
      '# HMW PDF Studio Release Checksums',
      `${validHex}  HMW-PDF-Studio-2.3.1-Setup.exe`,
      'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb *release/HMW-PDF-Studio-2.3.1-Portable.exe',
    ].join('\n');

    expect(parseSha256SumsFile(sumsContent, 'HMW-PDF-Studio-2.3.1-Setup.exe')).toBe(validHex);
    expect(parseSha256SumsFile(sumsContent, 'HMW-PDF-Studio-2.3.1-Portable.exe')).toBe(
      'b'.repeat(64)
    );
    expect(parseSha256SumsFile(sumsContent, 'Unknown.exe')).toBeUndefined();

    const assetWithDigest = pickBestWindowsAsset(
      [
        {
          name: 'HMW-PDF-Studio-2.3.1-Setup.exe',
          browser_download_url:
            'https://github.com/cichil/HMW-PDF-Studio/releases/download/v2.3.1/HMW-PDF-Studio-2.3.1-Setup.exe',
          size: 103_000_000,
          digest: `sha256:${validHex}`,
        },
      ],
      'installer'
    );
    expect(assetWithDigest?.sha256).toBe(validHex);
  });
});
