import * as pdfjsLib from 'pdfjs-dist';
import type { VirtualPage } from '@/types/pdf';
import { getCachedPdfProxy } from '@/lib/pdfLoader';

export interface ExtractedPdfImageItem {
  id: string;
  pageNumber: number;
  widthPx: number;
  heightPx: number;
  dataUrl: string;
  pngBytes: Uint8Array;
  fileName: string;
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const idx = dataUrl.indexOf(',');
  const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

interface RawPdfJsImageLike {
  width?: number;
  height?: number;
  bitmap?: ImageBitmap;
  data?: Uint8Array | Uint8ClampedArray;
  kind?: number;
}

function drawPdfJsImageToPngDataUrl(rawImg: RawPdfJsImageLike): string | null {
  if (typeof document === 'undefined') return null;
  const w = Math.floor(Number(rawImg.width) || 0);
  const h = Math.floor(Number(rawImg.height) || 0);
  if (w < 16 || h < 16) return null;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (rawImg.bitmap) {
    ctx.drawImage(rawImg.bitmap, 0, 0, w, h);
    return canvas.toDataURL('image/png');
  }

  const data = rawImg.data;
  if (!data) return null;

  const rgba = new Uint8ClampedArray(w * h * 4);
  const pixelCount = w * h;

  if (data.length === pixelCount * 4) {
    rgba.set(data);
  } else if (data.length === pixelCount * 3) {
    for (let i = 0, j = 0; i < pixelCount; i++, j += 3) {
      const dst = i * 4;
      rgba[dst] = data[j];
      rgba[dst + 1] = data[j + 1];
      rgba[dst + 2] = data[j + 2];
      rgba[dst + 3] = 255;
    }
  } else if (rawImg.kind === 1 || data.length >= Math.ceil(pixelCount / 8)) {
    // 1-bit grayscale bitmap
    let bitIndex = 0;
    for (let y = 0; y < h; y++) {
      const rowByteOffset = Math.ceil(w / 8) * y;
      for (let x = 0; x < w; x++) {
        const byteVal = data[rowByteOffset + (x >> 3)] ?? 0;
        const bit = (byteVal >> (7 - (x & 7))) & 1;
        const val = bit ? 255 : 0;
        const dst = bitIndex * 4;
        rgba[dst] = val;
        rgba[dst + 1] = val;
        rgba[dst + 2] = val;
        rgba[dst + 3] = 255;
        bitIndex++;
      }
    }
  } else {
    return null;
  }

  ctx.putImageData(new ImageData(rgba, w, h), 0, 0);
  return canvas.toDataURL('image/png');
}

function getObjWithTimeout(
  pool: { get: (id: string, cb: (obj: unknown) => void) => void },
  objId: string,
  timeoutMs = 1800
): Promise<unknown> {
  return new Promise((resolve) => {
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        resolve(null);
      }
    }, timeoutMs);

    try {
      pool.get(objId, (obj) => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(obj);
        }
      });
    } catch {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve(null);
      }
    }
  });
}

/**
 * Mengekstrak seluruh objek gambar raster asli (foto, bagan, logo, tanda tangan, hasil scan)
 * pada resolusi piksel aslinya dari daftar halaman PDF.
 */
export async function extractEmbeddedImagesFromPages(
  pages: VirtualPage[],
  baseDocName = 'Dokumen',
  onProgress?: (currentPage: number, totalPages: number) => void
): Promise<ExtractedPdfImageItem[]> {
  const results: ExtractedPdfImageItem[] = [];
  const cleanBase = baseDocName.replace(/\.pdf$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '-') || 'Dokumen';

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const vp = pages[pIdx];
    onProgress?.(pIdx + 1, pages.length);

    const pdfDoc = getCachedPdfProxy(vp.sourceDocId);
    if (!pdfDoc) continue;

    try {
      const pdfPage = await pdfDoc.getPage(vp.sourcePageIndex + 1);
      const opList = await pdfPage.getOperatorList();
      const seenObjIdsOnPage = new Set<string>();
      let imgSeqOnPage = 0;

      for (let i = 0; i < opList.fnArray.length; i++) {
        const fn = opList.fnArray[i];
        const args = opList.argsArray[i];
        let rawImg: RawPdfJsImageLike | null = null;

        if (fn === pdfjsLib.OPS.paintInlineImageXObject && args?.[0]) {
          rawImg = args[0] as RawPdfJsImageLike;
        } else if (fn === pdfjsLib.OPS.paintImageXObject && typeof args?.[0] === 'string') {
          const objId = args[0];
          if (seenObjIdsOnPage.has(objId)) continue;
          seenObjIdsOnPage.add(objId);

          const pool = objId.startsWith('g_')
            ? (pdfPage as unknown as { commonObjs: { get: (id: string, cb: (o: unknown) => void) => void } }).commonObjs
            : (pdfPage as unknown as { objs: { get: (id: string, cb: (o: unknown) => void) => void } }).objs;

          rawImg = (await getObjWithTimeout(pool, objId)) as RawPdfJsImageLike | null;
        }

        if (!rawImg) continue;
        const dataUrl = drawPdfJsImageToPngDataUrl(rawImg);
        if (!dataUrl) continue;

        imgSeqOnPage += 1;
        const pngBytes = dataUrlToUint8Array(dataUrl);
        results.push({
          id: `extimg_p${pIdx + 1}_${imgSeqOnPage}`,
          pageNumber: pIdx + 1,
          widthPx: Math.floor(Number(rawImg.width) || 0),
          heightPx: Math.floor(Number(rawImg.height) || 0),
          dataUrl,
          pngBytes,
          fileName: `${cleanBase}-Hal${pIdx + 1}-Gambar${imgSeqOnPage}.png`,
        });
      }
    } catch {
      // Lanjutkan ke halaman berikutnya
    }

    // Sertakan pula gambar/stempel/TTD yang disisipkan pengguna pada halaman tersebut
    vp.annotations.forEach((ann, aIdx) => {
      if (ann.type !== 'image' || !ann.dataUrl) return;
      const bytes = dataUrlToUint8Array(ann.dataUrl);
      const ext = ann.mimeType === 'image/jpeg' ? 'jpg' : 'png';
      results.push({
        id: `userimg_p${pIdx + 1}_${aIdx + 1}`,
        pageNumber: pIdx + 1,
        widthPx: 0,
        heightPx: 0,
        dataUrl: ann.dataUrl,
        pngBytes: bytes,
        fileName: `${cleanBase}-Hal${pIdx + 1}-Sisipan${aIdx + 1}.${ext}`,
      });
    });
  }

  return results;
}
