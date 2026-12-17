import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFStream,
  decodePDFRawStream
} from 'pdf-lib';
import { loadPdf } from './pageops';

/* -------------------------------------------------------------------------- */
/* Byte/text helpers                                                          */
/* -------------------------------------------------------------------------- */

export function bytesToLatin1(bytes: Uint8Array): string {
  const parts: string[] = [];
  const chunk = 0x4000;
  for (let i = 0; i < bytes.length; i += chunk) {
    parts.push(String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + chunk))));
  }
  return parts.join('');
}

export function latin1ToBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}

/** Decode PDF string bytes into readable text (UTF-16BE BOM or Latin-1). */
export function decodePdfText(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return out;
  }
  return bytesToLatin1(bytes);
}

function isWhitespace(code: number): boolean {
  return code === 0 || code === 9 || code === 10 || code === 12 || code === 13 || code === 32;
}

function isDelimiter(code: number): boolean {
  return (
    code === 0x28 || // (
    code === 0x29 || // )
    code === 0x3c || // <
    code === 0x3e || // >
    code === 0x5b || // [
    code === 0x5d || // ]
    code === 0x7b || // {
    code === 0x7d || // }
    code === 0x2f || // /
    code === 0x25 // %
  );
}

function isHexDigit(code: number): boolean {
  return (
    (code >= 0x30 && code <= 0x39) ||
    (code >= 0x41 && code <= 0x46) ||
    (code >= 0x61 && code <= 0x66)
  );
}

const NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

/* -------------------------------------------------------------------------- */
/* Content stream tokenizer                                                   */
/* -------------------------------------------------------------------------- */

export interface ContentToken {
  kind:
    | 'number'
    | 'name'
    | 'string'
    | 'operator'
    | 'arrayStart'
    | 'arrayEnd'
    | 'dictStart'
    | 'dictEnd'
    | 'bool'
    | 'null'
    | 'inlineImage';
  raw: string;
  start: number;
  end: number;
  value?: number;
  name?: string;
  bytes?: Uint8Array;
  text?: string;
}

function parseLiteralString(
  src: string,
  start: number
): { end: number; bytes: Uint8Array } {
  let i = start + 1;
  let depth = 1;
  const bytes: number[] = [];
  const n = src.length;
  while (i < n) {
    const ch = src.charCodeAt(i);
    if (ch === 0x5c) {
      // backslash escape
      i++;
      if (i >= n) break;
      const e = src.charCodeAt(i);
      if (e === 0x6e) {
        bytes.push(10);
        i++;
      } else if (e === 0x72) {
        bytes.push(13);
        i++;
      } else if (e === 0x74) {
        bytes.push(9);
        i++;
      } else if (e === 0x62) {
        bytes.push(8);
        i++;
      } else if (e === 0x66) {
        bytes.push(12);
        i++;
      } else if (e === 0x28 || e === 0x29 || e === 0x5c) {
        bytes.push(e);
        i++;
      } else if (e === 0x0d) {
        i++;
        if (i < n && src.charCodeAt(i) === 0x0a) i++;
      } else if (e === 0x0a) {
        i++;
      } else if (e >= 0x30 && e <= 0x37) {
        let oct = '';
        let count = 0;
        while (i < n && count < 3) {
          const d = src.charCodeAt(i);
          if (d >= 0x30 && d <= 0x37) {
            oct += src[i];
            i++;
            count++;
          } else {
            break;
          }
        }
        bytes.push(parseInt(oct, 8) & 0xff);
      } else {
        bytes.push(e & 0xff);
        i++;
      }
      continue;
    }
    if (ch === 0x28) {
      depth++;
      bytes.push(0x28);
      i++;
      continue;
    }
    if (ch === 0x29) {
      depth--;
      i++;
      if (depth === 0) break;
      bytes.push(0x29);
      continue;
    }
    if (ch === 0x0d) {
      if (i + 1 < n && src.charCodeAt(i + 1) === 0x0a) i++;
      bytes.push(0x0a);
      i++;
      continue;
    }
    bytes.push(ch & 0xff);
    i++;
  }
  return { end: i, bytes: Uint8Array.from(bytes) };
}

