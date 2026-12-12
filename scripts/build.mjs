import { build as esbuild } from 'esbuild';
import { build as viteBuild } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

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
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, dst);
    }
  }
}

async function runBuild() {
  copyTessdataAssets();
  const shared = {
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    external: ['electron'],
    minify: true,
    treeShaking: true,
    legalComments: 'none',
    drop: ['debugger'],
    logLevel: 'info',
  };

  await Promise.all([
    esbuild({
      ...shared,
      entryPoints: [path.join(rootDir, 'electron/main.ts')],
      outfile: path.join(rootDir, 'dist-electron/main.cjs'),
    }),
    esbuild({
      ...shared,
      entryPoints: [path.join(rootDir, 'electron/preload.ts')],
      outfile: path.join(rootDir, 'dist-electron/preload.cjs'),
    }),
    esbuild({
      ...shared,
      entryPoints: [path.join(rootDir, 'electron/ocrWorkerEntry.ts')],
      outfile: path.join(rootDir, 'dist-electron/ocr-worker.cjs'),
    }),
  ]);

  await viteBuild({
    root: rootDir,
    configFile: path.join(rootDir, 'vite.config.ts'),
  });

  console.log('[HMW PDF Studio] Build renderer (dist/) & Electron (dist-electron/) selesai.');
}

runBuild().catch((err) => {
  console.error(err);
  process.exit(1);
});
