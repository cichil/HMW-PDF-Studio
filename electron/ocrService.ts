import path from 'node:path';
import { app } from 'electron';
import { createWorker, OEM, PSM, type Worker as TesseractWorker } from 'tesseract.js';
import type { OcrWordBox } from '../src/types/electron';

export type OcrLanguageCode = 'ind+eng' | 'ind' | 'eng';

let activeWorker: TesseractWorker | null = null;
let activeLang: OcrLanguageCode | null = null;
let activeDpi = 300;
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

/**
 * Mengurai output TSV Tesseract menjadi daftar kata lengkap dengan hierarki blok/paragraf/baris
 * serta membuang artefak garis tepi / noise murni ber-confidence sangat rendah.
 */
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

    const blockNum = Number(cols[2]) || 0;
    const parNum = Number(cols[3]) || 0;
    const lineNum = Number(cols[4]) || 0;
    const wordNum = Number(cols[5]) || 0;
    const left = Number(cols[6]) || 0;
    const top = Number(cols[7]) || 0;
    const width = Number(cols[8]) || 0;
    const height = Number(cols[9]) || 0;
    const confidence = Number(cols[10]) || 0;

    if (width <= 0 || height <= 0) continue;

    // Buang halusinasi garis bingkai / noise simbol tunggal tanpa huruf/angka dengan confidence sangat rendah
    const hasAlphaNum = /[\p{L}\p{N}]/u.test(text);
    if (!hasAlphaNum) {
      const isCommonPunct = /^[:;.,!?()[\]/\\\-–—•*+%Rp$€£]+$/.test(text);
      if (!isCommonPunct && confidence < 45) continue;
      if (confidence < 18) continue;
      // Garis vertikal tipis panjang dari bingkai tabel yang salah dibaca "|" atau "!"
      if (height > width * 10 && confidence < 70) continue;
    } else if (confidence >= 0 && confidence < 12 && text.length === 1) {
      // Karakter tunggal ber-confidence hampir nol dari bintik scan
      continue;
    }

    words.push({
      text,
      confidence,
      left,
      top,
      width,
      height,
      blockNum,
      parNum,
      lineNum,
      wordNum,
    });
  }

  return words;
}

async function ensureOcrWorker(lang: OcrLanguageCode, dpi = 300): Promise<TesseractWorker> {
  const safeDpi = Math.max(72, Math.min(600, Math.round(dpi)));

  if (activeWorker && activeLang === lang) {
    if (activeDpi !== safeDpi) {
      await activeWorker.setParameters({
        user_defined_dpi: String(safeDpi),
      });
      activeDpi = safeDpi;
    }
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

  await created.setParameters({
    tessedit_pageseg_mode: PSM.AUTO,
    preserve_interword_spaces: '1',
    user_defined_dpi: String(safeDpi),
  });

  activeWorker = created;
  activeLang = lang;
  activeDpi = safeDpi;
  return created;
}

export function recognizePageImageOffline(params: {
  imageBytes: Uint8Array;
  lang: OcrLanguageCode;
  includeWordBoxes?: boolean;
  dpi?: number;
}): Promise<{ text: string; confidence: number; words: OcrWordBox[] }> {
  const run = async () => {
    const targetDpi = params.dpi ?? 300;
    const worker = await ensureOcrWorker(params.lang, targetDpi);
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

    // Hitung rata-rata confidence berbobot kata bermakna agar lebih akurat daripada rata-rata blok kosong
    let confidence = result.data.confidence ?? 0;
    const alphaWords = words.filter((w) => w.confidence > 0 && /[\p{L}\p{N}]/u.test(w.text));
    if (alphaWords.length > 0) {
      const sumConf = alphaWords.reduce((acc, w) => acc + w.confidence, 0);
      confidence = Math.round((sumConf / alphaWords.length) * 10) / 10;
    }

    return {
      text: result.data.text ?? '',
      confidence,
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
