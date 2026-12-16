import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import 'pdfjs-dist/web/pdf_viewer.css';
import type { PageMeta } from '../store';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export { pdfjsLib };

export function assetUrl(dir: string): string {
  // Relative to the document base: works both on the dev server and on app://
  const base = new URL('./pdfjs/', document.baseURI).href;
  return base + dir + '/';
}

export function isPasswordError(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { name?: string }).name === 'PasswordException';
}

export function passwordErrorCode(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  return (err as { code?: number }).code;
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object' && 'message' in err) return String((err as { message: unknown }).message);
  return 'Error desconocido';
}

export async function loadPdfDocument(bytes: Uint8Array, password?: string): Promise<PDFDocumentProxy> {
  const task = pdfjsLib.getDocument({
    // pdf.js takes ownership of the buffer; pass a copy so the master bytes survive.
    data: bytes.slice(),
    password,
    cMapUrl: assetUrl('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: assetUrl('standard_fonts'),
    wasmUrl: assetUrl('wasm'),
    useSystemFonts: true
  });
  return task.promise;
}

export async function computePageMeta(pdf: PDFDocumentProxy): Promise<PageMeta[]> {
  const out: PageMeta[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const vp = page.getViewport({ scale: 1, rotation: 0 });
    out.push({ width: vp.width, height: vp.height, rotate: page.rotate ?? 0 });
  }
  return out;
}
