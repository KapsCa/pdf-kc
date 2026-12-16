import {
  PDFButton,
  PDFCheckBox,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField
} from 'pdf-lib';
import type { FormFieldInfo } from '../types';
import { loadPdf } from './pageops';

export async function listFormFields(data: Uint8Array): Promise<FormFieldInfo[]> {
  const doc = await loadPdf(data);
  let fields: ReturnType<typeof doc.getForm>['getFields'] extends () => infer R ? R : never;
  try {
    fields = doc.getForm().getFields();
  } catch {
    return [];
  }
  const out: FormFieldInfo[] = [];
  for (const f of fields) {
    const name = f.getName();
    let readOnly = false;
    try {
      readOnly = f.isReadOnly();
    } catch {
      readOnly = false;
    }
    try {
      if (f instanceof PDFTextField) {
        out.push({ name, type: 'text', value: f.getText() ?? '', readOnly });
      } else if (f instanceof PDFCheckBox) {
        out.push({ name, type: 'checkbox', value: f.isChecked(), readOnly });
      } else if (f instanceof PDFDropdown) {
        out.push({
          name,
          type: 'dropdown',
          value: f.getSelected()[0] ?? '',
          options: f.getOptions().map((o) => ({ value: o, label: o })),
          readOnly
        });
      } else if (f instanceof PDFRadioGroup) {
        out.push({
          name,
          type: 'radio',
          value: f.getSelected() ?? '',
          options: f.getOptions().map((o) => ({ value: o, label: o })),
          readOnly
        });
      } else if (f instanceof PDFOptionList) {
        out.push({
          name,
          type: 'optionlist',
          value: f.getSelected()[0] ?? '',
          options: f.getOptions().map((o) => ({ value: o, label: o })),
          readOnly
        });
      } else if (f instanceof PDFButton) {
        out.push({ name, type: 'button', value: '', readOnly: true });
      } else {
        out.push({ name, type: 'unsupported', value: '', readOnly: true });
      }
    } catch {
      out.push({ name, type: 'unsupported', value: '', readOnly: true });
    }
  }
  return out;
}

/**
 * Fill AcroForm fields with the given values. When `flatten` is true the field
 * appearances are baked into page content and the form is removed.
 */
export async function fillFormFields(
  data: Uint8Array,
  values: Record<string, string | boolean>,
  flatten = false
): Promise<Uint8Array> {
  const doc = await loadPdf(data);
  let form;
  try {
    form = doc.getForm();
  } catch {
    return data.slice();
  }
  for (const f of form.getFields()) {
    const name = f.getName();
    if (!(name in values)) continue;
    const v = values[name];
    try {
      if (f instanceof PDFTextField) {
        f.setText(typeof v === 'string' ? v : v ? 'X' : '');
      } else if (f instanceof PDFCheckBox) {
        if (v === true || v === 'true' || v === 'on') f.check();
        else f.uncheck();
      } else if (f instanceof PDFDropdown || f instanceof PDFRadioGroup || f instanceof PDFOptionList) {
        const s = typeof v === 'string' ? v.trim() : '';
        if (s) f.select(s);
      }
    } catch {
      // Unknown option or malformed field value: keep the field unchanged.
    }
  }
  if (flatten) {
    try {
      form.flatten({ updateFieldAppearances: true });
    } catch {
      // Some forms contain unsupported widgets; fall back to saving the filled values.
    }
  }
  return doc.save({ updateFieldAppearances: true });
}
