import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { PDFFont } from 'pdf-lib';
import { loadPdf } from './pageops';
import { safeText } from './annotations';
import {
  analyzePageContent,
  latin1ToBytes,
  readPageContent,
  removeContentSpans,
  writePageContent
} from './content';
import type { TextBlock } from './content';

export interface EditableTextRun {
  index: number;
  text: string;
  page: number;
  /** PDF user-space origin (bottom-left baseline). */
  x: number;
  baselineY: number;
  fontSize: number;
  width: number;
  /** Top-left page-space bounding box. */
  rect: { x: number; y: number; w: number; h: number };
}

function nonEmptyBlocks(content: string): TextBlock[] {
  return analyzePageContent(content).blocks.filter((b) => b.text.length > 0);
}

async function computeWidth(
  doc: PDFDocument,
  font: PDFFont | null,
  text: string,
  fontSize: number
): Promise<number> {
  const sanitized = safeText(text).replace(/[\r\n]+/g, ' ');
  if (font) {
    try {
      return font.widthOfTextAtSize(sanitized, fontSize);
    } catch {
      // Fall back to the em estimate below.
    }
  }
  return sanitized.length * 0.5 * fontSize;
}

export async function listTextRuns(
  data: Uint8Array,
  pageIndex: number
): Promise<EditableTextRun[]> {
  const doc = await loadPdf(data);
  const page = doc.getPages()[pageIndex];
  if (!page) return [];
  const pageHeight = page.getHeight();
  const content = readPageContent(doc, pageIndex);
  const blocks = nonEmptyBlocks(content);

  let font: PDFFont | null = null;
  try {
    font = await doc.embedFont(StandardFonts.Helvetica);
  } catch {
    font = null;
  }

  const runs: EditableTextRun[] = [];
  for (const block of blocks) {
    const width = await computeWidth(doc, font, block.text, block.fontSize);
    const top = pageHeight - (block.bbox.y + block.bbox.h);
    runs.push({
      index: runs.length,
      text: block.text,
      page: pageIndex,
      x: block.originX,
      baselineY: block.originY,
      fontSize: block.fontSize,
      width,
      rect: {
        x: block.bbox.x,
        y: top,
        w: block.bbox.w,
        h: block.bbox.h
      }
    });
  }
  return runs;
}

export async function replaceTextRun(
  data: Uint8Array,
  pageIndex: number,
  runIndex: number,
  newText: string,
  opts?: { fontSize?: number; color?: { r: number; g: number; b: number } }
): Promise<Uint8Array> {
  const doc = await loadPdf(data);
  const page = doc.getPages()[pageIndex];
  if (!page) return data;

  const content = readPageContent(doc, pageIndex);
  const blocks = nonEmptyBlocks(content);
  if (!Number.isInteger(runIndex) || runIndex < 0 || runIndex >= blocks.length) {
    return data;
  }
  const target = blocks[runIndex];

  const updated = removeContentSpans(content, [{ start: target.start, end: target.end }]);
  writePageContent(doc, pageIndex, latin1ToBytes(updated));

  const sanitized = safeText(newText);
  if (sanitized.length > 0) {
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const color = opts?.color
      ? rgb(opts.color.r, opts.color.g, opts.color.b)
      : rgb(0, 0, 0);
    page.drawText(sanitized, {
      x: target.originX,
      y: target.originY,
      size: opts?.fontSize ?? target.fontSize,
      font,
      color
    });
  }

  return doc.save();
}
