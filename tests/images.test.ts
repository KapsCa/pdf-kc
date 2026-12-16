import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { imagesToPdf } from '@shared/pdf/images';
import { optimizePdf } from '@shared/pdf/compress';

const PNG_1x1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function pngBytes(): Uint8Array {
  return Uint8Array.from(Buffer.from(PNG_1x1, 'base64'));
}

describe('imagesToPdf', () => {
  it('creates one page per image sized from its pixel dimensions at 96 dpi', async () => {
    const out = await imagesToPdf([{ bytes: pngBytes(), type: 'png' }]);
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(1);
    expect(Math.round(doc.getPage(0).getWidth())).toBe(1);
    expect(Math.round(doc.getPage(0).getHeight())).toBe(1);
  });

  it('rejects an empty image list', async () => {
    await expect(imagesToPdf([])).rejects.toThrow();
  });
});

describe('optimizePdf', () => {
  it('re-saves a document preserving pages and sizes', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 400]);
    doc.addPage([310, 400]);
    const input = await doc.save();
    const out = await optimizePdf(input);
    const loaded = await PDFDocument.load(out);
    expect(loaded.getPageCount()).toBe(2);
    expect(Math.round(loaded.getPage(0).getWidth())).toBe(300);
    expect(Math.round(loaded.getPage(1).getWidth())).toBe(310);
  });
});
