import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { getPageContentDebug } from '@shared/pdf/content';
import { applyRedactions } from '@shared/pdf/redaction';

const PNG_1x1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function makeSecretPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('Secret');
  doc.setAuthor('Someone');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([500, 700]);
  page.drawText('SECRET', { x: 50, y: 600, size: 12, font });
  page.drawText('PUBLIC', { x: 50, y: 500, size: 12, font });
  return doc.save();
}

describe('applyRedactions', () => {
  it('removes intersecting text, wipes metadata and keeps the rest of the page', async () => {
    const input = await makeSecretPdf();
    const area = { page: 0, x: 40, y: 700 - 600 - 25, w: 150, h: 45 };
    const out = await applyRedactions(input, [area]);

    const doc = await PDFDocument.load(out, { ignoreEncryption: true, updateMetadata: false });
    expect(doc.getPageCount()).toBe(1);
    expect(Math.round(doc.getPage(0).getWidth())).toBe(500);
    expect(Math.round(doc.getPage(0).getHeight())).toBe(700);
    expect(doc.getTitle() ?? '').toBe('');
    expect(doc.getAuthor() ?? '').toBe('');
    expect(doc.getSubject() ?? '').toBe('');
    expect(doc.getCreator() ?? '').toBe('');
    expect(doc.getProducer() ?? '').toBe('');

    const debug = await getPageContentDebug(out, 0);
    expect(debug).not.toContain('SECRET');
    expect(debug).toContain('PUBLIC');
  });

  it('leaves content intact when the redaction area intersects no content', async () => {
    const input = await makeSecretPdf();
    const out = await applyRedactions(input, [{ page: 0, x: 300, y: 300, w: 60, h: 60 }]);
    const debug = await getPageContentDebug(out, 0);
    expect(debug).toContain('SECRET');
    expect(debug).toContain('PUBLIC');
  });

  it('removes an image XObject draw operator under a redaction area', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 700]);
    const png = Uint8Array.from(atob(PNG_1x1.split(',')[1]), (c) => c.charCodeAt(0));
    const image = await doc.embedPng(png);
    page.drawImage(image, { x: 100, y: 100, width: 50, height: 50 });
    const input = await doc.save();

    const before = await getPageContentDebug(input, 0);
    expect(before).toMatch(/\bDo\b/);

    // Image occupies PDF user space x 100..150, y 100..150 => top-left y 550..600.
    const out = await applyRedactions(input, [{ page: 0, x: 90, y: 540, w: 70, h: 70 }]);
    const loaded = await PDFDocument.load(out, { ignoreEncryption: true, updateMetadata: false });
    expect(loaded.getPageCount()).toBe(1);

    const after = await getPageContentDebug(out, 0);
    expect(after).not.toMatch(/\bDo\b/);
  });
});
