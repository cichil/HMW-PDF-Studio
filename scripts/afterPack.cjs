const fs = require('node:fs');
const path = require('node:path');

const KEEP_LOCALES = new Set(['en-us.pak', 'id.pak']);

// Pustaka opsional WebGPU HLSL compiler (24.6 MB) yang hanya dimuat dinamis bila aplikasi memanggil WebGPU 3D
const OPTIONAL_PRUNE_FILES = ['dxcompiler.dll', 'dxil.dll'];

/**
 * Hook afterPack electron-builder: memangkas file bahasa Chromium tak terpakai
 * dan compiler shader WebGPU 3D yang tidak dibutuhkan oleh HMW PDF Studio.
 */
exports.default = async function afterPack(context) {
  const appOutDir = context.appOutDir;
  let totalSavedBytes = 0;

  // 1. Pangkas locales/*.pak selain en-US & id
  const localesDir = path.join(appOutDir, 'locales');
  if (fs.existsSync(localesDir)) {
    for (const file of fs.readdirSync(localesDir)) {
      if (!KEEP_LOCALES.has(file.toLowerCase())) {
        const fullPath = path.join(localesDir, file);
        try {
          const stat = fs.statSync(fullPath);
          fs.rmSync(fullPath, { force: true });
          totalSavedBytes += stat.size;
        } catch {
          // Abaikan bila terkunci
        }
      }
    }
  }

  // 2. Pangkas DLL WebGPU DXC opsional (tetap menjaga d3dcompiler_47.dll & ffmpeg.dll 100% utuh)
  for (const fileName of OPTIONAL_PRUNE_FILES) {
    const fullPath = path.join(appOutDir, fileName);
    if (fs.existsSync(fullPath)) {
      try {
        const stat = fs.statSync(fullPath);
        fs.rmSync(fullPath, { force: true });
        totalSavedBytes += stat.size;
      } catch {
        // Abaikan
      }
    }
  }

  const savedMb = (totalSavedBytes / (1024 * 1024)).toFixed(2);
  console.log(`[HMW afterPack] Berhasil memangkas file runtime tak terpakai: -${savedMb} MB`);
};
