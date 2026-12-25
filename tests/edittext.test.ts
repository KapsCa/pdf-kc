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

async function makeStyledPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const oblique = await doc.embedFont(StandardFonts.HelveticaOblique);
  const page = doc.addPage([500, 700]);
  page.drawText('REGULAR', { x: 50, y: 600, size: 12, font: regular });
  page.drawText('BOLD', { x: 50, y: 550, size: 12, font: bold });
  page.drawText('ITALIC', { x: 50, y: 500, size: 12, font: oblique });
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

  it('detects bold and italic from the font resource BaseFont', async () => {
    const data = await makeStyledPdf();
    const runs = await listTextRuns(data, 0);
    const byText = new Map(runs.map((r) => [r.text, r]));
    expect(byText.get('REGULAR')).toMatchObject({ bold: false, italic: false });
    expect(byText.get('BOLD')).toMatchObject({ bold: true, italic: false });
    expect(byText.get('ITALIC')).toMatchObject({ bold: false, italic: true });
  });

  it('preserves the original bold style when replacing without formatting opts', async () => {
    const data = await makeStyledPdf();
    const before = await listTextRuns(data, 0);
    const boldRun = before.find((r) => r.text === 'BOLD');
    expect(boldRun).toBeTruthy();
    const out = await replaceTextRun(data, 0, boldRun!.index, 'NUEVO');
    const after = await listTextRuns(out, 0);
    const replacement = after.find((r) => r.text.includes('NUEVO'));
    expect(replacement).toBeTruthy();
    expect(replacement!.bold).toBe(true);
    expect(replacement!.italic).toBe(false);
  });

  it('applies explicit bold/italic formatting opts', async () => {
    const data = await makeStyledPdf();
    const before = await listTextRuns(data, 0);
    const regularRun = before.find((r) => r.text === 'REGULAR');
    const boldRun = before.find((r) => r.text === 'BOLD');

    const madeBoldItalic = await replaceTextRun(data, 0, regularRun!.index, 'NUEVO', {
      bold: true,
      italic: true
    });
    const afterBI = await listTextRuns(madeBoldItalic, 0);
    const bi = afterBI.find((r) => r.text.includes('NUEVO'));
    expect(bi).toBeTruthy();
    expect(bi!.bold).toBe(true);
    expect(bi!.italic).toBe(true);

    const cleared = await replaceTextRun(data, 0, boldRun!.index, 'NUEVO', {
      bold: false,
      italic: false
    });
    const afterPlain = await listTextRuns(cleared, 0);
    const plain = afterPlain.find((r) => r.text.includes('NUEVO'));
    expect(plain).toBeTruthy();
    expect(plain!.bold).toBe(false);
    expect(plain!.italic).toBe(false);
  });

  it('draws underline and strike lines in addition to the replacement text', async () => {
    const data = await makeTextPdf();
    const plain = await replaceTextRun(data, 0, 0, 'NUEVO');
    const underlined = await replaceTextRun(data, 0, 0, 'NUEVO', { underline: true });
    const struck = await replaceTextRun(data, 0, 0, 'NUEVO', { strike: true });

    const plainLen = (await getPageContentDebug(plain, 0)).length;
    const underlineLen = (await getPageContentDebug(underlined, 0)).length;
    const strikeLen = (await getPageContentDebug(struck, 0)).length;
    expect(underlineLen).toBeGreaterThan(plainLen);
    expect(strikeLen).toBeGreaterThan(plainLen);

    for (const out of [underlined, struck]) {
      const doc = await PDFDocument.load(out, { ignoreEncryption: true, updateMetadata: false });
      expect(doc.getPageCount()).toBe(1);
    }
  });
});
