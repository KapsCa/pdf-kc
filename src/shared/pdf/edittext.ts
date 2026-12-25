import { PDFDict, PDFDocument, PDFName, PDFStream, StandardFonts, rgb } from 'pdf-lib';
import type { PDFFont, PDFObject } from 'pdf-lib';
import { loadPdf } from './pageops';
import { safeText } from './annotations';
import {
  analyzePageContent,
  latin1ToBytes,
  parseContentOperations,
  readPageContent,
  removeContentSpans,
  tokenizeContent,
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
  bold: boolean;
  italic: boolean;
}

export interface ReplaceTextOptions {
  fontSize?: number;
  color?: { r: number; g: number; b: number };
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
}

interface FontStyle {
  bold: boolean;
  italic: boolean;
}

interface StyledBlock {
  block: TextBlock;
  bold: boolean;
  italic: boolean;
}

const DEFAULT_FONT_STYLE: FontStyle = { bold: false, italic: false };

function detectFontStyle(baseFontName: string): FontStyle {
  const name = baseFontName.toLowerCase();
  return {
    bold: /(bold|black|heavy|demi|semibold|semi-bold|bd)/.test(name),
    italic: /(italic|oblique|slanted)/.test(name)
  };
}

function pageFontStyles(doc: PDFDocument, pageIndex: number): Map<string, FontStyle> {
  const styles = new Map<string, FontStyle>();
  const page = doc.getPages()[pageIndex];
  if (!page) return styles;
  try {
    const resources = page.node.Resources();
    if (!resources) return styles;
    const fontDict = resources.lookupMaybe(PDFName.of('Font'), PDFDict);
    if (!fontDict) return styles;
    for (const [key, value] of fontDict.entries()) {
      const alias = key.decodeText().replace(/^\//, '');
      let dict: PDFDict | undefined;
      try {
        const resolved: PDFObject | undefined = doc.context.lookup(value);
        if (resolved instanceof PDFDict) dict = resolved;
        else if (resolved instanceof PDFStream) dict = resolved.dict;
      } catch {
        dict = undefined;
      }
      if (!dict) {
        if (value instanceof PDFDict) dict = value;
        else if (value instanceof PDFStream) dict = value.dict;
      }
      if (!dict) continue;
      let baseName = '';
      try {
        const base = dict.lookup(PDFName.of('BaseFont'));
        if (base instanceof PDFName) baseName = base.decodeText();
      } catch {
        baseName = '';
      }
      if (!baseName) {
        try {
          const descriptor = dict.lookup(PDFName.of('FontDescriptor'));
          if (descriptor instanceof PDFDict) {
            const fontName = descriptor.lookup(PDFName.of('FontName'));
            if (fontName instanceof PDFName) baseName = fontName.decodeText();
          }
        } catch {
          baseName = '';
        }
      }
      styles.set(alias, detectFontStyle(baseName));
    }
  } catch {
    // Missing or unsupported resources: treat fonts as regular.
  }
  return styles;
}

function blockFontAliases(content: string, blocks: TextBlock[]): Map<number, string> {
  const aliases = new Map<number, string>();
  if (blocks.length === 0) return aliases;
  const blockStarts = new Set(blocks.map((b) => b.start));
  const ops = parseContentOperations(tokenizeContent(content));
  let active: string | null = null;
  const stack: Array<string | null> = [];
  let currentStart: number | null = null;
  let blockAlias: string | null = null;
  let captured = false;

  const capture = (): void => {
    if (currentStart !== null && !captured) {
      captured = true;
      blockAlias = active;
    }
  };

  for (const op of ops) {
    switch (op.op) {
      case 'q':
        stack.push(active);
        break;
      case 'Q':
        if (stack.length > 0) active = stack.pop() ?? active;
        break;
      case 'BT':
        if (blockStarts.has(op.start)) {
          currentStart = op.start;
          blockAlias = null;
          captured = false;
        } else {
          currentStart = null;
        }
        break;
      case 'ET':
        if (currentStart !== null && blockAlias !== null) aliases.set(currentStart, blockAlias);
        currentStart = null;
        break;
      case 'Tf': {
        const fontName = op.operands.find((v) => v.type === 'name');
        if (fontName && fontName.type === 'name') active = fontName.value;
        break;
      }
      case 'Tj':
      case "'":
      case '"':
      case 'TJ':
        capture();
        break;
      default:
        break;
    }
  }
  if (currentStart !== null && blockAlias !== null) aliases.set(currentStart, blockAlias);
  return aliases;
}

function nonEmptyBlocks(content: string): TextBlock[] {
  return analyzePageContent(content).blocks.filter((b) => b.text.length > 0);
}

function styledBlocks(doc: PDFDocument, pageIndex: number, content: string): StyledBlock[] {
  const blocks = nonEmptyBlocks(content);
  if (blocks.length === 0) return [];
  const styles = pageFontStyles(doc, pageIndex);
  const aliases = blockFontAliases(content, blocks);
  return blocks.map((block) => {
    const alias = aliases.get(block.start);
    const style = alias ? styles.get(alias) ?? DEFAULT_FONT_STYLE : DEFAULT_FONT_STYLE;
    return { block, bold: style.bold, italic: style.italic };
  });
}

function standardFontFor(bold: boolean, italic: boolean): StandardFonts {
  if (bold && italic) return StandardFonts.HelveticaBoldOblique;
  if (bold) return StandardFonts.HelveticaBold;
  if (italic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

async function embedFontCached(
  doc: PDFDocument,
  cache: Map<StandardFonts, PDFFont>,
  standard: StandardFonts
): Promise<PDFFont> {
  let font = cache.get(standard);
  if (!font) {
    font = await doc.embedFont(standard);
    cache.set(standard, font);
  }
  return font;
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
  const styled = styledBlocks(doc, pageIndex, content);

  let font: PDFFont | null = null;
  try {
    font = await doc.embedFont(StandardFonts.Helvetica);
  } catch {
    font = null;
  }

  const runs: EditableTextRun[] = [];
  for (const { block, bold, italic } of styled) {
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
      },
      bold,
      italic
    });
  }
  return runs;
}

