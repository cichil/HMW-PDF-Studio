import type { VirtualPage } from '@/types/pdf';
import { getEffectiveRotation } from '@/lib/coordinates';
import { getCachedPdfProxy } from '@/lib/pdfLoader';

export type OcrEnhancePreset = 'auto-enhance' | 'heavy-scan' | 'clean-300dpi';

export interface RenderedOcrPageImage {
  bytes: Uint8Array;
  dataUrl?: string;
  widthPx: number;
  heightPx: number;
  effectiveDpi: number;
  appliedSkewDeg: number;
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : v | 0;
}

/**
 * Menghitung skala render optimal menuju target DPI (default 300 DPI untuk Tesseract LSTM)
 * dengan batas dimensi aman agar halaman ukuran besar (A0/A1) tidak membebani RAM.
 */
export function computeOptimalOcrRenderScale(
  pageWidthPt: number,
  pageHeightPt: number,
  targetDpi = 300,
  maxDimensionPx = 3550
): { scale: number; effectiveDpi: number } {
  const safeW = Math.max(72, pageWidthPt);
  const safeH = Math.max(72, pageHeightPt);
  const idealScale = targetDpi / 72;
  const maxSidePt = Math.max(safeW, safeH);
  const capScale = maxDimensionPx / maxSidePt;
  const scale = Math.max(0.25, Math.min(idealScale, capScale));

  // Banyak aplikasi scanner menyimpan PDF dengan MediaBox = ukuran piksel mentah (mis. 2480x3508 pt);
  // estimasi DPI efektif berdasarkan ukuran kertas standar (~11.69 inci tinggi A4) bila MediaBox > 1100 pt.
  const renderedLongSidePx = maxSidePt * scale;
  const effectiveDpi =
    maxSidePt > 1100
      ? Math.max(150, Math.min(400, Math.round(renderedLongSidePx / 11.69)))
      : Math.max(110, Math.round(scale * 72));

  return {
    scale,
    effectiveDpi,
  };
}

/**
 * Konversi RGBA ke array luminance 8-bit.
 */
export function rgbaToGrayscale(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const total = width * height;
  const gray = new Uint8Array(total);
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    // Rec.601 integer approximation: 0.299 R + 0.587 G + 0.114 B
    gray[i] = (77 * rgba[p] + 150 * rgba[p + 1] + 29 * rgba[p + 2]) >> 8;
  }
  return gray;
}

/**
 * Menghapus garis/bingkai hitam di tepi luar hasil pemindaian scanner (outer ~0.9% margin)
 * agar tidak terbaca sebagai karakter sampah "|", "[", "_" oleh Tesseract.
 */
export function cleanScannerDarkMargins(
  gray: Uint8Array,
  width: number,
  height: number
): void {
  if (width < 40 || height < 40) return;
  const marginX = Math.max(2, Math.min(28, Math.round(width * 0.009)));
  const marginY = Math.max(2, Math.min(28, Math.round(height * 0.009)));
  const darkCutoff = 165;

  // Tepi atas & bawah
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < marginY; y++) {
      if (gray[y * width + x] < darkCutoff) {
        gray[y * width + x] = 255;
      } else {
        break;
      }
    }
    for (let y = height - 1; y >= height - marginY; y--) {
      if (gray[y * width + x] < darkCutoff) {
        gray[y * width + x] = 255;
      } else {
        break;
      }
    }
  }

  // Tepi kiri & kanan
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < marginX; x++) {
      if (gray[rowOff + x] < darkCutoff) {
        gray[rowOff + x] = 255;
      } else {
        break;
      }
    }
    for (let x = width - 1; x >= width - marginX; x--) {
      if (gray[rowOff + x] < darkCutoff) {
        gray[rowOff + x] = 255;
      } else {
        break;
      }
    }
  }
}

/**
 * Mendeteksi sudut kemiringan halaman scan (dalam derajat, rentang [-6, +6])
 * menggunakan maksimisasi varians profil proyeksi horizontal pada titik tepi teks.
 * Mengembalikan sudut kemiringan halaman (mis. +2.5 berarti miring searah jarum jam 2.5°
 * sehingga perlu diputar -2.5° untuk meluruskannya).
 */
