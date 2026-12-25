import { useEffect, useMemo, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactElement, RefObject } from 'react';
import type { Annot, ImageAnnot, InkAnnot, NoteAnnot, Rect, ShapeAnnot, TextAnnot } from '@shared/types';
import { annotBounds } from '@shared/annot';
import { boxToCss, cssToPage, pageToCss, type ViewportLike } from '../lib/coords';
import { useStore, type PageMeta } from '../store';

export interface LayerProps {
  pageIndex: number;
  meta: PageMeta;
  vp: ViewportLike & { width: number; height: number };
  zoom: number;
  pageRef: RefObject<HTMLDivElement | null>;
  draft: Annot | null;
}

const LINE_HEIGHT = 1.28;
const NOTE_W = 170;
const NOTE_FONT = 9;

function cssRect(
  vp: ViewportLike,
  meta: PageMeta,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { left: number; top: number; width: number; height: number } {
  const p1 = pageToCss(vp, meta, ax, ay);
  const p2 = pageToCss(vp, meta, bx, by);
  return {
    left: Math.min(p1.x, p2.x),
    top: Math.min(p1.y, p2.y),
    width: Math.abs(p2.x - p1.x),
    height: Math.abs(p2.y - p1.y)
  };
}

function isResizable(a: Annot): boolean {
  return a.kind === 'text' || a.kind === 'shape' || a.kind === 'image' || a.kind === 'redact';
}

function resizeAnnot(current: Annot, start: Annot, dx: number, dy: number): Annot {
  if (start.kind === 'text' && current.kind === 'text') {
    return { ...current, w: Math.max(40, start.w + dx) };
  }
  if (start.kind === 'image' && current.kind === 'image') {
    return { ...current, w: Math.max(8, start.w + dx), h: Math.max(8, start.h + dy) };
  }
  if (start.kind === 'redact' && current.kind === 'redact') {
    return { ...current, w: Math.max(4, start.w + dx), h: Math.max(4, start.h + dy) };
  }
  if (start.kind === 'shape' && current.kind === 'shape') {
    return { ...current, w: start.w + dx, h: start.h + dy };
  }
  return current;
}

export function AnnotationLayer({ pageIndex, meta, vp, zoom, pageRef, draft }: LayerProps): ReactElement {
  const allAnnots = useStore((s) => s.annots);
  const selectedId = useStore((s) => s.selectedId);
  const editingId = useStore((s) => s.editingId);
  const tool = useStore((s) => s.tool);
  const matches = useStore((s) => s.matches);
  const matchIndex = useStore((s) => s.matchIndex);

  const annots = useMemo(() => allAnnots.filter((a) => a.page === pageIndex), [allAnnots, pageIndex]);
  const pageMatches = useMemo(
    () => matches.map((m, i) => ({ m, i })).filter(({ m }) => m.page === pageIndex),
    [matches, pageIndex]
  );

  const startResize = (e: ReactPointerEvent, a: Annot): void => {
    e.stopPropagation();
    e.preventDefault();
    const container = pageRef.current;
    if (!container) return;
    const box = container.getBoundingClientRect();
    const startPt = cssToPage(vp, meta, e.clientX - box.left, e.clientY - box.top);
    const snapshot = useStore.getState().annots;
    const start = a;
    let moved = false;
    const onMove = (ev: PointerEvent): void => {
      const p = cssToPage(vp, meta, ev.clientX - box.left, ev.clientY - box.top);
      const dx = p.x - startPt.x;
      const dy = p.y - startPt.y;
      moved = true;
      const st = useStore.getState();
      st.applyAnnots(st.annots.map((x) => (x.id === start.id ? resizeAnnot(x, start, dx, dy) : x)));
    };
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (moved) useStore.getState().commitHistory(snapshot);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const svgAnnots: Array<{ a: Annot; key: string }> = annots.map((a) => ({ a, key: a.id }));
  if (draft) svgAnnots.push({ a: draft, key: 'draft' });

  const selected = annots.find((a) => a.id === selectedId) ?? null;
  const selBounds = selected && selected.kind !== 'redact' ? annotBounds(selected) : null;

  return (
    <div className="annot-layer">
      {/* search matches */}
      {pageMatches.map(({ m, i }) =>
        m.rects.map((r, ri) => {
          const box = cssRect(vp, meta, r.x, r.y, r.x + r.w, r.y + r.h);
          return (
            <div
              key={`sm-${i}-${ri}`}
              className={`search-hit ${i === matchIndex ? 'current' : ''}`}
              style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
            />
          );
        })
      )}

      {/* vector layer: ink, shapes, highlight/underline/strikeout, redact, selection box */}
      <svg className="annot-svg" width={vp.width} height={vp.height} aria-hidden="true">
        {svgAnnots.map(({ a, key }) => (
          <SvgAnnot key={key} a={a} vp={vp} meta={meta} zoom={zoom} />
        ))}
        {selBounds && selected && tool === 'select' && (
          <rect
            className="sel-box"
            {...cssRect(vp, meta, selBounds.x, selBounds.y, selBounds.x + selBounds.w, selBounds.y + selBounds.h)}
          />
        )}
      </svg>

      {/* html layer: rotated content boxes */}
      {annots.map((a) => (
        <HtmlAnnot
          key={a.id}
          a={a}
          vp={vp}
          meta={meta}
          zoom={zoom}
          selected={a.id === selectedId}
          tool={tool}
          editing={a.id === editingId}
        />
      ))}
      {draft && draft.kind !== 'ink' && draft.kind !== 'shape' && draft.kind !== 'highlight' && draft.kind !== 'underline' && draft.kind !== 'strikeout' && draft.kind !== 'redact' ? (
        <HtmlAnnot a={draft} vp={vp} meta={meta} zoom={zoom} selected={false} tool={tool} editing={false} />
      ) : null}

      {selected && tool === 'select' && isResizable(selected) && selBounds && (
        <ResizeHandle selected={selected} bounds={selBounds} vp={vp} meta={meta} zoom={zoom} onDown={startResize} />
      )}
    </div>
  );
}

function SvgAnnot({ a, vp, meta, zoom }: { a: Annot; vp: ViewportLike; meta: PageMeta; zoom: number }): ReactElement | null {
  if (a.kind === 'ink') return <InkShape a={a} vp={vp} meta={meta} zoom={zoom} />;
  if (a.kind === 'shape') return <ShapeShape a={a} vp={vp} meta={meta} zoom={zoom} />;
  if (a.kind === 'highlight') {
    return (
      <g>
        {a.rects.map((r, i) => {
          const left = Math.min(r.x, r.x + r.w);
          const top = Math.min(r.y, r.y + r.h);
          const box = cssRect(vp, meta, left, top, left + Math.abs(r.w), top + Math.abs(r.h));
          return (
            <rect
              key={i}
              x={box.left}
              y={box.top}
              width={box.width}
              height={box.height}
              fill={a.color}
              opacity={a.opacity ?? 0.4}
              style={{ mixBlendMode: 'multiply' }}
            />
          );
        })}
      </g>
    );
  }
  if (a.kind === 'redact') {
    const x = Math.min(a.x, a.x + a.w);
    const y = Math.min(a.y, a.y + a.h);
    const box = cssRect(vp, meta, x, y, x + Math.abs(a.w), y + Math.abs(a.h));
    return (
      <rect
        x={box.left}
        y={box.top}
        width={box.width}
        height={box.height}
        fill={a.fill ?? '#000000'}
        stroke="#4c8dff"
        strokeWidth={1}
        strokeDasharray="3 2"
      />
    );
  }
  return null;
}

function InkShape({ a, vp, meta, zoom }: { a: InkAnnot; vp: ViewportLike; meta: PageMeta; zoom: number }): ReactElement {
  const color = a.color;
  const sw = Math.max(0.5, a.width) * zoom;
  return (
    <g>
      {a.paths.map((path, i) => {
        if (path.length === 1) {
          const p = pageToCss(vp, meta, path[0].x, path[0].y);
          return <circle key={i} cx={p.x} cy={p.y} r={sw / 2} fill={color} />;
        }
        const d = path
          .map((pt, j) => {
            const p = pageToCss(vp, meta, pt.x, pt.y);
            return `${j === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
          })
          .join(' ');
        return <path key={i} d={d} fill="none" stroke={color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />;
      })}
    </g>
  );
}

function ShapeShape({ a, vp, meta, zoom }: { a: ShapeAnnot; vp: ViewportLike; meta: PageMeta; zoom: number }): ReactElement {
  const sw = Math.max(0.5, a.width) * zoom;
  const fill = a.fill && a.fill !== 'none' ? a.fill : 'none';
  const fillOpacity = fill === 'none' ? undefined : a.fillOpacity ?? 0.5;

  if (a.shape === 'rect' || a.shape === 'ellipse') {
    const x = Math.min(a.x, a.x + a.w);
    const y = Math.min(a.y, a.y + a.h);
    const box = cssRect(vp, meta, x, y, x + Math.abs(a.w), y + Math.abs(a.h));
    if (a.shape === 'rect') {
      return (
        <rect
          x={box.left}
          y={box.top}
          width={box.width}
          height={box.height}
          fill={fill}
          fillOpacity={fillOpacity}
          stroke={a.color}
          strokeWidth={sw}
        />
      );
    }
    return (
      <ellipse
        cx={box.left + box.width / 2}
        cy={box.top + box.height / 2}
        rx={box.width / 2}
        ry={box.height / 2}
        fill={fill}
        fillOpacity={fillOpacity}
        stroke={a.color}
        strokeWidth={sw}
      />
    );
  }
  const p1 = pageToCss(vp, meta, a.x, a.y);
  const p2 = pageToCss(vp, meta, a.x + a.w, a.y + a.h);
  const head = Math.max(8, sw * 4);
  const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
  return (
    <g>
      <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={a.color} strokeWidth={sw} strokeLinecap="round" />
      {a.shape === 'arrow' &&
        [0.45, -0.45].map((spread, i) => (
          <line
            key={i}
            x1={p2.x}
            y1={p2.y}
            x2={p2.x + head * Math.cos(angle + Math.PI + spread)}
            y2={p2.y + head * Math.sin(angle + Math.PI + spread)}
            stroke={a.color}
            strokeWidth={sw}
            strokeLinecap="round"
          />
        ))}
    </g>
  );
}

interface HtmlProps {
  a: Annot;
  vp: ViewportLike;
  meta: PageMeta;
  zoom: number;
  selected: boolean;
  tool: string;
  editing: boolean;
}

function HtmlAnnot({ a, vp, meta, zoom, selected, tool, editing }: HtmlProps): ReactElement | null {
  const kind = a.kind;

  if (kind === 'underline' || kind === 'strikeout') {
    return (
      <div className="annot-html annot-under-group">
        {a.rects.map((r, i) => {
          const left = Math.min(r.x, r.x + r.w);
          const top = Math.min(r.y, r.y + r.h);
          const w = Math.abs(r.w);
          const h = Math.abs(r.h);
          const box = boxToCss(vp, meta, { x: left, y: top, w, h }, zoom);
          const thick = Math.max(1.5, Math.min(3, h * 0.08) * zoom);
          return (
            <div
              key={i}
              className={`annot-item ${selected ? 'is-selected' : ''}`}
              style={{
                left: box.left,
                top: box.top,
                width: box.width,
                height: box.height,
                transform: `rotate(${box.rotation}deg)`
              }}
            >
              <div
                className="ul-line"
                style={{
                  height: thick,
                  background: a.color,
                  top: kind === 'strikeout' ? `calc(50% - ${thick / 2}px)` : undefined
                }}
              />
            </div>
          );
        })}
      </div>
    );
  }

  if (kind === 'text') {
    const box = boxToCss(vp, meta, { x: a.x, y: a.y, w: a.w, h: 10 }, zoom);
    const fontSize = Math.max(4, a.fontSize) * zoom;
    if (editing) {
      return (
        <div
          className="annot-html editing editing-text"
          style={{
            left: box.left,
            top: box.top,
            transform: `rotate(${box.rotation}deg)`
          }}
        >
          <AnnotEditor a={a} fontSize={fontSize} />
        </div>
      );
    }
    return (
      <div
        className={`annot-html annot-text ${selected && tool === 'select' ? 'is-selected' : ''}`}
        style={{
          left: box.left,
          top: box.top,
          width: box.width,
          transform: `rotate(${box.rotation}deg)`,
          fontSize,
          lineHeight: LINE_HEIGHT,
          color: a.color,
          background: a.useBg ? a.bg ?? '#ffffff' : 'transparent',
          fontWeight: a.bold ? 700 : 400,
          fontStyle: a.italic ? 'italic' : 'normal',
          textDecorationLine:
            [a.underline ? 'underline' : '', a.strike ? 'line-through' : '']
              .filter(Boolean)
              .join(' ') || undefined
        }}
      >
        {a.text}
      </div>
    );
  }

  if (kind === 'note') {
    const box = boxToCss(vp, meta, { x: a.x, y: a.y, w: NOTE_W, h: 10 }, zoom);
    return (
      <div
        className={`annot-html annot-note ${selected && tool === 'select' ? 'is-selected' : ''} ${editing ? 'editing' : ''}`}
        style={{
          left: box.left,
          top: box.top,
          width: box.width,
          transform: `rotate(${box.rotation}deg)`,
          borderColor: a.color,
          fontSize: NOTE_FONT * zoom,
          lineHeight: LINE_HEIGHT
        }}
      >
        {editing ? <AnnotEditor a={a} fontSize={NOTE_FONT * zoom} /> : a.text || ' '}
      </div>
    );
  }

  if (kind === 'image') {
    const x = Math.min(a.x, a.x + a.w);
    const y = Math.min(a.y, a.y + a.h);
    const box = boxToCss(vp, meta, { x, y, w: Math.abs(a.w), h: Math.abs(a.h) }, zoom);
    return (
      <div
        className={`annot-html annot-image ${selected && tool === 'select' ? 'is-selected' : ''}`}
        style={{
          left: box.left,
          top: box.top,
          width: box.width,
          height: box.height,
          transform: `rotate(${box.rotation}deg)`,
          opacity: a.opacity ?? 1
        }}
      >
        <img src={a.dataUrl} alt="" draggable={false} />
      </div>
    );
  }

  return null;
}

function AnnotEditor({ a, fontSize }: { a: TextAnnot | NoteAnnot; fontSize: number }): ReactElement {
  const ref = useRef<HTMLTextAreaElement>(null);
  const updateAnnot = useStore((s) => s.updateAnnot);
  const removeAnnot = useStore((s) => s.removeAnnot);
  const setEditing = useStore((s) => s.setEditing);

  const autosize = (el: HTMLTextAreaElement): void => {
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    autosize(el);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = (): void => {
    const st = useStore.getState();
    const cur = st.annots.find((x) => x.id === a.id);
    if (!cur) {
      setEditing(null);
      return;
    }
    if ((cur.kind === 'text' || cur.kind === 'note') && cur.text.trim().length === 0) {
      removeAnnot(a.id);
      return;
    }
    if (cur.kind === 'text' && ref.current) {
      // Fit the box width to the typed content so the editor and the exported
      // PDF wrap the text at the same width.
      const scale = Math.max(0.1, fontSize / Math.max(4, cur.fontSize));
      const w = Math.max(40, Math.min(2000, ref.current.scrollWidth / scale + 6));
      updateAnnot(cur.id, { w } as Partial<Annot>);
    }
    setEditing(null);
  };

  const isText = a.kind === 'text';
  return (
    <textarea
      ref={ref}
      className="annot-editor"
      value={a.text}
      spellCheck={false}
      style={{
        fontSize,
        lineHeight: LINE_HEIGHT,
        color: isText ? a.color : '#111111',
        fontWeight: isText && a.bold ? 700 : 400,
        fontStyle: isText && a.italic ? 'italic' : 'normal',
        textDecorationLine: isText
          ? [a.underline ? 'underline' : '', a.strike ? 'line-through' : '']
              .filter(Boolean)
              .join(' ') || undefined
          : undefined
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        updateAnnot(a.id, { text: e.target.value } as Partial<Annot>);
        autosize(e.target);
      }}
      onBlur={finish}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          finish();
        }
      }}
    />
  );
}

interface ResizeProps {
  selected: Annot;
  bounds: Rect;
  vp: ViewportLike;
  meta: PageMeta;
  zoom: number;
  onDown: (e: ReactPointerEvent, a: Annot) => void;
}

function ResizeHandle({ selected, bounds, vp, meta, zoom, onDown }: ResizeProps): ReactElement {
  const box = boxToCss(vp, meta, bounds, zoom);
  return (
    <div
      className="resize-box"
      style={{
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        transform: `rotate(${box.rotation}deg)`
      }}
      onPointerDown={(e) => onDown(e, selected)}
    >
      <div className="resize-handle" title="Arrastrar para cambiar el tamaño" />
    </div>
  );
}
