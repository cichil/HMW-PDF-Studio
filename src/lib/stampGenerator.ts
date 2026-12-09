export interface BusinessStampPreset {
  id: string;
  label: string;
  subLabel: string;
  color: string;
  badgeStyle: 'double-border' | 'pill-badge';
}

export const BUSINESS_STAMP_PRESETS: BusinessStampPreset[] = [
  {
    id: 'lunas',
    label: 'LUNAS',
    subLabel: 'PEMBAYARAN DITERIMA',
    color: '#15803d',
    badgeStyle: 'double-border',
  },
  {
    id: 'disetujui',
    label: 'DISETUJUI',
    subLabel: 'APPROVED • RESMI',
    color: '#059669',
    badgeStyle: 'double-border',
  },
  {
    id: 'diterima',
    label: 'DITERIMA',
    subLabel: 'DOKUMEN MASUK',
    color: '#1d4ed8',
    badgeStyle: 'double-border',
  },
  {
    id: 'rahasia',
    label: 'RAHASIA',
    subLabel: 'CONFIDENTIAL',
    color: '#dc2626',
    badgeStyle: 'double-border',
  },
  {
    id: 'draft',
    label: 'DRAFT',
    subLabel: 'BELUM FINAL',
    color: '#d97706',
    badgeStyle: 'pill-badge',
  },
  {
    id: 'revisi',
    label: 'REVISI',
    subLabel: 'PERLU PERBAIKAN',
    color: '#ea580c',
    badgeStyle: 'pill-badge',
  },
  {
    id: 'urgent',
    label: 'SEGERA / URGENT',
    subLabel: 'PRIORITAS TINGGI',
    color: '#b91c1c',
    badgeStyle: 'double-border',
  },
  {
    id: 'salinan',
    label: 'SALINAN RESMI',
    subLabel: 'HMW STUDIOS',
    color: '#15161b',
    badgeStyle: 'double-border',
  },
];

/**
 * Merender gambar PNG transparan beresolusi tinggi untuk Stempel Bisnis resmi
 * lengkap dengan opsi tanggal otomatis Bahasa Indonesia.
 */
export function renderBusinessStampPngDataUrl(params: {
  title: string;
  subtitle?: string;
  color: string;
  includeDate: boolean;
  borderStyle?: 'double-border' | 'pill-badge';
}): { dataUrl: string; aspectRatio: number } {
  const cleanTitle = (params.title.trim() || 'STEMPEL').toUpperCase();
  const dateStr = params.includeDate
    ? new Date().toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '';
  const subParts = [params.subtitle?.trim(), dateStr].filter(Boolean);
  const fullSub = subParts.join(' • ').toUpperCase();

  const width = Math.max(460, Math.min(820, cleanTitle.length * 42 + 120));
  const height = fullSub ? 176 : 138;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Gagal merender canvas stempel.');
  }

  ctx.clearRect(0, 0, width, height);
  const strokeColor = params.color || '#dc2626';
  const radius = params.borderStyle === 'pill-badge' ? height * 0.42 : 20;

  const drawRoundedRect = (x: number, y: number, w: number, h: number, r: number) => {
    const rr = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  };

  // Latar tint sangat tipis agar tetap transparan seperti tinta stempel basah
  ctx.save();
  drawRoundedRect(8, 8, width - 16, height - 16, radius);
  ctx.fillStyle = `${strokeColor}12`;
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = strokeColor;
  ctx.stroke();

  if (params.borderStyle !== 'pill-badge') {
    drawRoundedRect(19, 19, width - 38, height - 38, Math.max(10, radius - 8));
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = strokeColor;
    ctx.stroke();
  }

  ctx.fillStyle = strokeColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${fullSub ? 52 : 58}px "Inter", "Arial Black", "Segoe UI", sans-serif`;
  ctx.fillText(cleanTitle, width * 0.5, fullSub ? height * 0.42 : height * 0.52, width - 64);

  if (fullSub) {
    ctx.font = '800 21px "Inter", "Segoe UI", Arial, sans-serif';
    ctx.fillText(fullSub, width * 0.5, height * 0.74, width - 68);
  }
  ctx.restore();

  return {
    dataUrl: canvas.toDataURL('image/png'),
    aspectRatio: width / height,
  };
}
