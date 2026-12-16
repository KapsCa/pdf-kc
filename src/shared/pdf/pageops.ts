import { PDFDocument, degrees } from 'pdf-lib';
import type { Metadata } from '../types';

export const LOAD_OPTIONS = { ignoreEncryption: true, updateMetadata: false } as const;

export async function loadPdf(data: Uint8Array): Promise<PDFDocument> {
  return PDFDocument.load(data, LOAD_OPTIONS);
}

/** Copy the metadata of a source document into a freshly rebuilt destination. */
function copyInfo(src: PDFDocument, dest: PDFDocument): void {
  try {
    const title = src.getTitle();
    if (title) dest.setTitle(title);
    const author = src.getAuthor();
    if (author) dest.setAuthor(author);
    const subject = src.getSubject();
    if (subject) dest.setSubject(subject);
    const keywords = src.getKeywords();
    if (keywords) dest.setKeywords(keywords.split(',').map((k) => k.trim()).filter(Boolean));
    const creator = src.getCreator();
    if (creator) dest.setCreator(creator);
  } catch {
    // Malformed info dictionary: drop metadata instead of failing the page operation.
  }
}

/** Rebuild a document from a list of pages, optionally inserting pages from another document. */
async function rebuild(
  data: Uint8Array,
  plan: Array<{ kind: 'own'; index: number } | { kind: 'src'; index: number }>,
  source?: Uint8Array
): Promise<Uint8Array> {
  const src = await loadPdf(data);
  const dest = await PDFDocument.create();
  copyInfo(src, dest);
  const ownIndices = plan.filter((p) => p.kind === 'own').map((p) => p.index);
  const ownPages = ownIndices.length ? await dest.copyPages(src, ownIndices) : [];
  const srcPages = source
    ? await (async () => {
        const s = await loadPdf(source);
        const ins = plan.filter((p) => p.kind === 'src').map((p) => p.index);
        return ins.length ? await dest.copyPages(s, ins) : [];
      })()
    : [];
  let oi = 0;
  let si = 0;
  for (const step of plan) {
    dest.addPage(step.kind === 'own' ? ownPages[oi++] : srcPages[si++]);
  }
  return dest.save();
}

export async function reorderPages(data: Uint8Array, order: number[]): Promise<Uint8Array> {
  return rebuild(data, order.map((index) => ({ kind: 'own', index })));
}

export async function deletePages(data: Uint8Array, indices: number[]): Promise<Uint8Array> {
  const src = await loadPdf(data);
  const remove = new Set(indices);
  const plan: Array<{ kind: 'own'; index: number }> = [];
  for (let i = 0; i < src.getPageCount(); i++) {
    if (!remove.has(i)) plan.push({ kind: 'own', index: i });
  }
  return rebuild(data, plan);
}

export async function rotatePages(
  data: Uint8Array,
  rotations: Array<{ index: number; delta: number }>
): Promise<Uint8Array> {
  const doc = await loadPdf(data);
  const pages = doc.getPages();
  for (const { index, delta } of rotations) {
    const page = pages[index];
    if (!page) continue;
    const next = (((page.getRotation().angle + delta) % 360) + 360) % 360;
    page.setRotation(degrees(next));
  }
  return doc.save();
}

export async function insertPages(
  data: Uint8Array,
  source: Uint8Array,
  atIndex: number
): Promise<Uint8Array> {
  const src = await loadPdf(data);
  const extra = await loadPdf(source);
  const count = src.getPageCount();
  const at = Math.max(0, Math.min(count, atIndex));
  const plan: Array<{ kind: 'own' | 'src'; index: number }> = [];
  for (let i = 0; i < at; i++) plan.push({ kind: 'own', index: i });
  for (let i = 0; i < extra.getPageCount(); i++) plan.push({ kind: 'src', index: i });
  for (let i = at; i < count; i++) plan.push({ kind: 'own', index: i });
  return rebuild(data, plan, source);
}

export async function extractPages(data: Uint8Array, indices: number[]): Promise<Uint8Array> {
  return rebuild(data, indices.map((index) => ({ kind: 'own', index })));
}

export async function splitEachPage(data: Uint8Array): Promise<Array<{ start: number; data: Uint8Array }>> {
  const src = await loadPdf(data);
  const count = src.getPageCount();
  const parts: Array<{ start: number; data: Uint8Array }> = [];
  for (let i = 0; i < count; i++) {
    const single = await rebuild(data, [{ kind: 'own', index: i }]);
    parts.push({ start: i, data: single });
  }
  return parts;
}

export async function mergePdfs(datas: Uint8Array[]): Promise<Uint8Array> {
  const dest = await PDFDocument.create();
  let first = true;
  for (const data of datas) {
    const src = await loadPdf(data);
    if (first) {
      copyInfo(src, dest);
      first = false;
    }
    const indices = Array.from({ length: src.getPageCount() }, (_, i) => i);
    const pages = await dest.copyPages(src, indices);
    for (const page of pages) dest.addPage(page);
  }
  return dest.save();
}

export async function setMetadata(data: Uint8Array, meta: Metadata): Promise<Uint8Array> {
  const doc = await loadPdf(data);
  doc.setTitle(meta.title ?? '');
  doc.setAuthor(meta.author ?? '');
  doc.setSubject(meta.subject ?? '');
  doc.setKeywords(
    (meta.keywords ?? '')
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean)
  );
  doc.setCreator(meta.creator ?? 'PDF-KC');
  doc.setProducer(meta.producer ?? 'PDF-KC');
  return doc.save();
}

export async function readMetadata(data: Uint8Array): Promise<Metadata> {
  const doc = await loadPdf(data);
  return {
    title: doc.getTitle() ?? '',
    author: doc.getAuthor() ?? '',
    subject: doc.getSubject() ?? '',
    keywords: (doc.getKeywords() ?? ''),
    creator: doc.getCreator() ?? '',
    producer: doc.getProducer() ?? ''
  };
}
