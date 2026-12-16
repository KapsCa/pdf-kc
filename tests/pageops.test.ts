import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  deletePages,
  extractPages,
  insertPages,
  mergePdfs,
  reorderPages,
  rotatePages,
  setMetadata,
  splitEachPage
} from '@shared/pdf/pageops';

/** Build a PDF where page width encodes its label: page i has width 300 + i. */
async function makePdf(count: number, offset = 0): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < count; i++) {
    doc.addPage([300 + offset + i, 400]);
  }
  return doc.save();
}

function widths(doc: PDFDocument): number[] {
  return doc.getPages().map((p) => Math.round(p.getWidth()));
}

function rotations(doc: PDFDocument): number[] {
  return doc.getPages().map((p) => p.getRotation().angle);
}

describe('pageops', () => {
  it('reorderPages rearranges pages in the given order', async () => {
    const input = await makePdf(4); // widths 300,301,302,303
    const out = await PDFDocument.load(await reorderPages(input, [2, 0, 3, 1]));
    expect(widths(out)).toEqual([302, 300, 303, 301]);
  });

  it('deletePages removes the listed pages', async () => {
    const input = await makePdf(4);
    const out = await PDFDocument.load(await deletePages(input, [1, 3]));
    expect(widths(out)).toEqual([300, 302]);
  });

  it('rotatePages adds a delta to each page rotation', async () => {
    const input = await makePdf(3);
    const once = await rotatePages(input, [{ index: 1, delta: 90 }]);
    const twice = await rotatePages(once, [{ index: 1, delta: 180 }, { index: 0, delta: 270 }]);
    const out = await PDFDocument.load(twice);
    expect(rotations(out)).toEqual([270, 270, 0]);
  });

  it('insertPages inserts the source pages at the given index', async () => {
    const base = await makePdf(3); // 300,301,302
    const extra = await makePdf(2, 50); // 350,351
    const out = await PDFDocument.load(await insertPages(base, extra, 1));
    expect(widths(out)).toEqual([300, 350, 351, 301, 302]);
  });

  it('extractPages returns only the requested pages in order', async () => {
    const input = await makePdf(5);
    const out = await PDFDocument.load(await extractPages(input, [4, 0]));
    expect(widths(out)).toEqual([304, 300]);
  });

  it('splitEachPage returns one single-page PDF per page', async () => {
    const input = await makePdf(3);
    const parts = await splitEachPage(input);
    expect(parts.map((p) => p.start)).toEqual([0, 1, 2]);
    for (let i = 0; i < parts.length; i++) {
      const doc = await PDFDocument.load(parts[i].data);
      expect(widths(doc)).toEqual([300 + i]);
    }
  });

  it('mergePdfs concatenates documents in order', async () => {
    const a = await makePdf(2);
    const b = await makePdf(1, 50);
    const out = await PDFDocument.load(await mergePdfs([a, b]));
    expect(widths(out)).toEqual([300, 301, 350]);
  });

  it('setMetadata writes document info and clears unset fields', async () => {
    const input = await makePdf(1);
    const out = await PDFDocument.load(
      await setMetadata(input, {
        title: 'Informe KC',
        author: 'Equipo',
        subject: 'Resumen',
        keywords: 'pdf, editor',
        creator: 'PDF-KC'
      })
    );
    expect(out.getTitle()).toBe('Informe KC');
    expect(out.getAuthor()).toBe('Equipo');
    expect(out.getSubject()).toBe('Resumen');
    expect(out.getKeywords()).toBe('pdf editor');
    expect(out.getCreator()).toBe('PDF-KC');
  });
});
