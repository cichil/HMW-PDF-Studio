import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  LoadedSourcePdf,
  PdfFormField,
  PdfOutlineItem,
  RotationAngle,
  VirtualPage,
} from '@/types/pdf';
import { getEffectiveRotation, normalizeRotation } from '@/lib/coordinates';
import { clearOcrSearchCacheForSource } from '@/lib/smartSearch';

let workerInitialized = false;

export function ensurePdfWorker(): void {
  if (workerInitialized || typeof window === 'undefined') return;
  try {
    pdfjsLib.GlobalWorkerOptions.workerPort = new PdfWorker();
  } catch {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }
  workerInitialized = true;
}

const pdfProxyCache = new Map<string, PDFDocumentProxy>();
const thumbnailCache = new Map<string, string>();
const pageTextCache = new Map<string, string>();
const formFieldsCache = new Map<string, PdfFormField[]>();

export function getCachedPdfProxy(sourceDocId: string): PDFDocumentProxy | undefined {
  return pdfProxyCache.get(sourceDocId);
}

export function releasePdfSourceCache(sourceDocId: string): void {
  const proxy = pdfProxyCache.get(sourceDocId);
  if (proxy) {
    void proxy.cleanup();
    pdfProxyCache.delete(sourceDocId);
  }
  for (const key of Array.from(thumbnailCache.keys())) {
    if (key.startsWith(`${sourceDocId}:`)) thumbnailCache.delete(key);
  }
  for (const key of Array.from(pageTextCache.keys())) {
    if (key.startsWith(`${sourceDocId}:`)) pageTextCache.delete(key);
  }
  for (const key of Array.from(formFieldsCache.keys())) {
    if (key.startsWith(`${sourceDocId}:`)) formFieldsCache.delete(key);
  }
  clearOcrSearchCacheForSource(sourceDocId);
}

async function resolveOutlineItems(
  pdfDoc: PDFDocumentProxy,
  sourceDocId: string,
  rawItems: Array<{ title: string; dest: unknown; items?: unknown[] }> | null
): Promise<PdfOutlineItem[]> {
  if (!rawItems || rawItems.length === 0) return [];
  const results: PdfOutlineItem[] = [];

  for (const item of rawItems) {
    let pageIdx = 0;
    try {
      let explicitDest = item.dest;
      if (typeof explicitDest === 'string') {
        explicitDest = await pdfDoc.getDestination(explicitDest);
      }
      if (Array.isArray(explicitDest) && explicitDest[0]) {
        const ref = explicitDest[0];
        if (typeof ref === 'object') {
          pageIdx = await pdfDoc.getPageIndex(ref as Parameters<PDFDocumentProxy['getPageIndex']>[0]);
        } else if (typeof ref === 'number') {
          pageIdx = ref;
        }
      }
    } catch {
      pageIdx = 0;
    }

    const children = await resolveOutlineItems(
      pdfDoc,
      sourceDocId,
      (item.items as Array<{ title: string; dest: unknown; items?: unknown[] }>) ?? null
    );

    results.push({
      title: item.title || 'Bagian Tanpa Judul',
      sourceDocId,
      sourcePageIndex: Math.max(0, Math.min(pdfDoc.numPages - 1, pageIdx)),
      items: children,
    });
  }

  return results;
}

export class PdfPasswordRequiredError extends Error {
  public readonly fileName: string;
  public readonly reason: 'need-password' | 'incorrect-password';

  constructor(fileName: string, reason: 'need-password' | 'incorrect-password') {
    super(
      reason === 'incorrect-password'
        ? `Password salah untuk membuka "${fileName}".`
        : `Dokumen "${fileName}" dilindungi password.`
    );
    this.name = 'PdfPasswordRequiredError';
    this.fileName = fileName;
    this.reason = reason;
  }
}

