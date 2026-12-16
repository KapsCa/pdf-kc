import { createWorker } from 'tesseract.js';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { OcrPageWords, OcrWordBox } from '@shared/pdf/ocr';

export interface OcrProgressInfo {
  pageIndex: number;
  total: number;
  status: string;
  progress: number;
}

function runtimeAsset(path: string): string {
  return new URL(`./${path}`, document.baseURI).href;
}

interface TessBlock {
  paragraphs?: Array<{ lines?: Array<{ words?: Array<{ text: string; bbox: { x0: number; y0: number; x1: number; y1: number } }> }> }>;
}

/**
 * OCR the given pages with the bundled Tesseract runtime (no network access:
 * worker, wasm core and traineddata are served from local app assets) and
 * return word boxes in rendered-image pixels for each page.
 */
export async function recognizePdfPages(
  pdf: PDFDocumentProxy,
  pageIndices: number[],
  langs: string[],
  onProgress: (info: OcrProgressInfo) => void
): Promise<OcrPageWords[]> {
  const total = pageIndices.length;
  let currentPageIndex = pageIndices[0] ?? 0;
  const worker = await createWorker(langs.join('+'), 1, {
    workerPath: runtimeAsset('tesseract/worker.min.js'),
    corePath: runtimeAsset('tesseract/core'),
    langPath: runtimeAsset('tessdata'),
    gzip: false,
    workerBlobURL: false,
    logger: (m) => {
      onProgress({
        pageIndex: currentPageIndex,
        total,
        status: m.status || 'Reconociendo texto',
        progress: typeof m.progress === 'number' ? m.progress : 0
      });
    }
  });
  const out: OcrPageWords[] = [];
  try {
    for (let n = 0; n < pageIndices.length; n++) {
      const pageIndex = pageIndices[n];
      currentPageIndex = pageIndex;
      onProgress({
        pageIndex,
        total,
        status: `Preparando página ${pageIndex + 1} (${n + 1} de ${total})`,
        progress: 0
      });
      const page = await pdf.getPage(pageIndex + 1);
      const vp = page.getViewport({ scale: 2, rotation: 0 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No se pudo crear el lienzo para OCR');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;

      onProgress({
        pageIndex,
        total,
        status: `Reconociendo página ${pageIndex + 1} (${n + 1} de ${total})`,
        progress: 0
      });
      const result = await worker.recognize(canvas, {}, { text: true, blocks: true });
      const blocks = ((result.data as unknown as { blocks?: TessBlock[] | null }).blocks ?? []) as TessBlock[];
      const words: OcrWordBox[] = [];
      for (const block of blocks) {
        for (const paragraph of block.paragraphs ?? []) {
          for (const line of paragraph.lines ?? []) {
            for (const word of line.words ?? []) {
              const text = (word.text ?? '').trim();
              if (!text) continue;
              words.push({
                text,
                x0: word.bbox.x0,
                y0: word.bbox.y0,
                x1: word.bbox.x1,
                y1: word.bbox.y1
              });
            }
          }
        }
      }
      out.push({ page: pageIndex, imageWidth: canvas.width, imageHeight: canvas.height, words });
    }
  } finally {
    try {
      await worker.terminate();
    } catch {
      // worker already gone
    }
  }
  return out;
}
