import type { Rect } from '@shared/types';

export interface SearchMatch {
  page: number;
  rects: Rect[];
  snippet: string;
}

export interface SearchTextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

/**
 * Locate every case-insensitive occurrence of `query` on a page and map the
 * characters back to page-space rectangles (top-left origin, points).
 */
export function findMatchesInItems(
  items: SearchTextItem[],
  pageHeight: number,
  pageIndex: number,
  query: string
): SearchMatch[] {
  const q = query.toLocaleLowerCase();
  if (!q) return [];

  const chars: string[] = [];
  const map: Array<{ item: number; start: number }> = [];
  items.forEach((it, idx) => {
    const str = it.str ?? '';
    for (let i = 0; i < str.length; i++) {
      chars.push(str[i]);
      map.push({ item: idx, start: i });
    }
  });
  if (chars.length === 0) return [];
  const text = chars.join('');
  const lower = text.toLocaleLowerCase();
  if (lower.length !== text.length) {
    // Locale-specific casing changed the length; fall back to direct scan.
    return fallbackScan(items, pageHeight, pageIndex, query);
  }

  const out: SearchMatch[] = [];
  let from = 0;
  while (true) {
    const pos = lower.indexOf(q, from);
    if (pos === -1) break;
    const end = pos + q.length;
    const rects: Rect[] = [];
    let i = pos;
    while (i < end) {
      const { item, start } = map[i];
      let j = i;
      while (j + 1 < end && map[j + 1].item === item) j++;
      const it = items[item];
      const strLen = Math.max(1, it.str.length);
      const charW = it.width / strLen;
      const t = it.transform;
      const fs = it.height || Math.hypot(t[2] ?? 0, t[3] ?? 0) || 10;
      const x0 = t[4] + start * charW;
      const x1 = t[4] + (map[j].start + 1) * charW;
      const yTop = pageHeight - (t[5] + fs * 0.85);
      rects.push({ x: x0, y: yTop, w: Math.max(1, x1 - x0), h: fs * 1.1 });
      i = j + 1;
    }
    out.push({ page: pageIndex, rects, snippet: text.slice(Math.max(0, pos - 24), Math.min(text.length, end + 24)) });
    from = pos + Math.max(1, q.length);
  }
  return out;
}

function fallbackScan(
  items: SearchTextItem[],
  pageHeight: number,
  pageIndex: number,
  query: string
): SearchMatch[] {
  const q = query.toLocaleLowerCase();
  const out: SearchMatch[] = [];
  for (const it of items) {
    const lower = it.str.toLocaleLowerCase();
    const pos = lower.indexOf(q);
    if (pos === -1) continue;
    const t = it.transform;
    const fs = it.height || Math.hypot(t[2] ?? 0, t[3] ?? 0) || 10;
    const charW = it.width / Math.max(1, it.str.length);
    out.push({
      page: pageIndex,
      rects: [
        {
          x: t[4] + pos * charW,
          y: pageHeight - (t[5] + fs * 0.85),
          w: q.length * charW,
          h: fs * 1.1
        }
      ],
      snippet: it.str.slice(Math.max(0, pos - 24), pos + q.length + 24)
    });
  }
  return out;
}
