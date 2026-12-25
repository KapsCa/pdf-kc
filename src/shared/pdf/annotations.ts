import {
  BlendMode,
  LineCapStyle,
  PDFDocument,
  PDFFont,
  PDFPage,
  StandardFonts,
  rgb
} from 'pdf-lib';
import type { RGB } from 'pdf-lib';
import type {
  Annot,
  HighlightAnnot,
  ImageAnnot,
  InkAnnot,
  NoteAnnot,
  ShapeAnnot,
  TextAnnot
} from '../types';
import { loadPdf } from './pageops';

/** Parse '#rrggbb' into a pdf-lib RGB color. Falls back to black. */
export function hexToRgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return rgb(0, 0, 0);
  const n = parseInt(m[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

const CHAR_MAP: Record<string, string> = {
  '\u2014': '-',
  '\u2013': '-',
  '\u2212': '-',
  '\u201c': '"',
  '\u201d': '"',
  '\u2018': "'",
  '\u2019': "'",
  '\u2026': '...',
  '\u2022': '*',
  '\u20ac': 'EUR',
  '\u00a0': ' '
};

/**
 * Standard PDF fonts use WinAnsi encoding; replace characters outside Latin-1
 * with readable ASCII so text never fails to encode.
 */
export function safeText(text: string): string {
  let out = '';
  for (const ch of text) {
    if (ch === '\n' || ch === '\t') {
      out += ch;
      continue;
    }
    const code = ch.codePointAt(0)!;
    if (code >= 32 && code <= 126) out += ch;
    else if (code >= 160 && code <= 255) out += ch;
    else if (CHAR_MAP[ch] !== undefined) out += CHAR_MAP[ch];
    else out += '?';
  }
  return out;
}

export function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const result: string[] = [];
  for (const rawLine of safeText(text).split('\n')) {
    if (maxWidth <= 0) {
      result.push(rawLine);
      continue;
    }
    const words = rawLine.split(/\s+/).filter((w) => w.length > 0);
    if (words.length === 0) {
      result.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) {
        result.push(line);
        line = '';
      }
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        line = word;
      } else {
        let chunk = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth && chunk) {
            result.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        line = chunk;
      }
    }
    if (line) result.push(line);
  }
  return result;
}

export const TEXT_LINE_HEIGHT = 1.28;
export const NOTE_WIDTH = 170;

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  boldItalic: PDFFont;
}

async function embedFonts(doc: PDFDocument): Promise<Fonts> {
  return {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique)
  };
}

function drawHighlight(page: PDFPage, a: HighlightAnnot): void {
  const pageH = page.getHeight();
  const color = hexToRgb(a.color);
  for (const r of a.rects) {
    const x = Math.min(r.x, r.x + r.w);
    const w = Math.abs(r.w);
    const h = Math.abs(r.h);
    const top = Math.min(r.y, r.y + r.h);
    if (w <= 0 || h <= 0) continue;
    if (a.kind === 'highlight') {
      page.drawRectangle({
        x,
        y: pageH - top - h,
        width: w,
        height: h,
        color,
        opacity: a.opacity ?? 0.4,
        blendMode: BlendMode.Multiply
      });
    } else {
      const thickness = Math.max(1, Math.min(3, h * 0.08));
      const lineY = a.kind === 'underline' ? pageH - (top + h) + thickness : pageH - (top + h / 2);
      page.drawLine({
        start: { x, y: lineY },
        end: { x: x + w, y: lineY },
        thickness,
        color
      });
    }
  }
}

