import { describe, expect, it } from 'vitest';
import {
  getEffectiveRotation,
  getVisualPageDimensions,
  normalizeRotation,
  pdfRectToVisualBox,
  rotateAnnotationWithPage,
  visualAxisAlignedBoxToPdfRect,
  visualOrientedBoxToPdfPlacement,
  visualPointToPdfPt,
} from '@/lib/coordinates';
import type { FreehandAnnotation, TextAnnotation } from '@/types/pdf';

describe('coordinates math & rotation transforms', () => {
  const pageGeom = { widthPt: 600, heightPt: 800, cropXPt: 0, cropYPt: 0 };

  it('normalizes positive and negative rotation angles to 0/90/180/270', () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(90)).toBe(90);
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(360)).toBe(0);
    expect(normalizeRotation(450)).toBe(90);
    expect(getEffectiveRotation(90, 270)).toBe(0);
    expect(getEffectiveRotation(180, 90)).toBe(270);
  });

  it('swaps visual dimensions at 90 and 270 degrees', () => {
    expect(getVisualPageDimensions(600, 800, 0)).toEqual({
      visualWidthPt: 600,
      visualHeightPt: 800,
    });
    expect(getVisualPageDimensions(600, 800, 90)).toEqual({
      visualWidthPt: 800,
      visualHeightPt: 600,
    });
    expect(getVisualPageDimensions(600, 800, 270)).toEqual({
      visualWidthPt: 800,
      visualHeightPt: 600,
    });
  });

  it('maps visual normalized corners accurately for all 4 page rotations', () => {
    // 0 deg: top-left (0,0) -> (0, 800), bottom-right (1,1) -> (600, 0)
    expect(visualPointToPdfPt(0, 0, pageGeom, 0)).toEqual({ x: 0, y: 800 });
    expect(visualPointToPdfPt(1, 1, pageGeom, 0)).toEqual({ x: 600, y: 0 });

    // 90 deg CW: visual top-left (0,0) is unrotated bottom-left (0,0)
    expect(visualPointToPdfPt(0, 0, pageGeom, 90)).toEqual({ x: 0, y: 0 });
    expect(visualPointToPdfPt(1, 0, pageGeom, 90)).toEqual({ x: 0, y: 800 });
    expect(visualPointToPdfPt(0, 1, pageGeom, 90)).toEqual({ x: 600, y: 0 });

    // 180 deg: visual top-left (0,0) is unrotated bottom-right (600, 0), bottom-right (1,1) is unrotated top-left (0, 800)
    expect(visualPointToPdfPt(0, 0, pageGeom, 180)).toEqual({ x: 600, y: 0 });
    expect(visualPointToPdfPt(1, 1, pageGeom, 180)).toEqual({ x: 0, y: 800 });

    // 270 deg CW: visual top-left (0,0) is unrotated top-right (600, 800)
    expect(visualPointToPdfPt(0, 0, pageGeom, 270)).toEqual({ x: 600, y: 800 });
    expect(visualPointToPdfPt(1, 0, pageGeom, 270)).toEqual({ x: 600, y: 0 });
  });

  it('round-trips axis-aligned boxes between PDF rect and visual box across rotations', () => {
    const visualBox = { x: 0.1, y: 0.2, width: 0.3, height: 0.25 };
    for (const rot of [0, 90, 180, 270] as const) {
      const pdfRect = visualAxisAlignedBoxToPdfRect(visualBox, pageGeom, rot);
      const back = pdfRectToVisualBox(
        [pdfRect.x, pdfRect.y, pdfRect.x + pdfRect.width, pdfRect.y + pdfRect.height],
        pageGeom,
        rot
      );
      expect(back.x).toBeCloseTo(visualBox.x, 5);
      expect(back.y).toBeCloseTo(visualBox.y, 5);
      expect(back.width).toBeCloseTo(visualBox.width, 5);
      expect(back.height).toBeCloseTo(visualBox.height, 5);
    }
  });

  it('computes oriented image/text placement angles correctly when page is rotated', () => {
    const box = { x: 0.25, y: 0.2, width: 0.5, height: 0.1, orientation: 0 as const };

    const p0 = visualOrientedBoxToPdfPlacement(box, pageGeom, 0);
    expect(p0.rotateDegreesCCW).toBe(0);
    expect(p0.width).toBeCloseTo(300, 4);
    expect(p0.height).toBeCloseTo(80, 4);

    const p90 = visualOrientedBoxToPdfPlacement(box, pageGeom, 90);
    expect(p90.rotateDegreesCCW).toBe(90);
    expect(p90.width).toBeCloseTo(400, 4); // 0.5 * visualWidth (800)
    expect(p90.height).toBeCloseTo(60, 4); // 0.1 * visualHeight (600)
  });

  it('rotates annotations and freehand points together when page rotates', () => {
    const textAnn: TextAnnotation = {
      id: 'a1',
      type: 'text',
      x: 0.1,
      y: 0.2,
      width: 0.3,
      height: 0.1,
      orientation: 0,
      text: 'Halo',
      fontSizePt: 14,
      fontFamily: 'Helvetica',
      bold: false,
      italic: false,
      color: '#000000',
    };

    const rotated90 = rotateAnnotationWithPage(textAnn, 90);
    expect(rotated90.orientation).toBe(90);
    expect(rotated90.x).toBeCloseTo(0.7, 5);
    expect(rotated90.y).toBeCloseTo(0.1, 5);
    expect(rotated90.width).toBeCloseTo(0.1, 5);
    expect(rotated90.height).toBeCloseTo(0.3, 5);

    // Putar kembali -90 harus kembali ke koordinat semula
    const back = rotateAnnotationWithPage(rotated90, -90);
    expect(back.orientation).toBe(0);
    expect(back.x).toBeCloseTo(0.1, 5);
    expect(back.y).toBeCloseTo(0.2, 5);

    const drawAnn: FreehandAnnotation = {
      id: 'd1',
      type: 'draw',
      x: 0,
      y: 0,
      width: 0.5,
      height: 0.5,
      orientation: 0,
      points: [
        { x: 0, y: 0 },
        { x: 0.5, y: 0.5 },
      ],
      color: '#ff0000',
      strokeWidthPt: 2,
      opacity: 1,
    };
    const rotDraw = rotateAnnotationWithPage(drawAnn, 90) as FreehandAnnotation;
    expect(rotDraw.points[0]).toEqual({ x: 1, y: 0 });
    expect(rotDraw.points[1]).toEqual({ x: 0.5, y: 0.5 });
  });
});