export async function loadPdfSourceFromBytes(params: {
  fileName: string;
  filePath?: string;
  bytes: Uint8Array;
  password?: string;
}): Promise<{ source: LoadedSourcePdf; pages: VirtualPage[] }> {
  ensurePdfWorker();

  const sourceId = `src_${crypto.randomUUID()}`;
  // Salin buffer agar pdfjs worker tidak men-detach Uint8Array asli yang dipakai pdf-lib
  const preservedBytes = new Uint8Array(params.bytes);
  const workerCopy = preservedBytes.slice();

  const loadingTask = pdfjsLib.getDocument({
    data: workerCopy,
    ...(params.password !== undefined ? { password: params.password } : {}),
  });

  let pdfDoc: PDFDocumentProxy;
  try {
    pdfDoc = await loadingTask.promise;
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'name' in err && err.name === 'PasswordException') {
      const code = 'code' in err ? Number(err.code) : 1;
      throw new PdfPasswordRequiredError(
        params.fileName,
        code === 2 ? 'incorrect-password' : 'need-password'
      );
    }
    throw err;
  }

  pdfProxyCache.set(sourceId, pdfDoc);

  let outline: PdfOutlineItem[] = [];
  try {
    const rawOutline = await pdfDoc.getOutline();
    outline = await resolveOutlineItems(
      pdfDoc,
      sourceId,
      rawOutline as Array<{ title: string; dest: unknown; items?: unknown[] }> | null
    );
  } catch {
    outline = [];
  }

  const pages: VirtualPage[] = [];

  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const pdfPage: PDFPageProxy = await pdfDoc.getPage(i);
    const view = pdfPage.view; // [x1, y1, x2, y2] unrotated PDF points
    const cropXPt = view[0] ?? 0;
    const cropYPt = view[1] ?? 0;
    const widthPt = Math.max(1, (view[2] ?? 595) - cropXPt);
    const heightPt = Math.max(1, (view[3] ?? 842) - cropYPt);
    const baseRotation: RotationAngle = normalizeRotation(pdfPage.rotate);

    // Deteksi nilai awal AcroForm pada halaman ini
    const fields = await getPageFormFields(sourceId, i - 1);
    const initialFormValues: Record<string, string | boolean> = {};
    for (const f of fields) {
      if (!(f.fieldName in initialFormValues)) {
        initialFormValues[f.fieldName] = f.defaultValue;
      }
    }

    pages.push({
      id: `page_${crypto.randomUUID()}`,
      sourceDocId: sourceId,
      sourcePageIndex: i - 1,
      baseRotation,
      addedRotation: 0,
      widthPt,
      heightPt,
      cropXPt,
      cropYPt,
      annotations: [],
      formValues: initialFormValues,
    });
  }

  const source: LoadedSourcePdf = {
    id: sourceId,
    fileName: params.fileName,
    filePath: params.filePath,
    bytes: preservedBytes,
    pageCount: pdfDoc.numPages,
    outline,
    isEncryptedSource: Boolean(params.password && params.password.length > 0),
    openPassword: params.password,
  };

  return { source, pages };
}

export async function renderPageToCanvas(params: {
  sourceDocId: string;
  sourcePageIndex: number;
  effectiveRotation: RotationAngle;
  scale: number;
  canvas: HTMLCanvasElement;
}): Promise<{ cancel: () => void; promise: Promise<void> }> {
  const pdfDoc = pdfProxyCache.get(params.sourceDocId);
  if (!pdfDoc) {
    throw new Error('Dokumen sumber PDF tidak ditemukan di memori.');
  }

  const page = await pdfDoc.getPage(params.sourcePageIndex + 1);
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const cssViewport = page.getViewport({
    scale: params.scale,
    rotation: params.effectiveRotation,
  });
  const renderViewport = page.getViewport({
    scale: params.scale * dpr,
    rotation: params.effectiveRotation,
  });

  const canvas = params.canvas;
  canvas.width = Math.floor(renderViewport.width);
  canvas.height = Math.floor(renderViewport.height);
  canvas.style.width = `${Math.floor(cssViewport.width)}px`;
  canvas.style.height = `${Math.floor(cssViewport.height)}px`;

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Tidak dapat membuat context canvas 2D.');
  }

  // Isi latar putih seketika sebelum worker merender agar canvas alpha:false tidak berkedip hitam
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const renderTask: RenderTask = page.render({
    canvas,
    canvasContext: ctx,
    viewport: renderViewport,
    annotationMode: pdfjsLib.AnnotationMode.ENABLE_FORMS,
  });

  return {
    cancel: () => {
      try {
        renderTask.cancel();
      } catch {
        // Abaikan pembatalan render
      }
    },
    promise: renderTask.promise.catch((err: unknown) => {
      if (err && typeof err === 'object' && 'name' in err && err.name === 'RenderingCancelledException') {
        return;
      }
      throw err;
    }),
  };
}

export function peekCachedThumbnailDataUrl(
  page: VirtualPage,
  targetWidthPx = 175
): string {
  const effectiveRotation = getEffectiveRotation(page.baseRotation, page.addedRotation);
  const cacheKey = `${page.sourceDocId}:${page.sourcePageIndex}:${effectiveRotation}:${targetWidthPx}`;
  return thumbnailCache.get(cacheKey) ?? '';
}

export async function getPageThumbnailDataUrl(page: VirtualPage, targetWidthPx = 180): Promise<string> {
  const effectiveRotation = getEffectiveRotation(page.baseRotation, page.addedRotation);
  const cacheKey = `${page.sourceDocId}:${page.sourcePageIndex}:${effectiveRotation}:${targetWidthPx}`;
  const cached = thumbnailCache.get(cacheKey);
  if (cached) return cached;

  const pdfDoc = pdfProxyCache.get(page.sourceDocId);
  if (!pdfDoc) return '';

  const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
  const baseVp = pdfPage.getViewport({ scale: 1, rotation: effectiveRotation });
  const scale = targetWidthPx / Math.max(1, baseVp.width);
  const vp = pdfPage.getViewport({ scale, rotation: effectiveRotation });

  const offscreen = document.createElement('canvas');
  offscreen.width = Math.max(1, Math.floor(vp.width));
  offscreen.height = Math.max(1, Math.floor(vp.height));
  const ctx = offscreen.getContext('2d', { alpha: false });
  if (!ctx) return '';

  await pdfPage.render({
    canvas: offscreen,
    canvasContext: ctx,
    viewport: vp,
  }).promise;

  const dataUrl = offscreen.toDataURL('image/jpeg', 0.82);
  thumbnailCache.set(cacheKey, dataUrl);
  return dataUrl;
}