function drawTextBox(page: PDFPage, a: TextAnnot, fonts: Fonts): void {
  const pageH = page.getHeight();
  const font = a.bold && a.italic
    ? fonts.boldItalic
    : a.italic
      ? fonts.italic
      : a.bold
        ? fonts.bold
        : fonts.regular;
  const size = Math.max(4, a.fontSize);
  const pad = 2;
  const lines = wrapText(a.text, font, size, Math.max(10, a.w - pad * 2));
  const lineHeight = size * TEXT_LINE_HEIGHT;
  const boxH = Math.max(lineHeight, lines.length * lineHeight) + pad * 2;
  if (a.useBg) {
    page.drawRectangle({
      x: a.x,
      y: pageH - a.y - boxH,
      width: Math.max(10, a.w),
      height: boxH,
      color: hexToRgb(a.bg ?? '#ffffff'),
      opacity: 0.95
    });
  }
  const color = hexToRgb(a.color);
  const thickness = Math.max(0.6, size * 0.06);
  lines.forEach((line, i) => {
    if (!line) return;
    const baselineTop = a.y + pad + i * lineHeight + size * 0.82;
    const x = a.x + pad;
    page.drawText(line, {
      x,
      y: pageH - baselineTop,
      size,
      font,
      color
    });
    const width = font.widthOfTextAtSize(line, size);
    if (a.underline) {
      const y = pageH - (baselineTop + size * 0.14);
      page.drawLine({
        start: { x, y },
        end: { x: x + width, y },
        thickness,
        color
      });
    }
    if (a.strike) {
      const y = pageH - (baselineTop - size * 0.3);
      page.drawLine({
        start: { x, y },
        end: { x: x + width, y },
        thickness,
        color
      });
    }
  });
}

function drawNote(page: PDFPage, a: NoteAnnot, fonts: Fonts): void {
  const pageH = page.getHeight();
  const size = 9;
  const pad = 6;
  const lines = wrapText(a.text || ' ', fonts.regular, size, NOTE_WIDTH - pad * 2);
  const lineHeight = size * TEXT_LINE_HEIGHT;
  const boxH = lines.length * lineHeight + pad * 2 + 4;
  page.drawRectangle({
    x: a.x,
    y: pageH - a.y - boxH,
    width: NOTE_WIDTH,
    height: boxH,
    color: rgb(1, 1, 1),
    opacity: 1,
    borderColor: hexToRgb(a.color),
    borderWidth: 1.5
  });
  // color tab on the left edge
  page.drawRectangle({
    x: a.x,
    y: pageH - a.y - boxH,
    width: 4,
    height: boxH,
    color: hexToRgb(a.color)
  });
  lines.forEach((line, i) => {
    if (!line) return;
    const baselineTop = a.y + pad + i * lineHeight + size * 0.82;
    page.drawText(line, {
      x: a.x + pad + 4,
      y: pageH - baselineTop,
      size,
      font: fonts.regular,
      color: rgb(0.1, 0.1, 0.1)
    });
  });
}

function drawInk(page: PDFPage, a: InkAnnot): void {
  const pageH = page.getHeight();
  const color = hexToRgb(a.color);
  const thickness = Math.max(0.4, a.width);
  for (const path of a.paths) {
    if (path.length === 1) {
      const p = path[0];
      page.drawCircle({ x: p.x, y: pageH - p.y, size: thickness / 2, color });
      continue;
    }
    for (let i = 1; i < path.length; i++) {
      const p0 = path[i - 1];
      const p1 = path[i];
      page.drawLine({
        start: { x: p0.x, y: pageH - p0.y },
        end: { x: p1.x, y: pageH - p1.y },
        thickness,
        color,
        lineCap: LineCapStyle.Round
      });
    }
  }
}

