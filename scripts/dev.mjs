import { build } from 'esbuild';
import { createServer } from 'vite';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function ensureElectronBinary() {
  const pathTxt = path.join(rootDir, 'node_modules/electron/path.txt');
  if (!fs.existsSync(pathTxt)) {
    console.log('[HMW PDF Studio] Mengunduh binary Electron pertama kali...');
    execFileSync(process.execPath, [path.join(rootDir, 'node_modules/electron/install.js')], {
      stdio: 'inherit',
    });
  }
}

function copyTessdataAssets() {
  const destDir = path.join(rootDir, 'dist-electron/tessdata');
  fs.mkdirSync(destDir, { recursive: true });
  const pairs = [
    [
      path.join(rootDir, 'node_modules/@tesseract.js-data/ind/4.0.0_best_int/ind.traineddata.gz'),
      path.join(destDir, 'ind.traineddata.gz'),
    ],
    [
      path.join(rootDir, 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'),
      path.join(destDir, 'eng.traineddata.gz'),
    ],
  ];
  for (const [src, dst] of pairs) {
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      fs.copyFileSync(src, dst);
    }
  }
}

async function bundleElectron() {
  copyTessdataAssets();
  const shared = {
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    external: ['electron'],
    sourcemap: true,
    logLevel: 'info',
  };

  await Promise.all([
    build({
      ...shared,
      entryPoints: [path.join(rootDir, 'electron/main.ts')],
      outfile: path.join(rootDir, 'dist-electron/main.cjs'),
    }),
    build({
      ...shared,
      entryPoints: [path.join(rootDir, 'electron/preload.ts')],
      outfile: path.join(rootDir, 'dist-electron/preload.cjs'),
    }),
    build({
      ...shared,
      sourcemap: false,
      entryPoints: [path.join(rootDir, 'electron/ocrWorkerEntry.ts')],
      outfile: path.join(rootDir, 'dist-electron/ocr-worker.cjs'),
    }),
  ]);
}

async function start() {
  ensureElectronBinary();
  await bundleElectron();

  const viteServer = await createServer({
    root: rootDir,
    configFile: path.join(rootDir, 'vite.config.ts'),
  });
  await viteServer.listen();
  const devUrl = viteServer.resolvedUrls?.local?.[0] ?? 'http://localhost:5173';
  console.log(`[HMW PDF Studio] Vite Dev Server aktif di ${devUrl}`);

  const electronBinary = require('electron');
  const env = { ...process.env, ELECTRON_RENDERER_URL: devUrl };
  delete env.ELECTRON_RUN_AS_NODE;

  const child = spawn(String(electronBinary), [rootDir], {
    stdio: 'inherit',
    env,
  });

  child.on('close', async (code) => {
    await viteServer.close();
    process.exit(code ?? 0);
  });
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