function parseInlineImage(src: string, start: number, afterBi: number): { end: number } {
  const n = src.length;
  let i = afterBi;
  let dataStart = -1;
  while (i < n) {
    const ch = src.charCodeAt(i);
    if (isWhitespace(ch)) {
      i++;
      continue;
    }
    if (ch === 0x25) {
      i++;
      while (i < n && src.charCodeAt(i) !== 0x0a && src.charCodeAt(i) !== 0x0d) i++;
      continue;
    }
    let j = i;
    while (j < n) {
      const c = src.charCodeAt(j);
      if (isWhitespace(c) || isDelimiter(c)) break;
      j++;
    }
    if (j === i) {
      i++;
      continue;
    }
    const tok = src.slice(i, j);
    i = j;
    if (tok === 'ID') {
      dataStart = i;
      break;
    }
  }
  if (dataStart < 0) return { end: Math.min(n, afterBi) };

  // ID is followed by a single whitespace byte (CRLF counts as one).
  if (dataStart < n) {
    const c = src.charCodeAt(dataStart);
    if (c === 0x0d && dataStart + 1 < n && src.charCodeAt(dataStart + 1) === 0x0a) {
      dataStart += 2;
    } else if (isWhitespace(c)) {
      dataStart += 1;
    }
  }

  // Inline image data ends at whitespace + EI followed by whitespace/EOF/delimiter.
  const re = /(?:^|[\s])EI(?=[\s]|$)/g;
  re.lastIndex = dataStart;
  const m = re.exec(src);
  if (m) return { end: m.index + m[0].length };
  return { end: n };
}

export function tokenizeContent(src: string): ContentToken[] {
  const tokens: ContentToken[] = [];
  const n = src.length;
  let i = 0;
  while (i < n) {
    const ch = src.charCodeAt(i);
    if (isWhitespace(ch)) {
      i++;
      continue;
    }
    if (ch === 0x25) {
      // comment
      i++;
      while (i < n && src.charCodeAt(i) !== 0x0a && src.charCodeAt(i) !== 0x0d) i++;
      continue;
    }
    const start = i;

    if (ch === 0x28) {
      const { end, bytes } = parseLiteralString(src, start);
      tokens.push({
        kind: 'string',
        raw: src.slice(start, end),
        start,
        end,
        bytes,
        text: decodePdfText(bytes)
      });
      i = end;
      continue;
    }

    if (ch === 0x3c) {
      if (src.charCodeAt(i + 1) === 0x3c) {
        tokens.push({ kind: 'dictStart', raw: '<<', start, end: i + 2 });
        i += 2;
        continue;
      }
      let j = i + 1;
      let hex = '';
      while (j < n && src.charCodeAt(j) !== 0x3e) {
        const c = src.charCodeAt(j);
        if (isHexDigit(c)) hex += src[j];
        j++;
      }
      if (j < n && src.charCodeAt(j) === 0x3e) j++;
      const bytesArr: number[] = [];
      for (let k = 0; k < hex.length; k += 2) {
        const hi = parseInt(hex[k], 16);
        const lo = k + 1 < hex.length ? parseInt(hex[k + 1], 16) : 0;
        bytesArr.push(((hi << 4) | lo) & 0xff);
      }
      const bytes = Uint8Array.from(bytesArr);
      tokens.push({
        kind: 'string',
        raw: src.slice(start, j),
        start,
        end: j,
        bytes,
        text: decodePdfText(bytes)
      });
      i = j;
      continue;
    }

    if (ch === 0x3e) {
      if (src.charCodeAt(i + 1) === 0x3e) {
        tokens.push({ kind: 'dictEnd', raw: '>>', start, end: i + 2 });
        i += 2;
      } else {
        tokens.push({ kind: 'operator', raw: '>', start, end: i + 1 });
        i++;
      }
      continue;
    }

    if (ch === 0x5b) {
      tokens.push({ kind: 'arrayStart', raw: '[', start, end: i + 1 });
      i++;
      continue;
    }
    if (ch === 0x5d) {
      tokens.push({ kind: 'arrayEnd', raw: ']', start, end: i + 1 });
      i++;
      continue;
    }

    if (ch === 0x2f) {
      let j = i + 1;
      let name = '';
      while (j < n) {
        const c = src.charCodeAt(j);
        if (isWhitespace(c) || isDelimiter(c)) break;
        if (
          c === 0x23 &&
          j + 2 < n &&
          isHexDigit(src.charCodeAt(j + 1)) &&
          isHexDigit(src.charCodeAt(j + 2))
        ) {
          name += String.fromCharCode(parseInt(src.slice(j + 1, j + 3), 16));
          j += 3;
        } else {
          name += src[j];
          j++;
        }
      }
      tokens.push({ kind: 'name', raw: src.slice(start, j), start, end: j, name });
      i = j;
      continue;
    }

    if (ch === 0x7b || ch === 0x7d) {
      tokens.push({ kind: 'operator', raw: src[start], start, end: i + 1 });
      i++;
      continue;
    }

    let j = i;
    while (j < n) {
      const c = src.charCodeAt(j);
      if (isWhitespace(c) || isDelimiter(c)) break;
      j++;
    }
    if (j === i) {
      i++;
      continue;
    }
    const raw = src.slice(i, j);
    if (NUMBER_RE.test(raw)) {
      tokens.push({ kind: 'number', raw, start, end: j, value: parseFloat(raw) });
      i = j;
      continue;
    }
    if (raw === 'true' || raw === 'false') {
      tokens.push({ kind: 'bool', raw, start, end: j });
      i = j;
      continue;
    }
    if (raw === 'null') {
      tokens.push({ kind: 'null', raw, start, end: j });
      i = j;
      continue;
    }
    if (raw === 'BI') {
      const inline = parseInlineImage(src, start, j);
      tokens.push({
        kind: 'inlineImage',
        raw: src.slice(start, inline.end),
        start,
        end: inline.end
      });
      i = inline.end;
      continue;
    }
    tokens.push({ kind: 'operator', raw, start, end: j });
    i = j;
  }
  return tokens;
}