export function estimateSkewAngleDeg(
  gray: Uint8Array,
  width: number,
  height: number
): number {
  if (width < 120 || height < 120) return 0;

  // Subsample area tengah halaman (80% x 84%) ke resolusi kerja ~520px agar <10ms
  const x0 = Math.floor(width * 0.1);
  const x1 = Math.floor(width * 0.9);
  const y0 = Math.floor(height * 0.08);
  const y1 = Math.floor(height * 0.92);
  const cropW = Math.max(1, x1 - x0);
  const cropH = Math.max(1, y1 - y0);
  const step = Math.max(1, Math.floor(Math.max(cropW, cropH) / 520));

  const edgeX: number[] = [];
  const edgeY: number[] = [];
  const cx = cropW * 0.5;
  const cy = cropH * 0.5;

  // Kumpulkan piksel transisi vertikal gelap (baseline & x-height baris teks)
  for (let y = y0 + step; y < y1 - step; y += step) {
    const rowCurr = y * width;
    const rowPrev = (y - step) * width;
    for (let x = x0; x < x1; x += step) {
      const curr = gray[rowCurr + x];
      const prev = gray[rowPrev + x];
      if (curr < 175 && prev - curr > 24) {
        edgeX.push(x - x0 - cx);
        edgeY.push(y - y0 - cy);
      }
    }
  }

  // Butuh cukup titik teks agar estimasi kemiringan stabil
  if (edgeX.length < 180) return 0;

  const numBins = Math.ceil((cropH + cropW * 0.25) / step) + 8;
  const halfBins = numBins >> 1;
  const hist = new Int32Array(numBins);
  const invStep = 1 / step;

  const scoreAngle = (deg: number): number => {
    hist.fill(0);
    const rad = (-deg * Math.PI) / 180;
    const sinA = Math.sin(rad);
    const cosA = Math.cos(rad);
    const n = edgeX.length;

    for (let i = 0; i < n; i++) {
      const yr = edgeX[i] * sinA + edgeY[i] * cosA;
      const bin = ((yr * invStep) | 0) + halfBins;
      if (bin >= 0 && bin < numBins) {
        hist[bin]++;
      }
    }

    // Varians tajam antar baris: sum(h[b]^2)
    let energy = 0;
    for (let b = 1; b < numBins; b++) {
      const v = hist[b];
      if (v > 0) {
        const diff = v - hist[b - 1];
        energy += v * v + ((diff * diff) >> 1);
      }
    }
    return energy;
  };

  const zeroScore = scoreAngle(0);
  let bestDeg = 0;
  let bestScore = zeroScore;

  // Pencarian kasar setiap 0.5 derajat
  for (let deg = -6.0; deg <= 6.0; deg += 0.5) {
    if (deg === 0) continue;
    const s = scoreAngle(deg);
    if (s > bestScore) {
      bestScore = s;
      bestDeg = deg;
    }
  }

  // Pencarian halus setiap 0.1 derajat di sekitar kandidat terbaik
  const fineStart = Math.max(-6.0, bestDeg - 0.5);
  const fineEnd = Math.min(6.0, bestDeg + 0.5);
  for (let deg = fineStart; deg <= fineEnd + 0.001; deg += 0.1) {
    const rounded = Math.round(deg * 10) / 10;
    const s = scoreAngle(rounded);
    if (s > bestScore) {
      bestScore = s;
      bestDeg = rounded;
    }
  }

  // Hanya terapkan deskew jika sudut cukup signifikan & peningkatan ketajaman baris nyata (>7%)
  if (Math.abs(bestDeg) < 0.35 || bestScore < zeroScore * 1.07) {
    return 0;
  }

  return bestDeg;
}

/**
 * Memetakan kotak koordinat ternormalisasi [0..1] dari gambar yang sudah diluruskan (deskewed)
 * kembali ke koordinat halaman asli sebelum deskew (digunakan untuk highlight pencarian visual).
 */
