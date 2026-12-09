// Custom Node worker entry for Tesseract.js with inline WASM core (zero external .wasm lookup)
import { parentPort } from 'node:worker_threads';
// @ts-expect-error internal untyped CJS modules in tesseract.js
import worker from 'tesseract.js/src/worker-script';
// @ts-expect-error internal untyped CJS modules in tesseract.js
import gunzip from 'tesseract.js/src/worker-script/node/gunzip';
// @ts-expect-error internal untyped CJS modules in tesseract.js
import cache from 'tesseract.js/src/worker-script/node/cache';
// @ts-expect-error inline base64 WASM LSTM core
import TesseractCoreSimdLstm from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js';

let cachedCore: unknown = null;

async function getCore(_oem: unknown, _corePath: unknown, res: { progress: (p: unknown) => void }) {
  if (!cachedCore) {
    res.progress({ status: 'loading tesseract core', progress: 0 });
    cachedCore = TesseractCoreSimdLstm;
    res.progress({ status: 'loading tesseract core', progress: 1 });
  }
  return cachedCore;
}

if (parentPort) {
  parentPort.on('message', (packet: unknown) => {
    worker.dispatchHandlers(packet, (obj: unknown) => parentPort?.postMessage(obj));
  });
}

worker.setAdapter({
  getCore,
  gunzip,
  fetch: globalThis.fetch,
  ...cache,
});
