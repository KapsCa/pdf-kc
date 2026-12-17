import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { getPageContentDebug, replacePageContent } from '@shared/pdf/content';

async function makeTextPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p0 = doc.addPage([500, 700]);
  p0.drawText('HELLO CONTENT', { x: 50, y: 600, size: 12, font });
  doc.addPage([500, 700]);
  return doc.save();
}

describe('content stream helpers', () => {
  it('reads decoded page content and decodes hex/literal strings for debug output', async () => {
    const data = await makeTextPdf();
    const debug0 = await getPageContentDebug(data, 0);
    expect(debug0).toContain('HELLO CONTENT');
    const debug1 = await getPageContentDebug(data, 1);
    expect(debug1).not.toContain('HELLO CONTENT');
  });

  it('replaces the page content with a single loadable replacement stream', async () => {
    const data = await makeTextPdf();
    const replacement = new TextEncoder().encode(
      'BT /F1 12 Tf 10 20 Td (REPLACED TEXT) Tj ET'
    );
    const out = await replacePageContent(data, 0, replacement);

    const doc = await PDFDocument.load(out, { ignoreEncryption: true, updateMetadata: false });
    expect(doc.getPageCount()).toBe(2);
    expect(Math.round(doc.getPage(0).getWidth())).toBe(500);
    expect(Math.round(doc.getPage(0).getHeight())).toBe(700);
    expect(Math.round(doc.getPage(1).getWidth())).toBe(500);
    expect(Math.round(doc.getPage(1).getHeight())).toBe(700);

    const debug = await getPageContentDebug(out, 0);
    expect(debug).toContain('REPLACED TEXT');
    expect(debug).not.toContain('HELLO CONTENT');
    expect(await getPageContentDebug(out, 1)).not.toContain('HELLO CONTENT');
  });
});
