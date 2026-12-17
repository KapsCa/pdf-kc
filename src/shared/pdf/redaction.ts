import { loadPdf } from './pageops';
import {
  analyzePageContent,
  intersectsBox,
  isImageXObject,
  latin1ToBytes,
  readPageContent,
  removeContentSpans,
  writePageContent
} from './content';
import type { ContentBox } from './content';

/** Redaction area in top-left page-space points. */
export interface RedactArea {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

function areaToPdfBox(area: RedactArea, pageHeight: number): ContentBox {
  const left = Math.min(area.x, area.x + area.w);
  const right = Math.max(area.x, area.x + area.w);
  const top = Math.min(area.y, area.y + area.h);
  const bottom = Math.max(area.y, area.y + area.h);
  return {
    x: left,
    y: pageHeight - bottom,
    w: right - left,
    h: bottom - top
  };
}

/**
 * Permanently remove text blocks and image draws intersecting the redaction
 * areas, then wipe document metadata.
 *
 * Known limitation: text inside Form XObjects is not processed, and only image
 * XObject `Do` operators / inline images are removed.
 */
export async function applyRedactions(data: Uint8Array, areas: RedactArea[]): Promise<Uint8Array> {
  const doc = await loadPdf(data);
  const pages = doc.getPages();

  const areasByPage = new Map<number, RedactArea[]>();
  for (const area of areas) {
    if (!Number.isFinite(area.page) || area.page < 0 || area.page >= pages.length) continue;
    const list = areasByPage.get(area.page) ?? [];
    list.push(area);
    areasByPage.set(area.page, list);
  }

  for (const [pageIndex, pageAreas] of areasByPage) {
    const page = pages[pageIndex];
    if (!page) continue;
    const pageHeight = page.getHeight();
    const pdfAreas = pageAreas.map((a) => areaToPdfBox(a, pageHeight));
    const content = readPageContent(doc, pageIndex);
    if (!content) continue;

    const analysis = analyzePageContent(content);
    const spans: Array<{ start: number; end: number }> = [];

    for (const block of analysis.blocks) {
      if (pdfAreas.some((area) => intersectsBox(block.bbox, area))) {
        spans.push({ start: block.start, end: block.end });
      }
    }

    for (const draw of analysis.images) {
      if (!pdfAreas.some((area) => intersectsBox(draw.bbox, area))) continue;
      if (draw.kind === 'inline') {
        spans.push({ start: draw.start, end: draw.end });
      } else if (draw.name && isImageXObject(doc, pageIndex, draw.name)) {
        spans.push({ start: draw.start, end: draw.end });
      }
    }

    if (spans.length > 0) {
      const updated = removeContentSpans(content, spans);
      writePageContent(doc, pageIndex, latin1ToBytes(updated));
    }
  }

  // Wipe identifying document metadata.
  doc.setTitle('');
  doc.setAuthor('');
  doc.setSubject('');
  doc.setKeywords([]);
  doc.setCreator('');
  doc.setProducer('');

  return doc.save();
}