export function mapBoxFromDeskewedToOriginal(
  box: { x: number; y: number; width: number; height: number },
  imgWidth: number,
  imgHeight: number,
  appliedSkewDeg: number
): { x: number; y: number; width: number; height: number } {
  if (Math.abs(appliedSkewDeg) < 0.01) return box;

  // Gambar telah diputar sebesar -appliedSkewDeg; putar balik sebesar +appliedSkewDeg
  const rad = (appliedSkewDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const hw = imgWidth * 0.5;
  const hh = imgHeight * 0.5;

  const px = (box.x + box.width * 0.5) * imgWidth - hw;
  const py = (box.y + box.height * 0.5) * imgHeight - hh;

  const origCx = (px * cosA - py * sinA + hw) / Math.max(1, imgWidth);
  const origCy = (px * sinA + py * cosA + hh) / Math.max(1, imgHeight);

  return {
    x: Math.min(1, Math.max(0, origCx - box.width * 0.5)),
    y: Math.min(1, Math.max(0, origCy - box.height * 0.5)),
    width: box.width,
    height: box.height,
  };
}

/**
 * Filter median ringan 3x3 khusus penghilang bintik toner (salt-and-pepper) berukuran 1 piksel
 * tanpa merusak sudut huruf.
 */
function despeckleIsolatedDots(
  src: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const out = new Uint8Array(src);
  for (let y = 1; y < height - 1; y++) {
    const r0 = (y - 1) * width;
    const r1 = y * width;
    const r2 = (y + 1) * width;
    for (let x = 1; x < width - 1; x++) {
      const c = src[r1 + x];
      if (c > 210) continue;
      // Hitung tetangga 8-arah yang juga gelap (< 205)
      let darkNeighbors = 0;
      if (src[r0 + x - 1] < 205) darkNeighbors++;
      if (src[r0 + x] < 205) darkNeighbors++;
      if (src[r0 + x + 1] < 205) darkNeighbors++;
      if (src[r1 + x - 1] < 205) darkNeighbors++;
      if (src[r1 + x + 1] < 205) darkNeighbors++;
      if (src[r2 + x - 1] < 205) darkNeighbors++;
      if (src[r2 + x] < 205) darkNeighbors++;
      if (src[r2 + x + 1] < 205) darkNeighbors++;

      // Bintik toner terisolasi tunggal -> putihkan
      if (darkNeighbors === 0) {
        out[r1 + x] = 255;
      }
    }
  }
  return out;
}

/**
 * Unsharp mask 3x3 cepat untuk mempertegas tepi huruf anti-aliased / scan agak kabur.
 */
function applyUnsharpMask(
  src: Uint8Array,
  width: number,
  height: number,
  amount: number
): Uint8Array {
  if (amount <= 0 || width < 4 || height < 4) return src;
  const out = new Uint8Array(src);
  const scaleFixed = Math.round(amount * 256);

  for (let y = 1; y < height - 1; y++) {
    const r0 = (y - 1) * width;
    const r1 = y * width;
    const r2 = (y + 1) * width;
    for (let x = 1; x < width - 1; x++) {
      const center = src[r1 + x];
      // Abaikan area kertas putih murni agar tidak memunculkan noise tepi
      if (center >= 250) {
        out[r1 + x] = 255;
        continue;
      }
      const blur =
        (src[r0 + x - 1] +
          (src[r0 + x] << 1) +
          src[r0 + x + 1] +
          (src[r1 + x - 1] << 1) +
          (center << 2) +
          (src[r1 + x + 1] << 1) +
          src[r2 + x - 1] +
          (src[r2 + x] << 1) +
          src[r2 + x + 1]) >>
        4;
      const diff = center - blur;
      out[r1 + x] = clampByte(center + ((diff * scaleFixed) >> 8));
    }
  }
  return out;
}

/**
 * Pra-pemrosesan citra dokumen berkecepatan tinggi menggunakan Integral Image O(N):
 * - Meratakan bayangan kamera, lipatan kertas, dan warna kertas kuning/abu-abu menjadi putih bersih
 * - Menjaga kehalusan tepi karakter 8-bit grayscale (optimal untuk jaringan LSTM Tesseract)
 * - Menajamkan huruf buram dengan Unsharp Mask & peregangan kontras tinta.
 */
export function preprocessRgbaBufferForOcr(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  preset: OcrEnhancePreset = 'auto-enhance'
): void {
  const total = width * height;
  if (total === 0) return;

  let gray = rgbaToGrayscale(rgba, width, height);
  cleanScannerDarkMargins(gray, width, height);

  if (preset === 'clean-300dpi') {
    gray = applyUnsharpMask(gray, width, height, 0.3);
    for (let i = 0, p = 0; i < total; i++, p += 4) {
      const v = gray[i];
      rgba[p] = v;
      rgba[p + 1] = v;
      rgba[p + 2] = v;
      rgba[p + 3] = 255;
    }
    return;
  }

  // Hitung persentil global untuk mendeteksi gelap/terangnya tinta & kertas
  const hist = new Uint32Array(256);
  const sampleStep = Math.max(1, (total / 120000) | 0);
  let sampleCount = 0;
  for (let i = 0; i < total; i += sampleStep) {
    hist[gray[i]]++;
    sampleCount++;
  }

  let acc = 0;
  let inkP02 = 30;
  let bgP75 = 215;
  const targetP02 = Math.max(1, Math.floor(sampleCount * 0.015));
  const targetP75 = Math.floor(sampleCount * 0.75);
  let foundP02 = false;
  let foundP75 = false;

  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (!foundP02 && acc >= targetP02) {
      inkP02 = b;
      foundP02 = true;
    }
    if (!foundP75 && acc >= targetP75) {
      bgP75 = b;
      foundP75 = true;
      break;
    }
  }

  // Bangun Integral Image (Summed-Area Table) ukuran (width + 1) x (height + 1)
  const stride = width + 1;
  const sat = new Float64Array(stride * (height + 1));

  for (let y = 1; y <= height; y++) {
    let rowSum = 0;
    const srcOff = (y - 1) * width;
    const currSatOff = y * stride;
    const prevSatOff = (y - 1) * stride;
    for (let x = 1; x <= width; x++) {
      rowSum += gray[srcOff + x - 1];
      sat[currSatOff + x] = sat[prevSatOff + x] + rowSum;
    }
  }

  // Radius jendela lokal sekitar ~1/32 dimensi pendek (~75px pada 300 DPI A4)
  const radius = Math.max(18, Math.round(Math.min(width, height) / 32));
  const minBgFloor = Math.max(60, Math.round(bgP75 * 0.52));
  const isHeavy = preset === 'heavy-scan';

  // Titik hitam adaptif agar teks fotokopi pudar tetap menjadi hitam tajam
  const blackFloor = isHeavy ? Math.min(125, Math.max(35, inkP02 + 28)) : Math.min(85, Math.max(18, inkP02 + 8));
  const whiteCeil = isHeavy ? 224 : 236;
  const span = Math.max(30, whiteCeil - blackFloor);

  const normalized = new Uint8Array(total);

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height, y + radius + 1);
    const satY0 = y0 * stride;
    const satY1 = y1 * stride;
    const boxH = y1 - y0;
    const rowOff = y * width;

    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width, x + radius + 1);
      const area = (x1 - x0) * boxH;
      const sum =
        sat[satY1 + x1] - sat[satY0 + x1] - sat[satY1 + x0] + sat[satY0 + x0];
      const localMean = sum / area;
      const localBg = Math.max(minBgFloor, localMean);

      // Division normalization meratakan bayangan ke skala kertas putih ~250
      const divVal = (gray[rowOff + x] * 250) / localBg;

      // Peregangan kontras halus (mempertahankan anti-aliasing 8-bit)
      let stretched: number;
      if (divVal >= whiteCeil) {
        stretched = 255;
      } else if (divVal <= blackFloor) {
        stretched = 0;
      } else {
        const norm01 = (divVal - blackFloor) / span;
        // Kurva gamma lembut (1.15 pada auto, 1.35 pada heavy-scan) untuk mempertegas tinta pudar
        const curved = isHeavy ? Math.pow(norm01, 1.32) : Math.pow(norm01, 1.12);
        stretched = clampByte(Math.round(curved * 255));
      }

      normalized[rowOff + x] = stretched;
    }
  }

  let refined = isHeavy
    ? despeckleIsolatedDots(normalized, width, height)
    : normalized;
  refined = applyUnsharpMask(refined, width, height, isHeavy ? 0.75 : 0.48);

  for (let i = 0, p = 0; i < total; i++, p += 4) {
    const v = refined[i];
    rgba[p] = v;
    rgba[p + 1] = v;
    rgba[p + 2] = v;
    rgba[p + 3] = 255;
  }
}

