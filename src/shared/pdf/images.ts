import { PDFDocument } from 'pdf-lib';

export interface ImageInput {
  bytes: Uint8Array;
  type: 'png' | 'jpeg';
}

/** Build a PDF with one page per image, sized from its pixel dimensions. */
export async function imagesToPdf(images: ImageInput[], opts?: { dpi?: number }): Promise<Uint8Array> {
  if (images.length === 0) throw new Error('No hay imágenes para convertir');
  const doc = await PDFDocument.create();
  const dpi = opts?.dpi ?? 96;
  const scale = 72 / dpi;
  for (const img of images) {
    const embedded = img.type === 'png' ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes);
    const w = Math.max(1, embedded.width * scale);
    const h = Math.max(1, embedded.height * scale);
    const page = doc.addPage([w, h]);
    page.drawImage(embedded, { x: 0, y: 0, width: w, height: h });
  }
  return doc.save();
}
