# PDF-KC

Desktop PDF editor for Windows and Linux built with Electron, React, pdf.js and pdf-lib.

**No watermark, no trial banner, no account, no "Pro" gate, no telemetry.** Every feature in the app is fully usable offline.

## Features (current milestone)

- Open PDFs from the dialog, a dropped file or recent files; password-protected PDFs supported.
- Continuous page view with zoom (in/out/fit width/fit page), view rotation, page navigation.
- Thumbnails sidebar, bookmarks/outline, full-document text search with match navigation.
- Annotations: highlight / underline / strikethrough from text selection, text boxes, notes,
  freehand ink, rectangles, ellipses, lines, arrows, image stamps, redaction areas and a
  hand-drawn signature pad. Select, move, resize, duplicate, delete, restyle, undo/redo.
- Save / Save As with annotations baked into the PDF; page organizer (rotate, delete, reorder,
  insert PDF, merge, extract, split one file per page), document properties (metadata) editor,
  export current page as PNG, print.

## Roadmap

Tracked in `../odd/tasks/pdf-kc.md`: form filling (T6), true redaction (T7), OCR (T8),
conversion/compression (T9), in-place text editing (T10), signing/compare (T11),
Windows/Linux installers (T12).

## Development

Requires Node.js 20+.

```bash
npm install
npm run dev          # development (live reload)
npm test             # unit tests for the PDF pipeline (vitest)
npm run typecheck    # tsc for main/preload and renderer
npm run build        # production build into out/
npm run package:win  # Windows NSIS installer in release/
npm run package:linux # Linux AppImage + deb in release/
```

The first run copies pdf.js runtime assets (`cmaps`, `standard_fonts`, `wasm`) into
`src/renderer/public/pdfjs/`.

## Project layout

- `src/main/` — Electron main process: window, menus, file dialogs, custom `app://` protocol.
- `src/preload/` — context-isolated bridge (`window.pdfkc`).
- `src/renderer/` — React UI (pdf.js rendering, annotation layer, sidebar, modals).
- `src/shared/` — pure TypeScript PDF pipeline (pdf-lib): page operations, metadata,
  annotation baking, shared types.
- `tests/` — vitest tests for `src/shared`.
