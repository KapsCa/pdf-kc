import { StandardFonts } from 'pdf-lib';
import { safeText } from './annotations';
import { loadPdf } from './pageops';

export interface OcrWordBox {
  text: string;
  /** Pixels inside the rendered page image (imageWidth x imageHeight). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrPageWords {
  /** Zero-based page index. */
  page: number;
  imageWidth: number;
  imageHeight: number;
  words: OcrWordBox[];
}

/**
 * Add an invisible (opacity 0) Helvetica text layer over OCR word boxes so the
 * page becomes selectable and searchable while keeping the original pixels.
 */
export async function addSearchableText(data: Uint8Array, pages: OcrPageWords[]): Promise<Uint8Array> {
  const doc = await loadPdf(data);
  const pdfPages = doc.getPages();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const p of pages) {
    const page = pdfPages[p.page];
    if (!page || p.imageWidth <= 0 || p.imageHeight <= 0) continue;
    const pageW = page.getWidth();
    const pageH = page.getHeight();
    const sx = pageW / p.imageWidth;
    const sy = pageH / p.imageHeight;
    for (const w of p.words) {
      const text = safeText(w.text).trim();
      if (!text) continue;
      const heightPt = (w.y1 - w.y0) * sy;
      if (heightPt <= 0) continue;
      const size = Math.max(2, heightPt * 0.82);
      const x = w.x0 * sx;
      const baselineY = pageH - w.y1 * sy + heightPt * 0.18;
      try {
        page.drawText(text, { x, y: baselineY, size, font, opacity: 0 });
      } catch {
        // Skip unsupported glyph runs instead of failing the whole OCR pass.
      }
    }
  }
  return doc.save();
}
