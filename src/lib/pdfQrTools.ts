import type { NormalizedHighlightRect } from '@/types/pdf';
import { sanitizePdfHyperlinkUrl } from '@/lib/pdfDirectEditAndLinks';

export interface DetectedPdfQrCode {
  id: string;
  rawText: string;
  safeUrl?: string;
  box: NormalizedHighlightRect;
}

export interface QrStampBuildOptions {
  content: string;
  darkColor?: string;
  lightColor?: string;
  caption?: string;
  showFrame?: boolean;
  errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function boxesOverlapQr(a: NormalizedHighlightRect, b: NormalizedHighlightRect): boolean {
  const xOverlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const yOverlap = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  if (xOverlap <= 0 || yOverlap <= 0) return false;
  const inter = xOverlap * yOverlap;
  const minArea = Math.max(1e-6, Math.min(a.width * a.height, b.width * b.height));
  return inter / minArea >= 0.3;
}

/**
 * Memindai gambar QR Code langsung dari <canvas> halaman PDF secara 100% offline (tanpa kamera/HP).
 * Menggunakan pemindaian halaman penuh + 4 kuadran HiDPI agar QR kecil TTE BSrE / e-Meterai di sudut halaman ikut terbaca.
 */
export async function scanQrCodesFromCanvas(
  sourceCanvas: HTMLCanvasElement | null
): Promise<DetectedPdfQrCode[]> {
  if (
    !sourceCanvas ||
    typeof document === 'undefined' ||
    sourceCanvas.width < 32 ||
    sourceCanvas.height < 32
  ) {
    return [];
  }

  const jsqrMod = await import('jsqr');
  const jsQR = jsqrMod.default ?? jsqrMod;

  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;
  const found: DetectedPdfQrCode[] = [];

  const scanRegion = (
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    maxTargetSide: number
  ) => {
    if (sw < 24 || sh < 24) return;
    const scale = Math.min(1, maxTargetSide / Math.max(sw, sh));
    const dw = Math.max(24, Math.round(sw * scale));
    const dh = Math.max(24, Math.round(sh * scale));

    const scratch = document.createElement('canvas');
    scratch.width = dw;
    scratch.height = dh;
    const ctx = scratch.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, dw, dh);
    ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, dw, dh);

    const imgData = ctx.getImageData(0, 0, dw, dh);
    const code = jsQR(imgData.data, dw, dh, { inversionAttempts: 'dontInvert' });
    if (!code || !code.data || !code.data.trim()) return;

    const pts = [
      code.location.topLeftCorner,
      code.location.topRightCorner,
      code.location.bottomRightCorner,
      code.location.bottomLeftCorner,
    ];
    const minPxX = Math.min(...pts.map((p) => p.x)) / scale + sx;
    const maxPxX = Math.max(...pts.map((p) => p.x)) / scale + sx;
    const minPxY = Math.min(...pts.map((p) => p.y)) / scale + sy;
    const maxPxY = Math.max(...pts.map((p) => p.y)) / scale + sy;

    const box: NormalizedHighlightRect = {
      x: clamp01(minPxX / srcW),
      y: clamp01(minPxY / srcH),
      width: clamp01(Math.max(0.025, (maxPxX - minPxX) / srcW)),
      height: clamp01(Math.max(0.025, (maxPxY - minPxY) / srcH)),
    };

    const rawText = code.data.trim();
    const isDup = found.some(
      (existing) => existing.rawText === rawText && boxesOverlapQr(existing.box, box)
    );
    if (isDup) return;

    const sanitized = sanitizePdfHyperlinkUrl(rawText);
    found.push({
      id: `qr_${found.length}_${box.x.toFixed(3)}_${box.y.toFixed(3)}`,
      rawText,
      safeUrl: sanitized?.url,
      box,
    });
  };

  // 1) Pindai halaman utuh (untuk QR ukuran sedang/besar seperti poster / QRIS)
  scanRegion(0, 0, srcW, srcH, 920);

  // 2) Pindai 4 kuadran ber-overlap 16% pada resolusi tinggi (untuk QR TTE BSrE kecil di sudut tanda tangan)
  const qw = Math.round(srcW * 0.58);
  const qh = Math.round(srcH * 0.58);
  const regions: Array<[number, number]> = [
    [0, 0],
    [srcW - qw, 0],
    [0, srcH - qh],
    [srcW - qw, srcH - qh],
  ];
  for (const [rx, ry] of regions) {
    scanRegion(rx, ry, qw, qh, 820);
  }

  return found;
}

/**
 * Menghasilkan gambar PNG QR Code resolusi tinggi (600px+) siap ditempel ke halaman PDF.
 */
export async function generateQrCodeStampDataUrl(
  options: QrStampBuildOptions
): Promise<{ dataUrl: string; aspectRatio: number }> {
  const QRCode = await import('qrcode');
  const text = options.content.trim() || 'https://github.com/cichil/HMW-PDF-Studio';
  const dark = options.darkColor || '#15161b';
  const light = options.lightColor || '#ffffff';
  const caption = (options.caption || '').trim();

  const rawQrDataUrl = await QRCode.toDataURL(text, {
    errorCorrectionLevel: options.errorCorrectionLevel || 'M',
    margin: 2,
    width: 560,
    color: {
      dark,
      light,
    },
  });

  if (typeof document === 'undefined' || (!caption && !options.showFrame)) {
    return { dataUrl: rawQrDataUrl, aspectRatio: 1 };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const pad = options.showFrame ? 24 : 8;
      const captionH = caption ? 58 : 0;
      const outW = 560 + pad * 2;
      const outH = 560 + pad * 2 + captionH;
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl: rawQrDataUrl, aspectRatio: 1 });
        return;
      }

      ctx.fillStyle = light;
      if (options.showFrame) {
        const r = 32;
        ctx.beginPath();
        ctx.roundRect(4, 4, outW - 8, outH - 8, r);
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = dark;
        ctx.stroke();
      } else {
        ctx.fillRect(0, 0, outW, outH);
      }

      ctx.drawImage(img, pad, pad, 560, 560);

      if (caption) {
        ctx.fillStyle = dark;
        ctx.font = 'bold 24px Helvetica, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(caption.slice(0, 36), outW / 2, 560 + pad + captionH * 0.48);
      }

      resolve({
        dataUrl: canvas.toDataURL('image/png'),
        aspectRatio: outW / outH,
      });
    };
    img.onerror = () => resolve({ dataUrl: rawQrDataUrl, aspectRatio: 1 });
    img.src = rawQrDataUrl;
  });
}
