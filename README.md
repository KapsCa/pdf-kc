# PDF-KC

Desktop PDF editor for Windows and Linux built with Electron, React, pdf.js and pdf-lib.

**No watermark, no trial banner, no account, no "Pro" gate, no telemetry, no network access required.** Every feature in the app is fully usable offline.

## Download and install

Download the latest Windows installer from the [Releases](https://github.com/KapsCa/pdf-kc/releases/latest) page:

- **Windows x64** — `PDF-KC-Setup-1.0.0.exe` (NSIS installer). Installs PDF-KC and creates a **PDF-KC** desktop shortcut and Start menu entry.
- **Linux** — no prebuilt binaries are published yet; build the AppImage and `.deb` locally with `npm run package:linux`.

The Windows installer is currently unsigned, so Windows SmartScreen may show a warning.

Requirements: Windows 10/11 x64 for the published installer; Node.js 20+ for development and builds.

## Features

- **Open & view** — dialog, drag & drop, "Open with" (command-line path), recent files, password-protected PDFs; continuous page view, zoom (in/out/fit width/fit page), view rotation, lazy rendering.
- **Navigate** — thumbnails sidebar, bookmarks/outline, full-document text search with match navigation and highlights.
- **Annotate** — highlight / underline / strikethrough from a text selection, text boxes, sticky notes, freehand ink, rectangles, ellipses, lines, arrows, image stamps, redaction areas and a hand-drawn signature pad. Select, move, resize, duplicate, delete, restyle, undo/redo.
- **Save & pages** — Save / Save As with annotations baked into the PDF; page organizer (rotate, delete, reorder, insert PDF, merge, extract, split one file per page); document properties (metadata); export current page or all pages as PNG; print.
- **Forms** — list AcroForm fields (text, checkbox, dropdown, radio, option list), fill them, persist values and optionally flatten into page content.
- **OCR** — recognize scanned pages locally with Tesseract (Spanish/English; runtime and traineddata bundled, no network) and add an invisible, searchable text layer.
- **Convert & compress** — create a PDF from images (PNG/JPEG); lossless structural optimization; rasterize-to-JPEG compression with DPI/quality controls.
- **Redact** — redaction areas permanently remove the text and images under them from the page content (not just a black box) and wipe document metadata on save.
- **Edit existing text** — click any existing text run with the «Editar texto» tool to rewrite or delete it in place (removes the original run and draws the new text at the same position).
- **Compare** — pick another PDF and get a per-page text comparison (equal / different / only in one file).

## Roadmap

Tracked in `../odd/tasks/pdf-kc.md`.

## Development

Requires Node.js 20+.

```bash
npm install
npm run dev           # development (live reload)
npm test              # unit tests for the PDF pipeline (vitest)
npm run typecheck     # tsc for main/preload and renderer
npm run build         # production build into out/
npm run package:win   # Windows NSIS installer in release/
npm run package:linux # Linux AppImage + deb in release/ (needs Linux or Docker)
```

The prepare script copies runtime assets into `src/renderer/public/`:
- pdf.js `cmaps`, `standard_fonts`, `wasm`, `image_decoders` (from `node_modules/pdfjs-dist`)
- Tesseract worker, WASM core and `tessdata` (`resources/tessdata/*.traineddata`)

`pdfjs-dist` is pinned to the 5.4 line because Chromium 140 (Electron 38) does not implement
`Map.prototype.getOrInsertComputed`, which 5.7 calls unconditionally.

The Linux build is configured in `package.json` (`electron-builder` targets `AppImage` and `deb`).
Building it from Windows requires WSL, Docker, or a Linux host.

## Project layout

- `src/main/` — Electron main process: window, menus, file dialogs, custom `app://` protocol, single instance.
- `src/preload/` — context-isolated bridge (`window.pdfkc`).
- `src/renderer/` — React UI (pdf.js rendering, text layer, annotation layer, sidebar, toolbars, modals).
- `src/shared/` — pure, browser-compatible TypeScript PDF pipeline (pdf-lib):
  `pageops` (page operations, metadata), `annotations` (bake annots), `forms`, `ocr` (searchable text layer),
  `images`, `compress`, `content`/`redaction`/`edittext` (content-stream editing).
- `tests/` — vitest tests for `src/shared`.

## Third-party components

pdf.js (Apache-2.0), pdf-lib (MIT), Tesseract.js (Apache-2.0) with tessdata_fast traineddata
(Apache-2.0), Electron (MIT), React (MIT). PDF-KC adds no watermark or licensing check around any of them.
