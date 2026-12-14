export type QuickFillSymbolKind = 'check' | 'cross' | 'dot';

/**
 * Merender simbol formulir cepat (Centang ✓, Silang ✗, Bulatan ●) menjadi gambar PNG vektor transparan 256x256
 * sehingga bebas dari masalah encoding font WinAnsi saat disimpan ke PDF.
 */
export function buildQuickFillSymbolDataUrl(
  kind: QuickFillSymbolKind,
  color = '#15161b'
): { dataUrl: string; aspectRatio: number } {
  if (typeof document === 'undefined') {
    return { dataUrl: '', aspectRatio: 1 };
  }

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: '', aspectRatio: 1 };
  }

  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (kind === 'check') {
    ctx.lineWidth = 30;
    ctx.beginPath();
    ctx.moveTo(46, 136);
    ctx.lineTo(104, 196);
    ctx.lineTo(214, 62);
    ctx.stroke();
  } else if (kind === 'cross') {
    ctx.lineWidth = 28;
    ctx.beginPath();
    ctx.moveTo(56, 56);
    ctx.lineTo(200, 200);
    ctx.moveTo(200, 56);
    ctx.lineTo(56, 200);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(128, 128, 68, 0, Math.PI * 2);
    ctx.fill();
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    aspectRatio: 1,
  };
}

let pendingQuickFillTextValue: string | null = null;

export function setPendingQuickFillText(text: string | null): void {
  pendingQuickFillTextValue = text;
}

export function consumePendingQuickFillText(): string | null {
  const val = pendingQuickFillTextValue;
  pendingQuickFillTextValue = null;
  return val;
}

export function formatIndonesianTodayDate(style: 'long' | 'short' = 'long', now = new Date()): string {
  if (style === 'short') {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;
  }
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);
}
