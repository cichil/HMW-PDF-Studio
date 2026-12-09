import path from 'node:path';
import { app } from 'electron';
import { createWorker, OEM, type Worker as TesseractWorker } from 'tesseract.js';
import type { OcrWordBox } from '../src/types/electron';

export type OcrLanguageCode = 'ind+eng' | 'ind' | 'eng';

let activeWorker: TesseractWorker | null = null;
let activeLang: OcrLanguageCode | null = null;
let workerBusyQueue: Promise<unknown> = Promise.resolve();

function resolveUnpackedElectronDir(): string {
  return __dirname.replace('app.asar', 'app.asar.unpacked');
}

export function getLocalTessdataPath(): string {
  return path.join(resolveUnpackedElectronDir(), 'tessdata');
}

export function getLocalOcrWorkerPath(): string {
  return path.join(resolveUnpackedElectronDir(), 'ocr-worker.cjs');
}

export function parseTesseractTsvWords(tsv: string | null | undefined): OcrWordBox[] {
  if (!tsv) return [];
  const lines = tsv.split(/\r?\n/);
  const words: OcrWordBox[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = line.split('\t');
    // Level 5 pada output TSV Tesseract adalah level kata (word)
    if (cols.length < 12 || cols[0] !== '5') continue;
    const text = cols.slice(11).join('\t').trim();
    if (!text) continue;

    const left = Number(cols[6]) || 0;
    const top = Number(cols[7]) || 0;
    const width = Number(cols[8]) || 0;
    const height = Number(cols[9]) || 0;
    const confidence = Number(cols[10]) || 0;

    if (width <= 0 || height <= 0) continue;
    words.push({
      text,
      confidence,
      left,
      top,
      width,
      height,
    });
  }

  return words;
}

async function ensureOcrWorker(lang: OcrLanguageCode): Promise<TesseractWorker> {
  if (activeWorker && activeLang === lang) {
    return activeWorker;
  }

  if (activeWorker) {
    try {
      await activeWorker.terminate();
    } catch {
      // Abaikan kesalahan terminasi worker lama
    }
    activeWorker = null;
    activeLang = null;
  }

  const workerPath = getLocalOcrWorkerPath();
  const langPath = getLocalTessdataPath();
  const cachePath = path.join(app.getPath('userData'), 'ocr-cache');

  const langsArray = lang.split('+');
  const created = await createWorker(langsArray, OEM.LSTM_ONLY, {
    workerPath,
    langPath,
    cachePath,
    cacheMethod: 'none',
    gzip: true,
    errorHandler: (err) => {
      console.error('[HMW OCR Worker Error]', err);
    },
  });

  activeWorker = created;
  activeLang = lang;
  return created;
}

export function recognizePageImageOffline(params: {
  imageBytes: Uint8Array;
  lang: OcrLanguageCode;
  includeWordBoxes?: boolean;
}): Promise<{ text: string; confidence: number; words: OcrWordBox[] }> {
  const run = async () => {
    const worker = await ensureOcrWorker(params.lang);
    const imgBuffer = Buffer.from(params.imageBytes);
    const result = await worker.recognize(
      imgBuffer,
      {},
      {
        text: true,
        tsv: Boolean(params.includeWordBoxes),
      }
    );

    const words = params.includeWordBoxes
      ? parseTesseractTsvWords(result.data.tsv)
      : [];

    return {
      text: result.data.text ?? '',
      confidence: result.data.confidence ?? 0,
      words,
    };
  };

  const queued = workerBusyQueue.then(run, run);
  workerBusyQueue = queued.catch(() => undefined);
  return queued;
}

export async function shutdownOcrWorker(): Promise<void> {
  if (activeWorker) {
    try {
      await activeWorker.terminate();
    } catch {
      // Abaikan
    }
    activeWorker = null;
    activeLang = null;
  }
}