export async function getPagePlainText(sourceDocId: string, sourcePageIndex: number): Promise<string> {
  const key = `${sourceDocId}:${sourcePageIndex}`;
  const cached = pageTextCache.get(key);
  if (cached !== undefined) return cached;

  const pdfDoc = pdfProxyCache.get(sourceDocId);
  if (!pdfDoc) return '';

  const pdfPage = await pdfDoc.getPage(sourcePageIndex + 1);
  const content = await pdfPage.getTextContent();
  const joined = content.items
    .map((item) => ('str' in item ? item.str : ''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  pageTextCache.set(key, joined);
  return joined;
}

export async function getPageFormFields(
  sourceDocId: string,
  sourcePageIndex: number
): Promise<PdfFormField[]> {
  const key = `${sourceDocId}:${sourcePageIndex}`;
  const cached = formFieldsCache.get(key);
  if (cached) return cached;

  const pdfDoc = pdfProxyCache.get(sourceDocId);
  if (!pdfDoc) return [];

  try {
    const pdfPage = await pdfDoc.getPage(sourcePageIndex + 1);
    const rawAnnots = (await pdfPage.getAnnotations({ intent: 'display' })) as Array<
      Record<string, unknown>
    >;

    const fields: PdfFormField[] = [];
    for (const a of rawAnnots) {
      if (a.subtype !== 'Widget' || !a.fieldName || typeof a.fieldName !== 'string') {
        continue;
      }
      const rect = Array.isArray(a.rect) && a.rect.length === 4
        ? (a.rect as [number, number, number, number])
        : null;
      if (!rect) continue;

      const rawType = String(a.fieldType ?? '');
      const id = String(a.id ?? `${a.fieldName}_${fields.length}`);
      const readOnly = Boolean(a.readOnly);

      if (rawType === 'Tx') {
        fields.push({
          id,
          fieldName: a.fieldName,
          fieldType: 'text',
          rectPt: rect,
          defaultValue: typeof a.fieldValue === 'string' ? a.fieldValue : '',
          multiLine: Boolean(a.multiLine),
          readOnly,
        });
      } else if (rawType === 'Btn') {
        if (a.checkBox) {
          const exportVal = typeof a.exportValue === 'string' ? a.exportValue : 'Yes';
          const isChecked =
            a.fieldValue === true ||
            (typeof a.fieldValue === 'string' &&
              a.fieldValue !== 'Off' &&
              a.fieldValue !== '');
          fields.push({
            id,
            fieldName: a.fieldName,
            fieldType: 'checkbox',
            rectPt: rect,
            defaultValue: isChecked,
            exportValue: exportVal,
            readOnly,
          });
        } else if (a.radioButton) {
          const buttonValue = String(a.buttonValue ?? id);
          fields.push({
            id,
            fieldName: a.fieldName,
            fieldType: 'radio',
            rectPt: rect,
            defaultValue: typeof a.fieldValue === 'string' ? a.fieldValue : '',
            radioValue: buttonValue,
            readOnly,
          });
        }
      } else if (rawType === 'Ch') {
        const rawOpts = Array.isArray(a.options)
          ? (a.options as Array<{ exportValue?: string; displayValue?: string }>)
          : [];
        const options = rawOpts.map((o) => ({
          exportValue: String(o.exportValue ?? o.displayValue ?? ''),
          displayValue: String(o.displayValue ?? o.exportValue ?? ''),
        }));
        const val = Array.isArray(a.fieldValue)
          ? String(a.fieldValue[0] ?? '')
          : typeof a.fieldValue === 'string'
            ? a.fieldValue
            : '';
        fields.push({
          id,
          fieldName: a.fieldName,
          fieldType: 'select',
          rectPt: rect,
          defaultValue: val,
          options,
          readOnly,
        });
      }
    }

    formFieldsCache.set(key, fields);
    return fields;
  } catch {
    return [];
  }
}

export async function normalizeImageDataUrlToPngOrJpeg(
  dataUrl: string,
  mimeType: string
): Promise<{ dataUrl: string; mimeType: 'image/png' | 'image/jpeg'; aspectRatio: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = Math.max(1, img.naturalWidth);
      const h = Math.max(1, img.naturalHeight);
      const aspectRatio = w / h;

      if (mimeType === 'image/png' || mimeType === 'image/jpeg') {
        resolve({
          dataUrl,
          mimeType,
          aspectRatio,
        });
        return;
      }

      // Konversi format lain (mis. WebP) ke PNG agar didukung pdf-lib
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Gagal mengonversi gambar ke PNG.'));
        return;
      }
      ctx.drawImage(img, 0, 0);
      resolve({
        dataUrl: canvas.toDataURL('image/png'),
        mimeType: 'image/png',
        aspectRatio,
      });
    };
    img.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    img.src = dataUrl;
  });
}