/* -------------------------------------------------------------------------- */
/* Content operations                                                         */
/* -------------------------------------------------------------------------- */

export type ContentValue =
  | { type: 'number'; value: number }
  | { type: 'name'; value: string }
  | { type: 'string'; text: string; bytes: Uint8Array }
  | { type: 'array'; items: ContentValue[] }
  | { type: 'bool'; value: boolean }
  | { type: 'null' }
  | { type: 'other' };

export interface ContentOperation {
  op: string;
  operands: ContentValue[];
  start: number;
  end: number;
}

function skipDict(tokens: ContentToken[], start: number): number {
  let depth = 0;
  let i = start;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t.kind === 'dictStart') depth++;
    else if (t.kind === 'dictEnd') {
      depth--;
      i++;
      if (depth <= 0) return i;
      continue;
    }
    i++;
  }
  return i;
}

function parseArray(
  tokens: ContentToken[],
  start: number
): { value: ContentValue; next: number } {
  const items: ContentValue[] = [];
  let i = start + 1;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t.kind === 'arrayEnd') {
      return { value: { type: 'array', items }, next: i + 1 };
    }
    if (t.kind === 'arrayStart') {
      const nested = parseArray(tokens, i);
      items.push(nested.value);
      i = nested.next;
      continue;
    }
    if (t.kind === 'dictStart') {
      items.push({ type: 'other' });
      i = skipDict(tokens, i);
      continue;
    }
    if (t.kind === 'string') {
      items.push({
        type: 'string',
        text: t.text ?? '',
        bytes: t.bytes ?? new Uint8Array()
      });
      i++;
      continue;
    }
    if (t.kind === 'number') {
      items.push({ type: 'number', value: t.value ?? 0 });
      i++;
      continue;
    }
    if (t.kind === 'name') {
      items.push({ type: 'name', value: t.name ?? '' });
      i++;
      continue;
    }
    if (t.kind === 'bool') {
      items.push({ type: 'bool', value: t.raw === 'true' });
      i++;
      continue;
    }
    if (t.kind === 'null') {
      items.push({ type: 'null' });
      i++;
      continue;
    }
    i++;
  }
  return { value: { type: 'array', items }, next: i };
}

