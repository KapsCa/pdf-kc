import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from 'pdfjs-dist';
import type { Annot, InkAnnot, NoteAnnot, Rect, ShapeAnnot, TextAnnot } from '@shared/types';
import { translateAnnot } from '@shared/annot';
import { listTextRuns } from '@shared/pdf/edittext';
import { annotBounds } from '@shared/annot';
import { cssToPage } from '../lib/coords';
import { pdfjsLib, useStore, type PageMeta } from '../store';
import { uid } from '../lib/bytes';
import { errorMessage } from '../lib/pdf';
import { AnnotationLayer } from './AnnotationLayer';

interface Props {
  pageIndex: number;
  meta: PageMeta;
}

function pointInRect(r: Rect, p: { x: number; y: number }): boolean {
  const x1 = Math.min(r.x, r.x + r.w);
  const x2 = Math.max(r.x, r.x + r.w);
  const y1 = Math.min(r.y, r.y + r.h);
  const y2 = Math.max(r.y, r.y + r.h);
  return p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2;
}

/** Topmost annotation under a page-space point. */
export function hitTestAnnots(annots: Annot[], page: number, pt: { x: number; y: number }): Annot | null {
  for (let i = annots.length - 1; i >= 0; i--) {
    const a = annots[i];
    if (a.page !== page) continue;
    if (a.kind === 'highlight' || a.kind === 'underline' || a.kind === 'strikeout') {
      if (a.rects.some((r) => pointInRect(r, pt))) return a;
      continue;
    }
    const b = annotBounds(a);
    if (b && pointInRect(b, pt)) return a;
  }
  return null;
}

