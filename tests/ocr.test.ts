import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { addSearchableText, type OcrPageWords } from '@shared/pdf/ocr';

async function blankPdf(pages = 1): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([500, 700]);
  return doc.save();
}

function contentStreamCount(doc: PDFDocument, index: number): number {
  const contents = doc.getPage(index).node.Contents();
  if (!contents) return 0;
  const asArray = (contents as { asArray?: unknown }).asArray;
  return typeof asArray === 'function' ? (contents as unknown as { asArray(): unknown[] }).asArray().length : 1;
}

describe('addSearchableText', () => {
  it('draws an invisible text layer from OCR word boxes and keeps pages', async () => {
    const input = await blankPdf(2);
    const pages: OcrPageWords[] = [
      {
        page: 0,
        imageWidth: 1000,
        imageHeight: 1400,
        words: [
          { text: 'HOLA', x0: 100, y0: 200, x1: 300, y1: 260 },
          { text: 'MUNDO', x0: 320, y0: 200, x1: 520, y1: 260 }
        ]
      }
    ];
    const out = await addSearchableText(input, pages);
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(2);
    expect(contentStreamCount(doc, 0)).toBeGreaterThan(0);
    expect(contentStreamCount(doc, 1)).toBe(0);
  });

  it('ignores pages that do not exist and words with empty text', async () => {
    const input = await blankPdf(1);
    const out = await addSearchableText(input, [
      { page: 5, imageWidth: 100, imageHeight: 100, words: [{ text: 'X', x0: 0, y0: 0, x1: 10, y1: 10 }] },
      { page: 0, imageWidth: 100, imageHeight: 100, words: [{ text: '   ', x0: 0, y0: 0, x1: 10, y1: 10 }] }
    ]);
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(1);
    expect(contentStreamCount(doc, 0)).toBe(0);
  });
});