export function parseContentOperations(tokens: ContentToken[]): ContentOperation[] {
  const ops: ContentOperation[] = [];
  let operands: ContentValue[] = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t.kind === 'number') {
      operands.push({ type: 'number', value: t.value ?? 0 });
      i++;
    } else if (t.kind === 'name') {
      operands.push({ type: 'name', value: t.name ?? '' });
      i++;
    } else if (t.kind === 'string') {
      operands.push({
        type: 'string',
        text: t.text ?? '',
        bytes: t.bytes ?? new Uint8Array()
      });
      i++;
    } else if (t.kind === 'bool') {
      operands.push({ type: 'bool', value: t.raw === 'true' });
      i++;
    } else if (t.kind === 'null') {
      operands.push({ type: 'null' });
      i++;
    } else if (t.kind === 'arrayStart') {
      const parsed = parseArray(tokens, i);
      operands.push(parsed.value);
      i = parsed.next;
    } else if (t.kind === 'dictStart') {
      operands.push({ type: 'other' });
      i = skipDict(tokens, i);
    } else if (t.kind === 'inlineImage') {
      ops.push({ op: 'BI', operands: [], start: t.start, end: t.end });
      operands = [];
      i++;
    } else if (t.kind === 'operator') {
      ops.push({ op: t.raw, operands, start: t.start, end: t.end });
      operands = [];
      i++;
    } else {
      i++;
    }
  }
  return ops;
}

/* -------------------------------------------------------------------------- */
/* Affine matrix helpers (PDF [a b c d e f])                                  */
/* -------------------------------------------------------------------------- */

export interface Matrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export const IDENTITY_MATRIX: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** Compose transforms so that m2 is applied first, then m1. */
export function composeMatrix(m1: Matrix, m2: Matrix): Matrix {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e,
    f: m1.b * m2.e + m1.d * m2.f + m1.f
  };
}

export function translateMatrix(tx: number, ty: number): Matrix {
  return { a: 1, b: 0, c: 0, d: 1, e: tx, f: ty };
}

export function transformPoint(m: Matrix, x: number, y: number): { x: number; y: number } {
  return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
}

export function transformUnitSquare(m: Matrix): { x: number; y: number; w: number; h: number } {
  const pts = [
    transformPoint(m, 0, 0),
    transformPoint(m, 1, 0),
    transformPoint(m, 0, 1),
    transformPoint(m, 1, 1)
  ];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/* -------------------------------------------------------------------------- */
/* Page content stream read/write                                            */
/* -------------------------------------------------------------------------- */

function decodeStream(stream: PDFStream): string {
  try {
    if (stream instanceof PDFRawStream) {
      return bytesToLatin1(decodePDFRawStream(stream).decode());
    }
    const anyStream = stream as unknown as {
      getUnencodedContents?: () => Uint8Array;
      getContents?: () => Uint8Array;
    };
    if (typeof anyStream.getUnencodedContents === 'function') {
      return bytesToLatin1(anyStream.getUnencodedContents());
    }
    if (typeof anyStream.getContents === 'function') {
      return bytesToLatin1(anyStream.getContents());
    }
  } catch {
    // Unsupported filter; fall through to empty stream.
  }
  return '';
}

/** Decode and concatenate all content streams of a page as a latin1 string. */
export function readPageContent(doc: PDFDocument, pageIndex: number): string {
  const page = doc.getPages()[pageIndex];
  if (!page) return '';
  const contents = page.node.Contents();
  if (!contents) return '';
  const streams: PDFStream[] = [];
  if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) {
      const s = contents.lookup(i);
      if (s instanceof PDFStream) streams.push(s);
    }
  } else if (contents instanceof PDFStream) {
    streams.push(contents);
  }
  return streams.map(decodeStream).filter((s) => s.length > 0).join('\n');
}

