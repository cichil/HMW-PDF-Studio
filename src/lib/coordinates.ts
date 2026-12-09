import type { PageAnnotation, PageCropInsets, RotationAngle } from '@/types/pdf';

export interface UnrotatedPageGeometry {
  widthPt: number;
  heightPt: number;
  cropXPt?: number;
  cropYPt?: number;
}

export function normalizeRotation(deg: number): RotationAngle {
  const mod = ((Math.round(deg) % 360) + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) return mod;
  return 0;
}

export function getEffectiveRotation(
  baseRotation: RotationAngle,
  addedRotation: RotationAngle
): RotationAngle {
  return normalizeRotation(baseRotation + addedRotation);
}

export function getVisualPageDimensions(
  widthPt: number,
  heightPt: number,
  effectiveRotation: RotationAngle
): { visualWidthPt: number; visualHeightPt: number } {
  if (effectiveRotation === 90 || effectiveRotation === 270) {
    return { visualWidthPt: heightPt, visualHeightPt: widthPt };
  }
  return { visualWidthPt: widthPt, visualHeightPt: heightPt };
}

/**
 * Memutar satu titik ternormalisasi [0..1] searah jarum jam sebesar delta (90, -90, 180).
 */
export function rotateVisualPoint(
  x: number,
  y: number,
  delta: 90 | -90 | 180
): { x: number; y: number } {
  if (delta === 90) {
    return { x: 1 - y, y: x };
  }
  if (delta === -90) {
    return { x: y, y: 1 - x };
  }
  return { x: 1 - x, y: 1 - y };
}

/**
 * Memutar kotak ternormalisasi [0..1] saat halaman diputar ±90° atau 180°.
 */
