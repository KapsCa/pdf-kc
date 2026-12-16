// Copies pdf.js runtime assets (cmaps, standard fonts, wasm decoders) and the
// bundled Tesseract OCR runtime (worker, wasm core, traineddata) into the
// renderer public folder so they are served by Vite in dev and bundled on build.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = resolve(root, 'src', 'renderer', 'public');

function copyDir(from, to) {
  if (!existsSync(from)) return false;
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true });
  return true;
}

// pdf.js
const pdfjsSrc = resolve(root, 'node_modules', 'pdfjs-dist');
if (!existsSync(pdfjsSrc)) {
  console.error('[copy-assets] pdfjs-dist is not installed yet; skipping pdf.js assets.');
} else {
  const pdfjsDest = resolve(publicDir, 'pdfjs');
  mkdirSync(pdfjsDest, { recursive: true });
  for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'image_decoders']) {
    copyDir(resolve(pdfjsSrc, dir), resolve(pdfjsDest, dir));
  }
}

// Tesseract.js (OCR) runtime: worker script, wasm core builds and traineddata.
const tessWorker = resolve(root, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js');
if (existsSync(tessWorker)) {
  const tessDest = resolve(publicDir, 'tesseract');
  mkdirSync(resolve(tessDest, 'core'), { recursive: true });
  cpSync(tessWorker, resolve(tessDest, 'worker.min.js'));
  const coreSrc = resolve(root, 'node_modules', 'tesseract.js-core');
  for (const file of [
    'tesseract-core-simd-lstm.js',
    'tesseract-core-simd-lstm.wasm.js',
    'tesseract-core-simd-lstm.wasm',
    'tesseract-core-simd.js',
    'tesseract-core-simd.wasm.js',
    'tesseract-core-simd.wasm',
    'tesseract-core-lstm.js',
    'tesseract-core-lstm.wasm.js',
    'tesseract-core-lstm.wasm',
    'tesseract-core.js',
    'tesseract-core.wasm.js',
    'tesseract-core.wasm'
  ]) {
    const from = resolve(coreSrc, file);
    if (existsSync(from)) cpSync(from, resolve(tessDest, 'core', file));
  }
  copyDir(resolve(root, 'resources', 'tessdata'), resolve(publicDir, 'tessdata'));
  console.log('[copy-assets] copied Tesseract runtime to', tessDest);
} else {
  console.error('[copy-assets] tesseract.js is not installed; skipping OCR runtime.');
}

console.log('[copy-assets] runtime assets ready in', publicDir);