/** Replace a page's content streams with a single Flate-compressed stream. */
export function writePageContent(doc: PDFDocument, pageIndex: number, content: Uint8Array): void {
  const page = doc.getPages()[pageIndex];
  if (!page) return;
  const stream = doc.context.flateStream(content);
  const ref = doc.context.register(stream);
  page.node.set(PDFName.of('Contents'), ref);
}

/** Build a readable debug string from decoded page content (strings decoded). */
export function contentToReadable(content: string): string {
  const tokens = tokenizeContent(content);
  let out = '';
  let pos = 0;
  for (const t of tokens) {
    out += content.slice(pos, t.start);
    if (t.kind === 'string') out += t.text ?? '';
    else if (t.kind === 'inlineImage') out += ' ';
    else out += t.raw;
    pos = t.end;
  }
  out += content.slice(pos);
  return out;
}

export async function getPageContentDebug(data: Uint8Array, pageIndex: number): Promise<string> {
  const doc = await loadPdf(data);
  const content = readPageContent(doc, pageIndex);
  return contentToReadable(content);
}

export async function replacePageContent(
  data: Uint8Array,
  pageIndex: number,
  newContent: Uint8Array
): Promise<Uint8Array> {
  const doc = await loadPdf(data);
  if (!doc.getPages()[pageIndex]) return data.slice();
  writePageContent(doc, pageIndex, newContent);
  return doc.save();
}