export function rotateVisualBox(
  box: { x: number; y: number; width: number; height: number },
  delta: 90 | -90 | 180
): { x: number; y: number; width: number; height: number } {
  const corners = [
    rotateVisualPoint(box.x, box.y, delta),
    rotateVisualPoint(box.x + box.width, box.y, delta),
    rotateVisualPoint(box.x + box.width, box.y + box.height, delta),
    rotateVisualPoint(box.x, box.y + box.height, delta),
  ];
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function rotateCropInsets(
  insets: PageCropInsets | undefined,
  delta: 90 | -90 | 180
): PageCropInsets | undefined {
  if (!insets) return undefined;
  if (delta === 90) {
    return {
      top: insets.left,
      right: insets.top,
      bottom: insets.right,
      left: insets.bottom,
    };
  }
  if (delta === -90) {
    return {
      top: insets.right,
      right: insets.bottom,
      bottom: insets.left,
      left: insets.top,
    };
  }
  return {
    top: insets.bottom,
    right: insets.left,
    bottom: insets.top,
    left: insets.right,
  };
}

/**
 * Memutar anotasi halaman agar tetap menempel pada posisi fisik halaman ketika halaman diputar.
 */
export function rotateAnnotationWithPage(
  annot: PageAnnotation,
  delta: 90 | -90 | 180
): PageAnnotation {
  const nextBox = rotateVisualBox(annot, delta);
  const nextOrientation = normalizeRotation(annot.orientation + delta);

  if (annot.type === 'draw') {
    return {
      ...annot,
      ...nextBox,
      orientation: nextOrientation,
      points: annot.points.map((pt) => rotateVisualPoint(pt.x, pt.y, delta)),
    };
  }

  if (
    annot.type === 'arrow' &&
    annot.startX !== undefined &&
    annot.startY !== undefined &&
    annot.endX !== undefined &&
    annot.endY !== undefined
  ) {
    const s = rotateVisualPoint(annot.startX, annot.startY, delta);
    const e = rotateVisualPoint(annot.endX, annot.endY, delta);
    return {
      ...annot,
      ...nextBox,
      orientation: nextOrientation,
      startX: s.x,
      startY: s.y,
      endX: e.x,
      endY: e.y,
    };
  }

  return {
    ...annot,
    ...nextBox,
    orientation: nextOrientation,
  };
}

/**
 * Mengonversi titik ternormalisasi visual (u, v) pada halaman yang berotasi effectiveRotation
 * menjadi koordinat PDF points (xPt, yPt) pada ruang MediaBox/CropBox asli (origin kiri-bawah).
 */
export function visualPointToPdfPt(
  u: number,
  v: number,
  geom: UnrotatedPageGeometry,
  effectiveRotation: RotationAngle
): { x: number; y: number } {
  const W = geom.widthPt;
  const H = geom.heightPt;
  const ox = geom.cropXPt ?? 0;
  const oy = geom.cropYPt ?? 0;

  switch (effectiveRotation) {
    case 0:
      return { x: ox + u * W, y: oy + (1 - v) * H };
    case 90:
      return { x: ox + v * W, y: oy + u * H };
    case 180:
      return { x: ox + (1 - u) * W, y: oy + v * H };
    case 270:
      return { x: ox + (1 - v) * W, y: oy + (1 - u) * H };
  }
}

/**
 * Untuk kotak tanpa arah orientasi (Whiteout & Highlight), menghitung rectangle axis-aligned
 * langsung pada ruang PDF asli sehingga bebas dari pergeseran pivot rotasi.
 */
export function visualAxisAlignedBoxToPdfRect(
  box: { x: number; y: number; width: number; height: number },
  geom: UnrotatedPageGeometry,
  effectiveRotation: RotationAngle
): { x: number; y: number; width: number; height: number } {
  const p1 = visualPointToPdfPt(box.x, box.y, geom, effectiveRotation);
  const p2 = visualPointToPdfPt(
    box.x + box.width,
    box.y + box.height,
    geom,
    effectiveRotation
  );
  return {
    x: Math.min(p1.x, p2.x),
    y: Math.min(p1.y, p2.y),
    width: Math.abs(p2.x - p1.x),
    height: Math.abs(p2.y - p1.y),
  };
}

/**
 * Untuk objek berarah (Gambar, Tanda Tangan, Teks), menghitung anchor kiri-bawah objek,
 * lebar/tinggi intrinsik dalam PDF points, serta sudut rotasi CCW dalam derajat untuk pdf-lib.
 */
export function visualOrientedBoxToPdfPlacement(
  box: {
    x: number;
    y: number;
    width: number;
    height: number;
    orientation: RotationAngle;
  },
  geom: UnrotatedPageGeometry,
  effectiveRotation: RotationAngle
): {
  x: number;
  y: number;
  width: number;
  height: number;
  rotateDegreesCCW: number;
  topLeftPdf: { x: number; y: number };
  downUnitPdf: { x: number; y: number };
  rightUnitPdf: { x: number; y: number };
} {
  const { x, y, width: w, height: h, orientation } = box;

  let ownBLVisual: { u: number; v: number };
  let ownBRVisual: { u: number; v: number };
  let ownTLVisual: { u: number; v: number };

  switch (orientation) {
    case 0:
      ownBLVisual = { u: x, v: y + h };
      ownBRVisual = { u: x + w, v: y + h };
      ownTLVisual = { u: x, v: y };
      break;
    case 90:
      ownBLVisual = { u: x, v: y };
      ownBRVisual = { u: x, v: y + h };
      ownTLVisual = { u: x + w, v: y };
      break;
    case 180:
      ownBLVisual = { u: x + w, v: y };
      ownBRVisual = { u: x, v: y };
      ownTLVisual = { u: x + w, v: y + h };
      break;
    case 270:
      ownBLVisual = { u: x + w, v: y + h };
      ownBRVisual = { u: x + w, v: y };
      ownTLVisual = { u: x, v: y + h };
      break;
  }

  const pdfBL = visualPointToPdfPt(ownBLVisual.u, ownBLVisual.v, geom, effectiveRotation);
  const pdfBR = visualPointToPdfPt(ownBRVisual.u, ownBRVisual.v, geom, effectiveRotation);
  const pdfTL = visualPointToPdfPt(ownTLVisual.u, ownTLVisual.v, geom, effectiveRotation);

  const dxRight = pdfBR.x - pdfBL.x;
  const dyRight = pdfBR.y - pdfBL.y;
  const drawWidth = Math.hypot(dxRight, dyRight);

  const dxDown = pdfBL.x - pdfTL.x;
  const dyDown = pdfBL.y - pdfTL.y;
  const drawHeight = Math.hypot(dxDown, dyDown);

  const angleRad = Math.atan2(dyRight, dxRight);
  const rotateDegreesCCW = Math.round((angleRad * 180) / Math.PI);

  return {
    x: pdfBL.x,
    y: pdfBL.y,
    width: drawWidth,
    height: drawHeight,
    rotateDegreesCCW,
    topLeftPdf: pdfTL,
    downUnitPdf:
      drawHeight > 1e-6
        ? { x: dxDown / drawHeight, y: dyDown / drawHeight }
        : { x: 0, y: -1 },
    rightUnitPdf:
      drawWidth > 1e-6
        ? { x: dxRight / drawWidth, y: dyRight / drawWidth }
        : { x: 1, y: 0 },
  };
}

/**
 * Mengonversi rect PDF asli [x1, y1, x2, y2] (untuk field AcroForm) menjadi kotak visual [0..1]
 * pada halaman dengan rotasi efektif saat ini.
 */
export function pdfRectToVisualBox(
  rectPt: [number, number, number, number],
  geom: UnrotatedPageGeometry,
  effectiveRotation: RotationAngle
): { x: number; y: number; width: number; height: number } {
  const ox = geom.cropXPt ?? 0;
  const oy = geom.cropYPt ?? 0;
  const W = geom.widthPt || 1;
  const H = geom.heightPt || 1;

  const pdfToVisual = (px: number, py: number): { u: number; v: number } => {
    const nx = (px - ox) / W;
    const ny = (py - oy) / H;
    switch (effectiveRotation) {
      case 0:
        return { u: nx, v: 1 - ny };
      case 90:
        return { u: ny, v: nx };
      case 180:
        return { u: 1 - nx, v: ny };
      case 270:
        return { u: 1 - ny, v: 1 - nx };
    }
  };

  const c1 = pdfToVisual(rectPt[0], rectPt[1]);
  const c2 = pdfToVisual(rectPt[2], rectPt[3]);
  const minU = Math.min(c1.u, c2.u);
  const maxU = Math.max(c1.u, c2.u);
  const minV = Math.min(c1.v, c2.v);
  const maxV = Math.max(c1.v, c2.v);

  return {
    x: minU,
    y: minV,
    width: maxU - minU,
    height: maxV - minV,
  };
}