function drawShape(page: PDFPage, a: ShapeAnnot): void {
  const pageH = page.getHeight();
  const color = hexToRgb(a.color);
  const thickness = Math.max(0.5, a.width);
  const fill = a.fill ? hexToRgb(a.fill) : undefined;
  const fillOpacity = a.fillOpacity ?? 0.5;
  const minX = Math.min(a.x, a.x + a.w);
  const minY = Math.min(a.y, a.y + a.h);
  const w = Math.abs(a.w);
  const h = Math.abs(a.h);

  if (a.shape === 'rect') {
    page.drawRectangle({
      x: minX,
      y: pageH - minY - h,
      width: w,
      height: h,
      color: fill,
      opacity: fill ? fillOpacity : undefined,
      borderColor: color,
      borderWidth: thickness
    });
  } else if (a.shape === 'ellipse') {
    page.drawEllipse({
      x: minX + w / 2,
      y: pageH - minY - h / 2,
      xScale: w / 2,
      yScale: h / 2,
      color: fill,
      opacity: fill ? fillOpacity : undefined,
      borderColor: color,
      borderWidth: thickness
    });
  } else {
    const start = { x: a.x, y: pageH - a.y };
    const end = { x: a.x + a.w, y: pageH - (a.y + a.h) };
    page.drawLine({ start, end, thickness, color, lineCap: LineCapStyle.Round });
    if (a.shape === 'arrow') {
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const head = Math.max(8, thickness * 4);
      for (const spread of [0.45, -0.45]) {
        const tip = {
          x: end.x + head * Math.cos(angle + Math.PI + spread),
          y: end.y + head * Math.sin(angle + Math.PI + spread)
        };
        page.drawLine({ start: end, end: tip, thickness, color, lineCap: LineCapStyle.Round });
      }
    }
  }
}

async function drawImage(page: PDFPage, a: ImageAnnot, doc: PDFDocument): Promise<void> {
  const pageH = page.getHeight();
  const match = /^data:image\/(png|jpe?g);base64,(.+)$/i.exec(a.dataUrl);
  if (!match) return;
  const bytes = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0));
  const embedded = match[1].toLowerCase() === 'png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const x = Math.min(a.x, a.x + a.w);
  const y = Math.min(a.y, a.y + a.h);
  page.drawImage(embedded, {
    x,
    y: pageH - y - Math.abs(a.h),
    width: Math.abs(a.w),
    height: Math.abs(a.h),
    opacity: a.opacity ?? 1
  });
}

/**
 * Draw every annotation onto its page and return a new PDF (the input bytes are
 * never modified). Works in both the renderer (browser) and Node tests.
 */
export async function bakeAnnotations(data: Uint8Array, annots: Annot[]): Promise<Uint8Array> {
  if (annots.length === 0) return data.slice();
  const doc = await loadPdf(data);
  const pages = doc.getPages();
  const relevant = annots.filter((a) => a.page >= 0 && a.page < pages.length);
  if (relevant.length === 0) return data.slice();

  const fonts = await embedFonts(doc);
  const sorted = [...relevant].sort((a, b) => a.page - b.page);

  for (const a of sorted) {
    const page = pages[a.page];
    try {
      switch (a.kind) {
        case 'highlight':
        case 'underline':
        case 'strikeout':
          drawHighlight(page, a);
          break;
        case 'text':
          drawTextBox(page, a, fonts);
          break;
        case 'note':
          drawNote(page, a, fonts);
          break;
        case 'ink':
          drawInk(page, a);
          break;
        case 'shape':
          drawShape(page, a);
          break;
        case 'image':
          await drawImage(page, a, doc);
          break;
        case 'redact':
          page.drawRectangle({
            x: Math.min(a.x, a.x + a.w),
            y: page.getHeight() - Math.min(a.y, a.y + a.h) - Math.abs(a.h),
            width: Math.abs(a.w),
            height: Math.abs(a.h),
            color: hexToRgb(a.fill ?? '#000000')
          });
          break;
        default:
          break;
      }
    } catch {
      // A single malformed annotation must not break saving the document.
    }
  }
  return doc.save();
}

/** Count total annotations per page (used by tests and stats). */
export function countByPage(annots: Annot[]): Record<number, number> {
  const out: Record<number, number> = {};
  for (const a of annots) out[a.page] = (out[a.page] ?? 0) + 1;
  return out;
}
