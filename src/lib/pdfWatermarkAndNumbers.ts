import type {
  DocumentPageNumberConfig,
  DocumentWatermarkConfig,
  PageCropInsets,
} from '@/types/pdf';

export function createDefaultWatermarkConfig(): DocumentWatermarkConfig {
  return {
    enabled: false,
    kind: 'text',
    text: 'RAHASIA',
    color: '#dc2626',
    fontSizePt: 52,
    opacity: 0.22,
    rotationDeg: -38,
    layout: 'center',
    pageScope: 'all',
    customRange: '',
  };
}

export function createDefaultPageNumberConfig(): DocumentPageNumberConfig {
  return {
    enabled: false,
    position: 'bottom-center',
    format: 'halaman-n-dari-total',
    startNumber: 1,
    skipFirstPage: false,
    headerText: '',
    includeDate: false,
    fontSizePt: 10,
    color: '#475569',
    marginPt: 22,
  };
}

export function hasActiveCropInsets(insets?: PageCropInsets): boolean {
  if (!insets) return false;
  return (
    insets.top > 0.002 ||
    insets.right > 0.002 ||
    insets.bottom > 0.002 ||
    insets.left > 0.002
  );
}

/**
 * Mengecek apakah halaman ke-(zeroBasedIdx) masuk dalam cakupan Watermark.
 */
export function isPageInWatermarkScope(
  zeroBasedIdx: number,
  totalPages: number,
  config: DocumentWatermarkConfig
): boolean {
  if (!config.enabled) return false;
  if (config.pageScope === 'all' || !config.customRange.trim()) return true;

  const pageNum = zeroBasedIdx + 1;
  const parts = config.customRange.split(',').map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    const dash = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    const single = /^(\d+)$/.exec(part);
    if (dash) {
      const a = Math.min(totalPages, Math.max(1, parseInt(dash[1], 10)));
      const b = Math.min(totalPages, Math.max(1, parseInt(dash[2], 10)));
      if (pageNum >= Math.min(a, b) && pageNum <= Math.max(a, b)) return true;
    } else if (single) {
      if (parseInt(single[1], 10) === pageNum) return true;
    }
  }
  return false;
}

/**
 * Menghasilkan teks nomor halaman terformat untuk halaman ke-(zeroBasedIdx).
 * Mengembalikan null jika penomoran tidak aktif atau halaman pertama dilewati (skipFirstPage).
 */
export function formatPageNumberLabelForIndex(
  zeroBasedIdx: number,
  totalPages: number,
  config: DocumentPageNumberConfig
): string | null {
  if (!config.enabled || totalPages <= 0) return null;
  if (config.skipFirstPage && zeroBasedIdx === 0) return null;

  const offset = config.skipFirstPage ? zeroBasedIdx - 1 : zeroBasedIdx;
  const displayNum = Math.max(1, config.startNumber + offset);
  const displayTotal = Math.max(
    displayNum,
    config.startNumber + (config.skipFirstPage ? Math.max(0, totalPages - 1) : totalPages) - 1
  );

  let core: string;
  switch (config.format) {
    case 'halaman-n-dari-total':
      core = `Halaman ${displayNum} dari ${displayTotal}`;
      break;
    case 'n-slash-total':
      core = `${displayNum} / ${displayTotal}`;
      break;
    case 'dash-n-dash':
      core = `- ${displayNum} -`;
      break;
    default:
      core = `${displayNum}`;
      break;
  }

  const pieces: string[] = [];
  if (config.headerText.trim()) {
    pieces.push(config.headerText.trim());
  }
  pieces.push(core);
  if (config.includeDate) {
    pieces.push(new Date().toLocaleDateString('id-ID'));
  }

  return pieces.join('  •  ');
}
