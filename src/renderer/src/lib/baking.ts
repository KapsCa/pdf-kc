import type { Annot } from '@shared/types';
import { bakeAnnotations } from '@shared/pdf/annotations';
import { applyRedactions } from '@shared/pdf/redaction';

/**
 * Produce the final PDF bytes for the current working document:
 * 1. true redaction first (permanently remove text/images under redaction areas
 *    and wipe metadata) when the document has redaction annotations;
 * 2. bake every annotation (drawings, text, notes, ink, shapes, images, and the
 *    black redaction boxes) into the page content.
 */
export async function bakeDocument(bytes: Uint8Array, annots: Annot[]): Promise<Uint8Array> {
  const areas = annots
    .filter((a) => a.kind === 'redact')
    .map((a) => ({ page: a.page, x: a.x, y: a.y, w: a.w, h: a.h }));
  let data = bytes;
  if (areas.length > 0) data = await applyRedactions(data, areas);
  return bakeAnnotations(data, annots);
}
