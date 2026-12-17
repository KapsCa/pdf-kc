import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { getPageContentDebug } from '@shared/pdf/content';
import { listTextRuns, replaceTextRun } from '@shared/pdf/edittext';

async function makeTextPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([500, 700]);
  page.drawText('SECRET', { x: 50, y: 600, size: 12, font });
  page.drawText('PUBLIC', { x: 50, y: 500, size: 12, font });
  return doc.save();
}

describe('edittext', () => {
  it('lists text runs in content order with origin, size and page-space rect', async () => {
    const data = await makeTextPdf();
    const runs = await listTextRuns(data, 0);
    expect(runs).toHaveLength(2);
    expect(runs.map((r) => r.text)).toEqual(['SECRET', 'PUBLIC']);
    expect(runs.map((r) => r.index)).toEqual([0, 1]);

    const secret = runs[0];
    expect(secret.page).toBe(0);
    expect(secret.x).toBeCloseTo(50, 0);
    expect(secret.baselineY).toBeCloseTo(600, 0);
    expect(secret.fontSize).toBeCloseTo(12, 0);
    expect(secret.width).toBeGreaterThan(0);
    expect(secret.rect.x).toBeLessThanOrEqual(60);
    expect(secret.rect.y).toBeGreaterThanOrEqual(700 - 600 - 30);
    expect(secret.rect.y).toBeLessThanOrEqual(700 - 600 + 5);

    const pub = runs[1];
    expect(pub.baselineY).toBeCloseTo(500, 0);
    expect(pub.rect.x).toBeLessThanOrEqual(60);
  });

  it('replaces a text run with new text and removes the old text from the stream', async () => {
    const data = await makeTextPdf();
    const out = await replaceTextRun(data, 0, 0, 'NUEVO');
    const doc = await PDFDocument.load(out, { ignoreEncryption: true, updateMetadata: false });
    expect(doc.getPageCount()).toBe(1);

    const debug = await getPageContentDebug(out, 0);
    expect(debug).not.toContain('SECRET');
    expect(debug).toContain('NUEVO');
    expect(debug).toContain('PUBLIC');

    const runs = await listTextRuns(out, 0);
    expect(runs.some((r) => r.text.includes('NUEVO'))).toBe(true);
  });

  it('deletes a text run when the replacement is empty', async () => {
    const data = await makeTextPdf();
    const out = await replaceTextRun(data, 0, 1, '');
    const debug = await getPageContentDebug(out, 0);
    expect(debug).not.toContain('PUBLIC');
    expect(debug).toContain('SECRET');
  });

  it('returns the original bytes when runIndex is out of range', async () => {
    const data = await makeTextPdf();
    const out = await replaceTextRun(data, 0, 99, 'NOPE');
    expect(out).toEqual(data);
    const doc = await PDFDocument.load(out, { ignoreEncryption: true, updateMetadata: false });
    expect(doc.getPageCount()).toBe(1);
    const debug = await getPageContentDebug(out, 0);
    expect(debug).toContain('SECRET');
    expect(debug).toContain('PUBLIC');
  });
});
