import type { NormalizedHighlightRect } from '@/types/pdf';

export interface SelectableOcrWord {
  text: string;
  box: NormalizedHighlightRect;
}

export interface SelectableOcrLine {
  words: SelectableOcrWord[];
  minY: number;
  maxY: number;
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

/**
 * Mengelompokkan token kata hasil OCR ke dalam baris baca berurutan (atas-ke-bawah, kiri-ke-kanan)
 * agar ketika pengguna mem-blok teks pada PDF gambar/scan dan menekan Salin (Ctrl+C),
 * urutan spasi antar-kata dan baris baru (\n) tersalin rapi.
 */
export function groupOcrTokensIntoSelectableLines(
  tokens: Array<{ text: string; box: NormalizedHighlightRect }>
): SelectableOcrLine[] {
  const clean = tokens
    .map((t) => ({
      text: t.text.replace(/\s+/g, ' ').trim(),
      box: {
        x: clamp01(t.box.x),
        y: clamp01(t.box.y),
        width: clamp01(Math.max(0.004, t.box.width)),
        height: clamp01(Math.max(0.008, t.box.height)),
      },
    }))
    .filter((t) => t.text.length > 0);

  if (clean.length === 0) return [];

  // Urutkan berdasarkan titik tengah vertikal terlebih dahulu
  const byVertical = [...clean].sort((a, b) => {
    const ay = a.box.y + a.box.height * 0.5;
    const by = b.box.y + b.box.height * 0.5;
    return ay - by;
  });

  const lines: Array<{
    words: SelectableOcrWord[];
    centerYSum: number;
    avgHeight: number;
    minY: number;
    maxY: number;
  }> = [];

  for (const word of byVertical) {
    const cy = word.box.y + word.box.height * 0.5;
    let bestLineIdx = -1;
    let bestDelta = Infinity;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineCy = line.centerYSum / line.words.length;
      const tol = Math.max(0.007, Math.min(line.avgHeight, word.box.height) * 0.62);
      const delta = Math.abs(cy - lineCy);
      if (delta <= tol && delta < bestDelta) {
        bestDelta = delta;
        bestLineIdx = i;
      }
    }

    if (bestLineIdx >= 0) {
      const target = lines[bestLineIdx];
      const n = target.words.length;
      target.words.push(word);
      target.centerYSum += cy;
      target.avgHeight = (target.avgHeight * n + word.box.height) / (n + 1);
      target.minY = Math.min(target.minY, word.box.y);
      target.maxY = Math.max(target.maxY, word.box.y + word.box.height);
    } else {
      lines.push({
        words: [word],
        centerYSum: cy,
        avgHeight: word.box.height,
        minY: word.box.y,
        maxY: word.box.y + word.box.height,
      });
    }
  }

  return lines
    .sort((a, b) => a.centerYSum / a.words.length - b.centerYSum / b.words.length)
    .map((line) => ({
      words: line.words.sort((a, b) => a.box.x - b.box.x),
      minY: line.minY,
      maxY: line.maxY,
    }));
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Mengonversi kumpulan DOM ClientRect dari Range teks yang diblok pengguna
 * menjadi kotak koordinat halaman ternormalisasi [0..1] yang digabung rapi per baris.
 * Dipakai untuk fitur 1-klik "Stabilo Teks Terpilih" & "Sensor Teks Terpilih".
 */
export function mergeSelectionClientRectsToNormalizedBoxes(
  clientRects: ReadonlyArray<RectLike>,
  pageRect: RectLike
): NormalizedHighlightRect[] {
  if (pageRect.width <= 0 || pageRect.height <= 0 || clientRects.length === 0) {
    return [];
  }

  const rawBoxes: NormalizedHighlightRect[] = [];

  for (const r of clientRects) {
    if (r.width < 1.5 || r.height < 1.5) continue;

    const x1 = clamp01((r.left - pageRect.left) / pageRect.width);
    const y1 = clamp01((r.top - pageRect.top) / pageRect.height);
    const x2 = clamp01((r.left + r.width - pageRect.left) / pageRect.width);
    const y2 = clamp01((r.top + r.height - pageRect.top) / pageRect.height);

    const w = x2 - x1;
    const h = y2 - y1;
    if (w < 0.003 || h < 0.004) continue;

    rawBoxes.push({ x: x1, y: y1, width: w, height: h });
  }

  if (rawBoxes.length === 0) return [];

  // Urutkan per baris (atas ke bawah, kiri ke kanan) lalu gabungkan rect yang berada di baris yang sama
  rawBoxes.sort((a, b) => {
    const tolY = Math.max(0.006, Math.min(a.height, b.height) * 0.55);
    if (Math.abs(a.y - b.y) > tolY) return a.y - b.y;
    return a.x - b.x;
  });

  const merged: NormalizedHighlightRect[] = [{ ...rawBoxes[0] }];

  for (let i = 1; i < rawBoxes.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = rawBoxes[i];
    const sameLine =
      Math.abs(curr.y + curr.height * 0.5 - (prev.y + prev.height * 0.5)) <=
      Math.max(prev.height, curr.height) * 0.6;
    const overlapsOrAdjacent = curr.x <= prev.x + prev.width + 0.025;

    if (sameLine && overlapsOrAdjacent) {
      const minX = Math.min(prev.x, curr.x);
      const minY = Math.min(prev.y, curr.y);
      const maxX = Math.max(prev.x + prev.width, curr.x + curr.width);
      const maxY = Math.max(prev.y + prev.height, curr.y + curr.height);
      merged[merged.length - 1] = {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
      };
    } else {
      merged.push({ ...curr });
    }
  }

  return merged;
}

/**
 * Menyalin string teks ke clipboard sistem dengan fallback aman untuk semua lingkungan.
 */
export async function copyPlainTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Lanjut ke fallback execCommand
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
