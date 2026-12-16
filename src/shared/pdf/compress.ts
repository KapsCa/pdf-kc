import { loadPdf } from './pageops';

/**
 * Lossless structural optimization: re-save the document with object streams
 * enabled, which deduplicates shared objects and usually shrinks the file.
 */
export async function optimizePdf(data: Uint8Array): Promise<Uint8Array> {
  const doc = await loadPdf(data);
  return doc.save({ useObjectStreams: true });
}