function computeSelectionRects(
  range: Range,
  container: HTMLElement,
  vp: PageViewport,
  meta: PageMeta
): Rect[] {
  const cbox = container.getBoundingClientRect();
  const raw = Array.from(range.getClientRects()).filter((r) => r.width > 0.5 && r.height > 0.5);
  const sorted = [...raw].sort((a, b) => b.width * b.height - a.width * a.height);
  const kept: DOMRect[] = [];
  for (const r of sorted) {
    if (
      kept.some(
        (k) => r.left >= k.left - 1 && r.right <= k.right + 1 && r.top >= k.top - 1 && r.bottom <= k.bottom + 1
      )
    ) {
      continue;
    }
    kept.push(r);
  }
  const out: Rect[] = [];
  for (const r of kept) {
    const corners = [
      cssToPage(vp, meta, r.left - cbox.left, r.top - cbox.top),
      cssToPage(vp, meta, r.right - cbox.left, r.top - cbox.top),
      cssToPage(vp, meta, r.left - cbox.left, r.bottom - cbox.top),
      cssToPage(vp, meta, r.right - cbox.left, r.bottom - cbox.top)
    ];
    const xs = corners.map((c) => c.x);
    const ys = corners.map((c) => c.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    out.push({ x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y });
  }
  return out;
}

export const PageView = memo(function PageView({ pageIndex, meta }: Props) {
  const pdf = useStore((s) => s.pdf);
  const zoom = useStore((s) => s.zoom);
  const viewRotation = useStore((s) => s.viewRotation);
  const tool = useStore((s) => s.tool);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState<PDFPageProxy | null>(null);
  const [draft, setDraft] = useState<Annot | null>(null);
  const [visible, setVisible] = useState(false);

  const pageNum = pageIndex + 1;
  const rotation = (((meta.rotate + viewRotation) % 360) + 360) % 360;

  // Lazy rendering: only pages near the viewport get a canvas and text layer.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const root = el.closest('.doc-scroll');
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { root: root as Element | null, rootMargin: '600px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!pdf || !visible) return;
    let alive = true;
    (pdf as PDFDocumentProxy)
      .getPage(pageNum)
      .then((p) => {
        if (alive) setPage(p);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [pdf, pageNum, visible]);

  const viewport = useMemo(
    () => (page ? page.getViewport({ scale: zoom, rotation }) : null),
    [page, zoom, rotation]
  );

  // Render the page canvas.
  useEffect(() => {
    if (!visible || !page || !viewport || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const outputScale = window.devicePixelRatio || 1;
    canvas.width = Math.floor(viewport.width * outputScale);
    canvas.height = Math.floor(viewport.height * outputScale);
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    const task = page.render({
      canvas,
      canvasContext: ctx,
      viewport,
      transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined
    });
    task.promise.catch(() => undefined);
    return () => {
      try {
        task.cancel();
      } catch {
        // already finished
      }
    };
  }, [visible, page, viewport]);

  // Text selection layer.
  useEffect(() => {
    const container = textRef.current;
    if (!visible || !page || !viewport || !container) return;
    let cancelled = false;
    let layer: pdfjsLib.TextLayer | null = null;
    container.replaceChildren();
    container.style.setProperty('--total-scale-factor', String(zoom));
    container.style.setProperty('--scale-factor', String(zoom));
    const run = async (): Promise<void> => {
      try {
        const content = await page.getTextContent();
        if (cancelled || !textRef.current) return;
        layer = new pdfjsLib.TextLayer({
          textContentSource: content,
          container: textRef.current,
          viewport
        });
        await layer.render();
      } catch {
        // render cancelled or unsupported fonts; text layer is optional
      }
    };
    void run();
    return () => {
      cancelled = true;
      if (layer) {
        try {
          layer.cancel();
        } catch {
          // ignore
        }
      }
      container.replaceChildren();
    };
  }, [visible, page, viewport, zoom]);

  if (!visible) {
    const rcw = rotation % 180 === 0 ? meta.width : meta.height;
    const rch = rotation % 180 === 0 ? meta.height : meta.width;
    return (
      <div className="page-wrap" data-page-index={pageIndex}>
        <div ref={containerRef} className="page page-placeholder" style={{ width: rcw * zoom, height: rch * zoom }} />
      </div>
    );
  }

  if (!viewport) {
    return (
      <div className="page-wrap">
        <div
          className="page page-loading"
          style={{ width: meta.width * zoom, height: meta.height * zoom }}
        >
          <span>Cargando página {pageNum}…</span>
        </div>
      </div>
    );
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('.annot-editor, .resize-box')) return;
    const el = e.currentTarget;
    const box = el.getBoundingClientRect();
    const pt = cssToPage(viewport, meta, e.clientX - box.left, e.clientY - box.top);
    const st = useStore.getState();
    const t = st.tool;

    if (t === 'pan') {
      e.preventDefault();
      const scroller = el.closest('.doc-scroll') as HTMLElement | null;
      if (!scroller) return;
      let lastX = e.clientX;
      let lastY = e.clientY;
      const onMove = (ev: PointerEvent): void => {
        scroller.scrollLeft -= ev.clientX - lastX;
        scroller.scrollTop -= ev.clientY - lastY;
        lastX = ev.clientX;
        lastY = ev.clientY;
      };
      const onUp = (): void => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      return;
    }

    if (t === 'select') {
      const isText = !!target.closest('.textLayer span');
      const startClient = { x: e.clientX, y: e.clientY };
      let moved = false;
      let movingId: string | null = null;
      let snapshot: Annot[] | null = null;
      let lastPt = pt;
      const candidate = isText ? null : hitTestAnnots(st.annots, pageIndex, pt);
      const onMove = (ev: PointerEvent): void => {
        const dist = Math.hypot(ev.clientX - startClient.x, ev.clientY - startClient.y);
        if (!moved && dist > 3) {
          moved = true;
          if (candidate) {
            movingId = candidate.id;
            const cur = useStore.getState();
            snapshot = cur.annots;
            cur.select(movingId);
          }
        }
        if (movingId) {
          const p = cssToPage(viewport, meta, ev.clientX - box.left, ev.clientY - box.top);
          const dx = p.x - lastPt.x;
          const dy = p.y - lastPt.y;
          lastPt = p;
          if (dx !== 0 || dy !== 0) {
            const cur = useStore.getState();
            cur.applyAnnots(cur.annots.map((x) => (x.id === movingId ? translateAnnot(x, dx, dy) : x)));
          }
        }
      };
      const onUp = (): void => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        if (movingId && snapshot) {
          useStore.getState().commitHistory(snapshot);
          return;
        }
        if (moved) return;
        const s2 = useStore.getState();
        const sel = window.getSelection();
        const text = sel?.toString() ?? '';
        if (sel && text.length > 0 && sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);
          if (el.contains(range.commonAncestorContainer)) {
            const popupRects = computeSelectionRects(range, el, viewport, meta);
            const clientRects = Array.from(range.getClientRects()).filter(
              (r) => r.width > 0.5 && r.height > 0.5
            );
            const last = clientRects[clientRects.length - 1];
            if (popupRects.length && last) {
              s2.setSelectionPopup({
                page: pageIndex,
                rects: popupRects,
                x: last.right,
                y: last.top
              });
              return;
            }
          }
        }
        const hit = hitTestAnnots(s2.annots, pageIndex, pt);
        s2.setSelectionPopup(null);
        s2.select(hit ? hit.id : null);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      return;
    }

    // Drawing tools
    e.preventDefault();
    const style = st.style;

    if (t === 'text') {
      const id = uid();
      const annot: TextAnnot = {
        id,
        page: pageIndex,
        kind: 'text',
        x: pt.x,
        y: pt.y,
        w: 220,
        text: '',
        fontSize: style.fontSize,
        color: style.textColor,
        useBg: false,
        bold: style.textBold,
        italic: style.textItalic,
        underline: style.textUnderline,
        strike: style.textStrike
      };
      st.addAnnot(annot);
      st.setTool('select');
      st.setEditing(id);
      return;
    }

    if (t === 'note') {
      const id = uid();
      const annot: NoteAnnot = { id, page: pageIndex, kind: 'note', x: pt.x, y: pt.y, text: '', color: style.fill };
      st.addAnnot(annot);
      st.setTool('select');
      st.setEditing(id);
      return;
    }

    if (t === 'edittext') {
      e.preventDefault();
      const bytes = st.bytes;
      const pageProxy = page;
      if (!bytes || !pageProxy) return;
      void (async () => {
        try {
          // pdf.js decodes the document's real text (ToUnicode CMaps etc.), so
          // use its text items to know what the user clicked; then match the
          // item to the content-stream text block that has to be rewritten.
          const content = await pageProxy.getTextContent();
          type Item = { str?: string; transform?: number[]; width?: number; height?: number };
          const items = (content.items as unknown as Item[]).filter(
            (it) => typeof it.str === 'string' && it.str.trim().length > 0 && Array.isArray(it.transform)
          );
          const pageH = meta.height;
          const itemRect = (it: Item): Rect => {
            const tr = it.transform as number[];
            const fs = it.height || Math.hypot(tr[2] ?? 0, tr[3] ?? 0) || 10;
            const w = Math.max(it.width ?? 0, fs * 0.4);
            return { x: tr[4], y: pageH - (tr[5] + fs * 0.86), w, h: fs * 1.18 };
          };
          const padded = (r: Rect, pad: number): Rect => ({ x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 });
          let hit = items.find((it) => pointInRect(padded(itemRect(it), 1.5), pt));
          if (!hit) {
            // nearest item whose vertical band contains the click
            let bestD = Infinity;
            for (const it of items) {
              const r = itemRect(it);
              if (pt.y < r.y - 6 || pt.y > r.y + r.h + 6) continue;
              const d = pt.x < r.x ? r.x - pt.x : pt.x > r.x + r.w ? pt.x - (r.x + r.w) : 0;
              if (d < bestD) {
                bestD = d;
                hit = it;
              }
            }
            if (bestD > 40) hit = undefined;
          }

          const runs = await listTextRuns(bytes, pageIndex);
          let best: (typeof runs)[number] | null = null;
          let bestD = Infinity;
          if (hit) {
            const tr = hit.transform as number[];
            for (const r of runs) {
              const d = Math.hypot(r.x - tr[4], r.baselineY - tr[5]);
              if (d < bestD) {
                bestD = d;
                best = r;
              }
            }
            if (bestD > 6) best = null;
          }
          let readableFromPdf = !!hit;
          if (!best) {
            // Fallback for runs pdf.js does not list as text items (e.g. glyphs
            // outside its text extraction): use the content-stream run geometry.
            readableFromPdf = false;
            const containing = runs.find((r) => pointInRect(padded(r.rect, 1.5), pt));
            if (containing) {
              best = containing;
            } else {
              let nearestD = Infinity;
              for (const r of runs) {
                const rx2 = r.rect.x + r.rect.w;
                const ry2 = r.rect.y + r.rect.h;
                const dx = pt.x < r.rect.x ? r.rect.x - pt.x : pt.x > rx2 ? pt.x - rx2 : 0;
                const dy = pt.y < r.rect.y ? r.rect.y - pt.y : pt.y > ry2 ? pt.y - ry2 : 0;
                const d = Math.hypot(dx, dy);
                if (d < nearestD) {
                  nearestD = d;
                  best = r;
                }
              }
              if (nearestD > 6) best = null;
            }
          }
          if (!best) {
            useStore
              .getState()
              .showToast('No se encontró texto en ese punto. Hacé clic sobre una palabra existente.');
            return;
          }
          const trHit = hit?.transform as number[] | undefined;
          const fsHit = hit ? hit.height || Math.hypot(trHit?.[2] ?? 0, trHit?.[3] ?? 0) || 12 : 0;
          const readable = readableFromPdf
            ? (hit?.str ?? '').replace(/\s+/g, ' ').trim()
            : (best.text ?? '').replace(/\s+/g, ' ').trim();
          const cur = useStore.getState();
          cur.select(null);
          cur.setEditingRun({
            page: pageIndex,
            run: {
              index: best.index,
              text: readable || best.text,
              fontSize: readableFromPdf ? fsHit : best.fontSize,
              x: best.x,
              baselineY: best.baselineY,
              width: best.width,
              rect: readableFromPdf && hit ? itemRect(hit) : best.rect,
              bold: best.bold,
              italic: best.italic
            }
          });
          cur.setModal('edittext');
        } catch (err) {
          useStore.getState().showToast('No se pudo leer el texto: ' + errorMessage(err), 'error');
        }
      })();
      return;
    }

    if (t === 'ink') {
      const startPt = pt;
      let points = [startPt];
      setDraft({ id: 'draft', page: pageIndex, kind: 'ink', paths: [points], color: style.color, width: style.inkWidth });
      const onMove = (ev: PointerEvent): void => {
        const p = cssToPage(viewport, meta, ev.clientX - box.left, ev.clientY - box.top);
        const lastPt = points[points.length - 1];
        if (Math.hypot(p.x - lastPt.x, p.y - lastPt.y) < 0.6) return;
        points = [...points, p];
        setDraft({ id: 'draft', page: pageIndex, kind: 'ink', paths: [points], color: style.color, width: style.inkWidth });
      };
      const onUp = (): void => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        setDraft(null);
        const annot: InkAnnot = {
          id: uid(),
          page: pageIndex,
          kind: 'ink',
          paths: [points],
          color: style.color,
          width: style.inkWidth
        };
        useStore.getState().addAnnot(annot);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      return;
    }

    if (t === 'rect' || t === 'ellipse' || t === 'line' || t === 'arrow' || t === 'redact') {
      const shapeName: ShapeAnnot['shape'] = t === 'rect' ? 'rect' : t === 'ellipse' ? 'ellipse' : t === 'line' ? 'line' : 'arrow';
      const startPt = pt;
      const build = (cur: { x: number; y: number }): Annot => {
        if (t === 'redact') {
          const x = Math.min(startPt.x, cur.x);
          const y = Math.min(startPt.y, cur.y);
          return {
            id: 'draft',
            page: pageIndex,
            kind: 'redact',
            x,
            y,
            w: Math.abs(cur.x - startPt.x),
            h: Math.abs(cur.y - startPt.y),
            fill: '#000000'
          };
        }
        if (shapeName === 'rect' || shapeName === 'ellipse') {
          return {
            id: 'draft',
            page: pageIndex,
            kind: 'shape',
            shape: shapeName,
            x: Math.min(startPt.x, cur.x),
            y: Math.min(startPt.y, cur.y),
            w: Math.abs(cur.x - startPt.x),
            h: Math.abs(cur.y - startPt.y),
            color: style.color,
            width: style.strokeWidth,
            fill: style.fillEnabled ? style.fill : undefined,
            fillOpacity: style.opacity
          };
        }
        return {
          id: 'draft',
          page: pageIndex,
          kind: 'shape',
          shape: shapeName,
          x: startPt.x,
          y: startPt.y,
          w: cur.x - startPt.x,
          h: cur.y - startPt.y,
          color: style.color,
          width: style.strokeWidth
        };
      };
      let last: { x: number; y: number } = startPt;
      setDraft(build(startPt));
      const onMove = (ev: PointerEvent): void => {
        last = cssToPage(viewport, meta, ev.clientX - box.left, ev.clientY - box.top);
        setDraft(build(last));
      };
      const onUp = (): void => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        setDraft(null);
        const cur = build(last);
        const tooSmall =
          cur.kind === 'redact'
            ? cur.w < 4 || cur.h < 4
            : cur.kind === 'shape'
              ? (cur.shape === 'rect' || cur.shape === 'ellipse' ? cur.w < 2 && cur.h < 2 : Math.hypot(cur.w, cur.h) < 3)
              : true;
        if (tooSmall) return;
        useStore.getState().addAnnot({ ...cur, id: uid() } as Annot);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    }
  };

  const onDoubleClick = (e: ReactMouseEvent<HTMLDivElement>): void => {
    const st = useStore.getState();
    if (st.tool !== 'select') return;
    const box = e.currentTarget.getBoundingClientRect();
    const pt = cssToPage(viewport, meta, e.clientX - box.left, e.clientY - box.top);
    const hit = hitTestAnnots(st.annots, pageIndex, pt);
    if (hit && (hit.kind === 'text' || hit.kind === 'note')) {
      e.preventDefault();
      st.select(hit.id);
      st.setEditing(hit.id);
    }
  };

  const textPointerEvents = tool === 'select' ? 'auto' : 'none';

  return (
    <div className="page-wrap" data-page-index={pageIndex}>
      <div
        ref={containerRef}
        className={`page tool-${tool}`}
        style={{ width: viewport.width, height: viewport.height }}
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
      >
        <canvas ref={canvasRef} className="page-canvas" />
        <div ref={textRef} className="textLayer" style={{ pointerEvents: textPointerEvents }} />
        <AnnotationLayer
          pageIndex={pageIndex}
          meta={meta}
          vp={viewport}
          zoom={zoom}
          pageRef={containerRef}
          draft={draft}
        />
      </div>
    </div>
  );
});