/**
 * Merender VirtualPage ke PNG 300 DPI teroptimasi OCR (mendukung Whiteout, anotasi teks,
 * Auto-Deskew kemiringan scan, serta pembersihan bayangan & penajaman huruf).
 */
export async function renderPageForOcr(params: {
  page: VirtualPage;
  includeUserEdits: boolean;
  targetDpi?: number;
  preset?: OcrEnhancePreset;
  enableDeskew?: boolean;
  includeDataUrl?: boolean;
}): Promise<RenderedOcrPageImage> {
  const {
    page,
    includeUserEdits,
    targetDpi = 300,
    preset = 'auto-enhance',
    enableDeskew = true,
    includeDataUrl = false,
  } = params;

  const pdfDoc = getCachedPdfProxy(page.sourceDocId);
  if (!pdfDoc) {
    throw new Error('Dokumen sumber PDF tidak tersedia di memori.');
  }

  const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
  const effRot = getEffectiveRotation(page.baseRotation, page.addedRotation);
  const baseVp = pdfPage.getViewport({ scale: 1, rotation: effRot });
  const { scale, effectiveDpi } = computeOptimalOcrRenderScale(
    baseVp.width,
    baseVp.height,
    targetDpi
  );

  const viewport = pdfPage.getViewport({ scale, rotation: effRot });
  let canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  let ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) {
    throw new Error('Gagal membuat canvas offscreen untuk OCR.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await pdfPage.render({
    canvas,
    canvasContext: ctx,
    viewport,
  }).promise;

  // Selalu tutup area Whiteout agar teks yang dihapus tidak bocor ke OCR;
  // hanya render teks tambahan pengguna jika includeUserEdits = true
  for (const ann of page.annotations) {
    if (ann.type === 'whiteout') {
      ctx.fillStyle = ann.color || '#ffffff';
      ctx.fillRect(
        ann.x * canvas.width,
        ann.y * canvas.height,
        ann.width * canvas.width,
        ann.height * canvas.height
      );
    } else if (includeUserEdits && ann.type === 'text' && ann.text.trim()) {
      if (ann.backgroundColor && ann.backgroundColor !== 'transparent') {
        ctx.fillStyle = ann.backgroundColor;
        ctx.fillRect(
          ann.x * canvas.width,
          ann.y * canvas.height,
          ann.width * canvas.width,
          ann.height * canvas.height
        );
      }
      ctx.fillStyle = ann.color || '#111827';
      const pxSize = Math.round(ann.fontSizePt * scale);
      ctx.font = `${ann.italic ? 'italic ' : ''}${ann.bold ? 'bold ' : ''}${pxSize}px Arial, sans-serif`;
      const lines = ann.text.split(/\r?\n/);
      for (let idx = 0; idx < lines.length; idx++) {
        ctx.fillText(
          lines[idx],
          ann.x * canvas.width + 4,
          ann.y * canvas.height + pxSize + idx * pxSize * 1.25
        );
      }
    }
  }

  let appliedSkewDeg = 0;

  if (enableDeskew && preset !== 'clean-300dpi') {
    const rawImg = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const rawGray = rgbaToGrayscale(rawImg.data, canvas.width, canvas.height);
    cleanScannerDarkMargins(rawGray, canvas.width, canvas.height);
    const detectedSkew = estimateSkewAngleDeg(rawGray, canvas.width, canvas.height);

    if (Math.abs(detectedSkew) >= 0.35) {
      appliedSkewDeg = detectedSkew;
      const rotatedCanvas = document.createElement('canvas');
      rotatedCanvas.width = canvas.width;
      rotatedCanvas.height = canvas.height;
      const rCtx = rotatedCanvas.getContext('2d', {
        alpha: false,
        willReadFrequently: true,
      });
      if (rCtx) {
        rCtx.fillStyle = '#ffffff';
        rCtx.fillRect(0, 0, rotatedCanvas.width, rotatedCanvas.height);
        rCtx.imageSmoothingEnabled = true;
        rCtx.imageSmoothingQuality = 'high';
        rCtx.save();
        rCtx.translate(rotatedCanvas.width * 0.5, rotatedCanvas.height * 0.5);
        rCtx.rotate((-detectedSkew * Math.PI) / 180);
        rCtx.drawImage(canvas, -canvas.width * 0.5, -canvas.height * 0.5);
        rCtx.restore();
        canvas = rotatedCanvas;
        ctx = rCtx;
      }
    }
  }

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  preprocessRgbaBufferForOcr(imgData.data, canvas.width, canvas.height, preset);
  ctx.putImageData(imgData, 0, 0);

  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Gagal membuat PNG OCR 300 DPI.'))),
      'image/png'
    );
  });

  const dataUrl = includeDataUrl ? canvas.toDataURL('image/png') : undefined;

  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    dataUrl,
    widthPx: canvas.width,
    heightPx: canvas.height,
    effectiveDpi,
    appliedSkewDeg,
  };
}
