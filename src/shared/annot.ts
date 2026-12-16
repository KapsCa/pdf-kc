import type { Annot, Rect } from './types';

/** Return a copy of the annotation shifted by (dx, dy) in page points. */
export function translateAnnot<T extends Annot>(a: T, dx: number, dy: number): T {
  switch (a.kind) {
    case 'highlight':
    case 'underline':
    case 'strikeout':
      return { ...a, rects: a.rects.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })) };
    case 'ink':
      return { ...a, paths: a.paths.map((p) => p.map((pt) => ({ x: pt.x + dx, y: pt.y + dy }))) };
    default:
      return { ...a, x: a.x + dx, y: a.y + dy };
  }
}

/** Axis-aligned bounding box in page space, or null for empty annotations. */
export function annotBounds(a: Annot): Rect | null {
  switch (a.kind) {
    case 'highlight':
    case 'underline':
    case 'strikeout': {
      if (a.rects.length === 0) return null;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const r of a.rects) {
        minX = Math.min(minX, Math.min(r.x, r.x + r.w));
        minY = Math.min(minY, Math.min(r.y, r.y + r.h));
        maxX = Math.max(maxX, Math.max(r.x, r.x + r.w));
        maxY = Math.max(maxY, Math.max(r.y, r.y + r.h));
      }
      return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    }
    case 'ink': {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of a.paths) {
        for (const pt of p) {
          minX = Math.min(minX, pt.x);
          minY = Math.min(minY, pt.y);
          maxX = Math.max(maxX, pt.x);
          maxY = Math.max(maxY, pt.y);
        }
      }
      if (!Number.isFinite(minX)) return null;
      const pad = a.width / 2;
      return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
    }
    case 'shape': {
      const x = Math.min(a.x, a.x + a.w);
      const y = Math.min(a.y, a.y + a.h);
      return { x, y, w: Math.abs(a.w), h: Math.abs(a.h) };
    }
    case 'text': {
      const charsPerLine = Math.max(1, Math.floor((a.w - 4) / (Math.max(4, a.fontSize) * 0.5)));
      const lines = a.text
        .split('\n')
        .reduce((n, l) => n + Math.max(1, Math.ceil(l.length / charsPerLine)), 0);
      return { x: a.x, y: a.y, w: a.w, h: Math.max(a.fontSize * 1.28, lines * a.fontSize * 1.28) };
    }
    case 'note': {
      const charsPerLine = Math.max(1, Math.floor((170 - 12) / (9 * 0.5)));
      const lines = Math.max(1, a.text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / charsPerLine)), 0));
      return { x: a.x, y: a.y, w: 170, h: lines * 9 * 1.28 + 12 };
    }
    default:
      return { x: a.x, y: a.y, w: a.w, h: a.h };
  }
}