/** Remove byte/char spans from content, replacing them with a single space. */
export function removeContentSpans(
  content: string,
  spans: Array<{ start: number; end: number }>
): string {
  if (spans.length === 0) return content;
  const sorted = [...spans]
    .map((s) => ({
      start: Math.max(0, Math.min(content.length, s.start)),
      end: Math.max(0, Math.min(content.length, s.end))
    }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);
  let out = '';
  let cursor = 0;
  for (const s of sorted) {
    if (s.end <= cursor) continue;
    const start = Math.max(s.start, cursor);
    out += content.slice(cursor, start);
    out += ' ';
    cursor = s.end;
  }
  out += content.slice(cursor);
  return out;
}

/* -------------------------------------------------------------------------- */
/* Page content analysis (text blocks + image draws)                          */
/* -------------------------------------------------------------------------- */

export interface ContentBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TextBlock {
  /** BT operator span start. */
  start: number;
  /** ET operator span end. */
  end: number;
  text: string;
  /** PDF user-space origin of the first shown text (bottom-left baseline). */
  originX: number;
  originY: number;
  /** Effective font size (Tf size times text/CTM matrix scale). */
  fontSize: number;
  width: number;
  /** PDF user-space bounding box (bottom-left origin). */
  bbox: ContentBox;
}

export interface ImageDraw {
  start: number;
  end: number;
  kind: 'xobject' | 'inline';
  name?: string;
  /** PDF user-space bounding box of the CTM-transformed unit square. */
  bbox: ContentBox;
}

export interface PageContentAnalysis {
  blocks: TextBlock[];
  images: ImageDraw[];
}

interface GState {
  ctm: Matrix;
  fontSize: number;
  leading: number;
  horizScale: number;
  charSpacing: number;
  wordSpacing: number;
}

function cloneGState(s: GState): GState {
  return { ...s, ctm: { ...s.ctm } };
}

function operandNumbers(op: ContentOperation): number[] {
  const nums: number[] = [];
  for (const v of op.operands) if (v.type === 'number') nums.push(v.value);
  return nums;
}

function lastNumber(op: ContentOperation): number | undefined {
  const nums = operandNumbers(op);
  return nums.length ? nums[nums.length - 1] : undefined;
}

function lastString(op: ContentOperation): string | undefined {
  for (let i = op.operands.length - 1; i >= 0; i--) {
    const v = op.operands[i];
    if (v.type === 'string') return v.text;
  }
  return undefined;
}

function matrixFromNumbers(nums: number[]): Matrix | null {
  if (nums.length < 6) return null;
  const six = nums.slice(nums.length - 6);
  return { a: six[0], b: six[1], c: six[2], d: six[3], e: six[4], f: six[5] };
}

function intersectsBox(a: ContentBox, b: ContentBox): boolean {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

export { intersectsBox };

/**
 * Walk a decoded page content stream and collect text blocks (BT..ET) and image
 * draws (image XObject Do operators and inline BI..EI images) with their
 * PDF user-space bounding boxes.
 */
export function analyzePageContent(content: string): PageContentAnalysis {
  const ops = parseContentOperations(tokenizeContent(content));
  const blocks: TextBlock[] = [];
  const images: ImageDraw[] = [];

  let state: GState = {
    ctm: { ...IDENTITY_MATRIX },
    fontSize: 12,
    leading: 0,
    horizScale: 1,
    charSpacing: 0,
    wordSpacing: 0
  };
  const stack: GState[] = [];

  let tm: Matrix = { ...IDENTITY_MATRIX };
  let tlm: Matrix = { ...IDENTITY_MATRIX };

  interface CurrentBlock {
    start: number;
    parts: string[];
    originX: number | null;
    originY: number | null;
    fontSize: number;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    hasBox: boolean;
  }
  let current: CurrentBlock | null = null;

  const nextLine = (): void => {
    tlm = composeMatrix(tlm, translateMatrix(0, -state.leading));
    tm = tlm;
  };

  const showText = (text: string): void => {
    if (!current || text.length === 0) return;
    const trm = composeMatrix(state.ctm, tm);
    const fs = state.fontSize || 12;
    const spaces = (text.match(/ /g) ?? []).length;
    const advance =
      text.length * 0.5 * fs * state.horizScale +
      state.charSpacing * text.length +
      state.wordSpacing * spaces;
    const corners = [
      transformPoint(trm, 0, -0.25 * fs),
      transformPoint(trm, advance, -0.25 * fs),
      transformPoint(trm, 0, 0.85 * fs),
      transformPoint(trm, advance, 0.85 * fs)
    ];
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    if (current.originX === null) {
      const origin = transformPoint(trm, 0, 0);
      current.originX = origin.x;
      current.originY = origin.y;
      current.fontSize = fs * Math.hypot(trm.b, trm.d) || fs;
    }
    current.parts.push(text);
    if (!current.hasBox) {
      current.minX = minX;
      current.minY = minY;
      current.maxX = maxX;
      current.maxY = maxY;
      current.hasBox = true;
    } else {
      current.minX = Math.min(current.minX, minX);
      current.minY = Math.min(current.minY, minY);
      current.maxX = Math.max(current.maxX, maxX);
      current.maxY = Math.max(current.maxY, maxY);
    }

    tm = composeMatrix(tm, translateMatrix(advance, 0));
  };

  const finishBlock = (end: number): void => {
    if (!current) return;
    const text = current.parts.join('');
    if (text.length > 0 && current.hasBox && current.originX !== null && current.originY !== null) {
      blocks.push({
        start: current.start,
        end,
        text,
        originX: current.originX,
        originY: current.originY,
        fontSize: current.fontSize || 1,
        width: Math.max(0, current.maxX - current.minX),
        bbox: {
          x: current.minX,
          y: current.minY,
          w: Math.max(0, current.maxX - current.minX),
          h: Math.max(0, current.maxY - current.minY)
        }
      });
    }
    current = null;
  };

  for (const op of ops) {
    switch (op.op) {
      case 'q':
        stack.push(cloneGState(state));
        break;
      case 'Q':
        if (stack.length > 0) {
          const prev = stack.pop();
          if (prev) state = prev;
        }
        break;
      case 'cm': {
        const m = matrixFromNumbers(operandNumbers(op));
        if (m) state.ctm = composeMatrix(state.ctm, m);
        break;
      }
      case 'BT':
        current = {
          start: op.start,
          parts: [],
          originX: null,
          originY: null,
          fontSize: state.fontSize || 12,
          minX: 0,
          minY: 0,
          maxX: 0,
          maxY: 0,
          hasBox: false
        };
        tm = { ...IDENTITY_MATRIX };
        tlm = { ...IDENTITY_MATRIX };
        break;
      case 'ET':
        finishBlock(op.end);
        break;
      case 'Tm': {
        const m = matrixFromNumbers(operandNumbers(op));
        if (m) {
          tm = m;
          tlm = { ...m };
        }
        break;
      }
      case 'Td':
      case 'TD': {
        const nums = operandNumbers(op);
        if (nums.length >= 2) {
          const tx = nums[nums.length - 2];
          const ty = nums[nums.length - 1];
          if (op.op === 'TD') state.leading = -ty;
          tlm = composeMatrix(tlm, translateMatrix(tx, ty));
          tm = tlm;
        }
        break;
      }
      case 'T*':
        nextLine();
        break;
      case 'TL': {
        const n = lastNumber(op);
        if (n !== undefined) state.leading = n;
        break;
      }
      case 'Tf': {
        const n = lastNumber(op);
        if (n !== undefined) state.fontSize = n;
        break;
      }
      case 'Tz': {
        const n = lastNumber(op);
        if (n !== undefined) state.horizScale = n / 100;
        break;
      }
      case 'Tc': {
        const n = lastNumber(op);
        if (n !== undefined) state.charSpacing = n;
        break;
      }
      case 'Tw': {
        const n = lastNumber(op);
        if (n !== undefined) state.wordSpacing = n;
        break;
      }
      case 'Tj': {
        const s = lastString(op);
        if (s !== undefined) showText(s);
        break;
      }
      case "'": {
        nextLine();
        const s = lastString(op);
        if (s !== undefined) showText(s);
        break;
      }
      case '"': {
        const nums = operandNumbers(op);
        if (nums.length >= 2) {
          state.wordSpacing = nums[nums.length - 2];
          state.charSpacing = nums[nums.length - 1];
        }
        nextLine();
        const s = lastString(op);
        if (s !== undefined) showText(s);
        break;
      }
      case 'TJ': {
        const arr = op.operands.find((v) => v.type === 'array');
        if (arr && arr.type === 'array') {
          for (const item of arr.items) {
            if (item.type === 'string') {
              showText(item.text);
            } else if (item.type === 'number') {
              const fs = state.fontSize || 12;
              const adj = (-item.value / 1000) * fs;
              tm = composeMatrix(tm, translateMatrix(adj, 0));
            }
          }
        }
        break;
      }
      case 'Do': {
        const nameVal = op.operands.find((v) => v.type === 'name');
        if (nameVal && nameVal.type === 'name') {
          images.push({
            start: op.start,
            end: op.end,
            kind: 'xobject',
            name: nameVal.value,
            bbox: transformUnitSquare(state.ctm)
          });
        }
        break;
      }
      case 'BI':
        images.push({
          start: op.start,
          end: op.end,
          kind: 'inline',
          bbox: transformUnitSquare(state.ctm)
        });
        break;
      default:
        break;
    }
  }

  finishBlock(content.length);
  return { blocks, images };
}

/** Resolve whether a named XObject on a page is an image XObject. */
export function isImageXObject(doc: PDFDocument, pageIndex: number, name: string): boolean {
  const page = doc.getPages()[pageIndex];
  if (!page) return false;
  const resources = page.node.Resources();
  if (!resources) return false;
  const xobjects = resources.lookupMaybe(PDFName.of('XObject'), PDFDict);
  if (!xobjects) return false;
  const obj = xobjects.lookup(PDFName.of(name));
  if (!obj) return false;
  let dict: PDFDict | undefined;
  if (obj instanceof PDFDict) dict = obj;
  else if (obj instanceof PDFStream) dict = obj.dict;
  if (!dict) return false;
  const subtype = dict.lookup(PDFName.of('Subtype'));
  return subtype instanceof PDFName && subtype.asString() === '/Image';
}
