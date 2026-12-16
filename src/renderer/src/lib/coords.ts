import type { Rect } from '@shared/types';
import type { PageMeta } from '../store';

/** Minimal viewport surface we rely on (pdf.js PageViewport satisfies it). */
export interface ViewportLike {
  rotation: number;
  convertToViewportPoint(x: number, y: number): number[];
  convertToPdfPoint(x: number, y: number): number[];
}

/** CSS pixels inside the page container -> page space (top-left origin, points). */
export function cssToPage(vp: ViewportLike, meta: PageMeta, cssX: number, cssY: number): { x: number; y: number } {
  const [px, py] = vp.convertToPdfPoint(cssX, cssY);
  return { x: px, y: meta.height - py };
}

/** Page space point -> CSS pixels inside the page container. */
export function pageToCss(vp: ViewportLike, meta: PageMeta, x: number, y: number): { x: number; y: number } {
  const [vx, vy] = vp.convertToViewportPoint(x, meta.height - y);
  return { x: vx, y: vy };
}

/**
 * Convert a page-space box (top-left origin) into CSS position + rotation for
 * the overlay. The element gets `transform: rotate(<rotation>deg)` with
 * transform-origin 0 0 so it follows the page rotation.
 */
export function boxToCss(
  vp: ViewportLike,
  meta: PageMeta,
  box: { x: number; y: number; w: number; h: number },
  zoom: number
): { left: number; top: number; width: number; height: number; rotation: number } {
  const p = pageToCss(vp, meta, box.x, box.y);
  return {
    left: p.x,
    top: p.y,
    width: box.w * zoom,
    height: box.h * zoom,
    rotation: ((vp.rotation % 360) + 360) % 360
  };
}

export function unionRect(rects: Rect[]): Rect {
  if (rects.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    const x1 = Math.min(r.x, r.x + r.w);
    const x2 = Math.max(r.x, r.x + r.w);
    const y1 = Math.min(r.y, r.y + r.h);
    const y2 = Math.max(r.y, r.y + r.h);
    minX = Math.min(minX, x1);
    minY = Math.min(minY, y1);
    maxX = Math.max(maxX, x2);
    maxY = Math.max(maxY, y2);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