export async function replaceTextRun(
  data: Uint8Array,
  pageIndex: number,
  runIndex: number,
  newText: string,
  opts?: ReplaceTextOptions
): Promise<Uint8Array> {
  const doc = await loadPdf(data);
  const page = doc.getPages()[pageIndex];
  if (!page) return data;

  const content = readPageContent(doc, pageIndex);
  const blocks = styledBlocks(doc, pageIndex, content);
  if (!Number.isInteger(runIndex) || runIndex < 0 || runIndex >= blocks.length) {
    return data;
  }
  const target = blocks[runIndex];
  const block = target.block;

  const updated = removeContentSpans(content, [{ start: block.start, end: block.end }]);
  writePageContent(doc, pageIndex, latin1ToBytes(updated));

  const sanitized = safeText(newText);
  if (sanitized.length > 0) {
    const bold = opts?.bold ?? target.bold;
    const italic = opts?.italic ?? target.italic;
    const cache = new Map<StandardFonts, PDFFont>();
    const font = await embedFontCached(doc, cache, standardFontFor(bold, italic));
    const color = opts?.color
      ? rgb(opts.color.r, opts.color.g, opts.color.b)
      : rgb(0, 0, 0);
    const size = opts?.fontSize ?? block.fontSize;
    page.drawText(sanitized, {
      x: block.originX,
      y: block.originY,
      size,
      font,
      color
    });

    const measureText = sanitized.replace(/[\r\n]+/g, ' ');
    const width = font.widthOfTextAtSize(measureText, size);
    const thickness = Math.max(0.6, size * 0.06);
    if (opts?.underline) {
      const lineY = block.originY - size * 0.12;
      page.drawLine({
        start: { x: block.originX, y: lineY },
        end: { x: block.originX + width, y: lineY },
        thickness,
        color
      });
    }
    if (opts?.strike) {
      const lineY = block.originY + size * 0.3;
      page.drawLine({
        start: { x: block.originX, y: lineY },
        end: { x: block.originX + width, y: lineY },
        thickness,
        color
      });
    }
  }

  return doc.save();
}
