import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { bakeAnnotations } from '@shared/pdf/annotations';
import { getPageContentDebug } from '@shared/pdf/content';
import type { Annot } from '@shared/types';

const PNG_1x1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function blankPdf(pages = 1): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([400, 500]);
  return doc.save();
}

function contentCount(doc: PDFDocument, index: number): number {
  const contents = doc.getPage(index).node.Contents();
  if (!contents) return 0;
  return typeof (contents as { asArray?: unknown }).asArray === 'function'
    ? (contents as unknown as { asArray(): unknown[] }).asArray().length
    : 1;
}

describe('bakeAnnotations', () => {
  it('keeps pages and writes drawings with the original bytes unchanged', async () => {
    const input = await blankPdf(2);
    const before = input.slice();
    const annots: Annot[] = [
      {
        id: 'h1',
        page: 0,
        kind: 'highlight',
        rects: [{ x: 50, y: 50, w: 120, h: 14 }],
        color: '#ffe066'
      },
      { id: 't1', page: 0, kind: 'text', x: 40, y: 100, w: 200, text: 'Hola PDF-KC', fontSize: 12, color: '#111111', useBg: true },
      { id: 'n1', page: 1, kind: 'note', x: 20, y: 20, text: 'Nota importante', color: '#ffd43b' },
      { id: 'i1', page: 1, kind: 'ink', paths: [[{ x: 10, y: 10 }, { x: 40, y: 30 }]], color: '#e03131', width: 2 },
      { id: 's1', page: 1, kind: 'shape', shape: 'rect', x: 100, y: 100, w: 80, h: 40, color: '#1971c2', width: 2 },
      { id: 's2', page: 1, kind: 'shape', shape: 'arrow', x: 100, y: 200, w: 60, h: 20, color: '#1971c2', width: 2 },
      { id: 's3', page: 1, kind: 'shape', shape: 'ellipse', x: 200, y: 200, w: 60, h: 30, color: '#2f9e44', width: 1 },
      { id: 'm1', page: 1, kind: 'image', x: 10, y: 300, w: 24, h: 24, dataUrl: PNG_1x1 }
    ];

    const out = await bakeAnnotations(input, annots);
    expect(input).toEqual(before); // input not mutated

    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(2);
    expect(contentCount(doc, 0)).toBeGreaterThan(0);
    expect(contentCount(doc, 1)).toBeGreaterThan(0);
  });

  it('ignores annotations on pages that do not exist and keeps clean documents clean', async () => {
    const input = await blankPdf(1);
    const out = await bakeAnnotations(input, [
      { id: 'x', page: 9, kind: 'text', x: 0, y: 0, w: 50, text: 'fuera', fontSize: 10, color: '#000000', useBg: false }
    ]);
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(1);
    expect(contentCount(doc, 0)).toBe(0);
  });

  it('sanitizes characters outside WinAnsi without throwing', async () => {
    const input = await blankPdf(1);
    const out = await bakeAnnotations(input, [
      { id: 'e', page: 0, kind: 'text', x: 10, y: 10, w: 300, text: 'Años — “ok” 😀', fontSize: 11, color: '#000000', useBg: false },
      { id: 'd', page: 0, kind: 'shape', shape: 'line', x: 10, y: 40, w: -20, h: 30, color: '#000000', width: 1 }
    ]);
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(1);
  });

  it('draws bold/italic/underline/strike text with more content than plain text', async () => {
    const input = await blankPdf(1);
    const base = {
      page: 0,
      kind: 'text' as const,
      x: 20,
      y: 40,
      w: 300,
      text: 'Formato de prueba',
      fontSize: 14,
      color: '#111111',
      useBg: false
    };
    const plain = await bakeAnnotations(input, [{ ...base, id: 'p' }]);
    const styled = await bakeAnnotations(input, [{ ...base, id: 's', bold: true, italic: true }]);
    const fancy = await bakeAnnotations(input, [
      { ...base, id: 'f', bold: true, italic: true, underline: true, strike: true }
    ]);

    const plainDoc = await PDFDocument.load(plain);
    const fancyDoc = await PDFDocument.load(fancy);
    expect(plainDoc.getPageCount()).toBe(1);
    expect(fancyDoc.getPageCount()).toBe(1);

    const plainLen = (await getPageContentDebug(plain, 0)).length;
    const styledLen = (await getPageContentDebug(styled, 0)).length;
    const fancyLen = (await getPageContentDebug(fancy, 0)).length;
    expect(fancyLen).toBeGreaterThan(plainLen);
    expect(fancyLen).toBeGreaterThan(styledLen);

    const unicode = await bakeAnnotations(input, [
      {
        ...base,
        id: 'u',
        text: 'Años — “ok” 😀',
        bold: true,
        italic: true,
        underline: true,
        strike: true
      }
    ]);
    const unicodeDoc = await PDFDocument.load(unicode);
    expect(unicodeDoc.getPageCount()).toBe(1);
  });
});
