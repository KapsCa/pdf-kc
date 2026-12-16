// Copies pdf.js runtime assets (cmaps, standard fonts, wasm decoders) into the
// renderer public folder so they are served by Vite in dev and bundled on build.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(root, 'node_modules', 'pdfjs-dist');
const dest = resolve(root, 'src', 'renderer', 'public', 'pdfjs');

if (!existsSync(src)) {
  console.error('[copy-pdfjs-assets] pdfjs-dist is not installed yet; skipping.');
  process.exit(0);
}

mkdirSync(dest, { recursive: true });
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'image_decoders']) {
  const from = resolve(src, dir);
  if (existsSync(from)) {
    cpSync(from, resolve(dest, dir), { recursive: true });
  }
}
console.log('[copy-pdfjs-assets] copied pdf.js assets to', dest);
