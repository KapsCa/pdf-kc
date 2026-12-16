import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { fillFormFields, listFormFields } from '@shared/pdf/forms';

async function formPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 500]);
  const form = doc.getForm();
  const nombre = form.createTextField('nombre');
  nombre.addToPage(page, { x: 40, y: 400, width: 200, height: 24 });
  const acepto = form.createCheckBox('acepto');
  acepto.addToPage(page, { x: 40, y: 360, width: 16, height: 16 });
  const pais = form.createDropdown('pais');
  pais.addOptions(['MX', 'AR']);
  pais.addToPage(page, { x: 40, y: 320, width: 120, height: 22 });
  const plan = form.createRadioGroup('plan');
  plan.addOptionToPage('basico', page, { x: 40, y: 280, width: 16, height: 16 });
  plan.addOptionToPage('pro', page, { x: 80, y: 280, width: 16, height: 16 });
  return doc.save();
}

describe('forms', () => {
  it('lists text, checkbox, dropdown and radio fields with current values', async () => {
    const data = await formPdf();
    const fields = await listFormFields(data);
    const byName = Object.fromEntries(fields.map((f) => [f.name, f]));
    expect(byName.nombre.type).toBe('text');
    expect(byName.nombre.value).toBe('');
    expect(byName.acepto.type).toBe('checkbox');
    expect(byName.acepto.value).toBe(false);
    expect(byName.pais.type).toBe('dropdown');
    expect(byName.pais.options?.map((o) => o.value)).toEqual(['MX', 'AR']);
    expect(byName.plan.type).toBe('radio');
    expect(byName.plan.options?.map((o) => o.value)).toEqual(['basico', 'pro']);
  });

  it('fills values and persists them in the saved PDF', async () => {
    const data = await formPdf();
    const out = await fillFormFields(data, { nombre: 'Ana', acepto: true, pais: 'AR', plan: 'pro' });
    const fields = await listFormFields(out);
    const byName = Object.fromEntries(fields.map((f) => [f.name, f]));
    expect(byName.nombre.value).toBe('Ana');
    expect(byName.acepto.value).toBe(true);
    expect(byName.pais.value).toBe('AR');
    expect(byName.plan.value).toBe('pro');
  });

  it('flattens fields into page content when requested', async () => {
    const data = await formPdf();
    const out = await fillFormFields(data, { nombre: 'Ana', acepto: true }, true);
    const fields = await listFormFields(out);
    expect(fields.length).toBe(0);
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(1);
  });

  it('ignores unknown field names and invalid option values', async () => {
    const data = await formPdf();
    const out = await fillFormFields(data, { noexiste: 'x', pais: 'ZZ' });
    const fields = await listFormFields(out);
    expect(fields.length).toBe(4);
  });
});
