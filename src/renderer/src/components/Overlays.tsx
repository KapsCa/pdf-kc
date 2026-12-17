import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactElement, ReactNode } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import type { Annot } from '@shared/types';
import {
  extractPages,
  insertPages,
  mergePdfs,
  readMetadata,
  reorderPages,
  rotatePages,
  setMetadata,
  splitEachPage
} from '@shared/pdf/pageops';
import { useStore } from '../store';
import { baseName, uid } from '../lib/bytes';
import { errorMessage } from '../lib/pdf';
import { FormsModal, OcrModal, CompressModal, CompareModal } from './ToolModals';
import { EditTextModal } from './EditTextModal';

/* -------------------------------------------------------------------------- */
/* Shared modal shell                                                          */
/* -------------------------------------------------------------------------- */

interface ModalShellProps {
  title: string;
  subtitle?: string;
  className?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

function ModalShell({ title, subtitle, className, onClose, children, footer }: ModalShellProps): ReactElement {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (!root.contains(document.activeElement)) root.focus({ preventScroll: true });
  }, []);

  return (
    <div
      ref={ref}
      className="modal-backdrop"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div className={`modal${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-header">
          <h2 className="modal-title">{title}</h2>
          {subtitle ? <div className="modal-subtitle">{subtitle}</div> : null}
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Reusable page thumbnail                                                     */
/* -------------------------------------------------------------------------- */

export function PageThumb({ pdf, pageIndex }: { pdf: PDFDocumentProxy; pageIndex: number }): ReactElement {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '200px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !pdf) return;
    let alive = true;
    let task: RenderTask | null = null;
    const run = async (): Promise<void> => {
      try {
        const page = await pdf.getPage(pageIndex + 1);
        if (!alive) return;
        const base = page.getViewport({ scale: 1, rotation: 0 });
        const scale = 150 / base.width;
        const viewport = page.getViewport({ scale, rotation: page.rotate ?? 0 });
        const canvas = canvasRef.current;
        if (!canvas || !alive) return;
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        task = page.render({
          canvas,
          canvasContext: ctx,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined
        });
        await task.promise;
      } catch {
        // Render cancelled or page unavailable; thumbnail stays blank.
      }
    };
    void run();
    return () => {
      alive = false;
      try {
        task?.cancel();
      } catch {
        // already finished
      }
    };
  }, [visible, pdf, pageIndex]);

  return (
    <div ref={wrapRef} className="page-thumb">
      <canvas ref={canvasRef} className="page-thumb-canvas" />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Password modal                                                              */
/* -------------------------------------------------------------------------- */

function PasswordModal(): ReactElement | null {
  const pending = useStore((s) => s.password);
  const loading = useStore((s) => s.loading);
  const submitPassword = useStore((s) => s.submitPassword);
  const cancelPassword = useStore((s) => s.cancelPassword);
  const [value, setValue] = useState('');

  if (!pending) return null;

  const submit = (): void => {
    if (!loading) void submitPassword(value);
  };

  return (
    <ModalShell
      title="PDF protegido con contraseña"
      subtitle={pending.name}
      onClose={() => {
        if (!loading) cancelPassword();
      }}
      footer={
        <>
          <button type="button" className="btn" disabled={loading} onClick={cancelPassword}>
            Cancelar
          </button>
          <button type="button" className="btn btn-primary" disabled={loading} onClick={submit}>
            Abrir
          </button>
        </>
      }
    >
      <input
        className="input"
        type="password"
        autoFocus
        placeholder="Contraseña"
        value={value}
        disabled={loading}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            submit();
          }
        }}
      />
      {pending.error ? <div className="modal-error">{pending.error}</div> : null}
    </ModalShell>
  );
}

/* -------------------------------------------------------------------------- */
/* Organize pages modal                                                        */
/* -------------------------------------------------------------------------- */

export function parsePageList(text: string, total: number): number[] {
  const out = new Set<number>();
  for (const raw of text.split(',')) {
    const part = raw.trim();
    if (!part) continue;
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    if (range) {
      let a = parseInt(range[1], 10);
      let b = parseInt(range[2], 10);
      if (a > b) [a, b] = [b, a];
      for (let n = a; n <= b; n++) {
        if (n >= 1 && n <= total) out.add(n - 1);
      }
      continue;
    }
    if (/^\d+$/.test(part)) {
      const n = parseInt(part, 10);
      if (n >= 1 && n <= total) out.add(n - 1);
    }
  }
  return [...out].sort((x, y) => x - y);
}

function IconBtn({
  title,
  disabled,
  onClick,
  children
}: {
  title: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}): ReactElement {
  return (
    <button type="button" className="icon-btn" title={title} aria-label={title} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

function PagesModal(): ReactElement | null {
  const pdf = useStore((s) => s.pdf);
  const bytes = useStore((s) => s.bytes);
  const numPages = useStore((s) => s.numPages);
  const [order, setOrder] = useState<number[]>(() => Array.from({ length: numPages }, (_, i) => i));
  const [rots, setRots] = useState<Record<number, number>>({});
  const [extractText, setExtractText] = useState('');
  const [extractError, setExtractError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!pdf || !bytes) return null;

  const close = (): void => {
    useStore.getState().setModal(null);
  };

  const rotateOne = (orig: number, delta: number): void => {
    setRots((prev) => ({
      ...prev,
      [orig]: ((((prev[orig] ?? 0) + delta) % 360) + 360) % 360
    }));
  };

  const rotateAll = (delta: number): void => {
    setRots((prev) => {
      const next: Record<number, number> = { ...prev };
      for (let i = 0; i < numPages; i++) next[i] = ((((next[i] ?? 0) + delta) % 360) + 360) % 360;
      return next;
    });
  };

  const swap = (pos: number, dir: -1 | 1): void => {
    setOrder((prev) => {
      const j = pos + dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[pos], next[j]] = [next[j], next[pos]];
      return next;
    });
  };

  const removeAt = (pos: number): void => {
    setOrder((prev) => prev.filter((_, i) => i !== pos));
  };

  const computeStaged = async (): Promise<{ finalBytes: Uint8Array; newAnnots: Annot[] } | null> => {
    const st = useStore.getState();
    if (!st.bytes) return null;
    try {
      let result = st.bytes;
      const identity = order.length === st.numPages && order.every((orig, i) => orig === i);
      if (!identity) result = await reorderPages(result, order);
      const rotations: Array<{ index: number; delta: number }> = [];
      order.forEach((orig, pos) => {
        const delta = rots[orig] ?? 0;
        if (((delta % 360) + 360) % 360 !== 0) rotations.push({ index: pos, delta });
      });
      if (rotations.length > 0) result = await rotatePages(result, rotations);
      const newAnnots = st.annots
        .map((a) => ({ annot: a, page: order.indexOf(a.page) }))
        .filter((x) => x.page >= 0)
        .map(({ annot, page }) => ({ ...annot, page }) as Annot);
      return { finalBytes: result, newAnnots };
    } catch (err) {
      useStore.getState().showToast(`No se pudieron aplicar los cambios: ${errorMessage(err)}`, 'error');
      return null;
    }
  };

  const commitStaged = async (staged: { finalBytes: Uint8Array; newAnnots: Annot[] }): Promise<void> => {
    const st = useStore.getState();
    await st.loadWorking(staged.finalBytes, staged.newAnnots, true);
    useStore.getState().setDirty(true);
  };

  const apply = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const staged = await computeStaged();
      if (!staged) return;
      await commitStaged(staged);
      const st = useStore.getState();
      st.setModal(null);
      st.showToast('Páginas actualizadas');
    } catch (err) {
      useStore.getState().showToast(`No se pudieron aplicar los cambios: ${errorMessage(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const insertPdf = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const files = await window.pdfkc.openFile({ extensions: ['pdf'] });
      if (!files || files.length === 0) return;
      const st = useStore.getState();
      if (!st.bytes) return;
      const newBytes = await insertPages(st.bytes, files[0].data, st.numPages);
      await st.loadWorking(newBytes, st.annots, true);
      const cur = useStore.getState();
      cur.setDirty(true);
      cur.setModal(null);
      cur.showToast('Páginas insertadas');
    } catch (err) {
      useStore.getState().showToast(`No se pudieron insertar las páginas: ${errorMessage(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const mergePdfFiles = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const files = await window.pdfkc.openFile({ extensions: ['pdf'], multiple: true });
      if (!files || files.length === 0) return;
      const st = useStore.getState();
      if (!st.bytes) return;
      const merged = await mergePdfs([st.bytes, ...files.map((f) => f.data)]);
      await st.loadWorking(merged, st.annots, true);
      const cur = useStore.getState();
      cur.setDirty(true);
      cur.setModal(null);
      cur.showToast('PDFs combinados');
    } catch (err) {
      useStore.getState().showToast(`No se pudieron combinar los PDFs: ${errorMessage(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const extract = async (): Promise<void> => {
    if (busy) return;
    const indices = parsePageList(extractText, order.length);
    if (indices.length === 0) {
      setExtractError('Ingresá páginas válidas (p. ej. 1-3,5)');
      return;
    }
    setExtractError(null);
    setBusy(true);
    try {
      const before = useStore.getState();
      const staged = await computeStaged();
      if (!staged) return;
      await commitStaged(staged);
      const extracted = await extractPages(staged.finalBytes, indices);
      useStore.getState().setModal(null);
      const res = await window.pdfkc.saveAs({
        defaultName: `${baseName(before.name || 'documento')}-extraido.pdf`,
        data: extracted,
        filters: [{ name: 'Documento PDF', extensions: ['pdf'] }]
      });
      if (res) useStore.getState().showToast('Páginas extraídas');
    } catch (err) {
      useStore.getState().showToast(`No se pudieron extraer las páginas: ${errorMessage(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const split = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const before = useStore.getState();
      const staged = await computeStaged();
      if (!staged) return;
      await commitStaged(staged);
      const parts = await splitEachPage(staged.finalBytes);
      useStore.getState().setModal(null);
      const base = baseName(before.name || 'documento');
      const res = await window.pdfkc.saveFiles(
        parts.map((part, i) => ({ name: `${base}-pagina-${i + 1}.pdf`, data: part.data }))
      );
      if (res) useStore.getState().showToast(`Se guardaron ${parts.length} páginas`);
    } catch (err) {
      useStore.getState().showToast(`No se pudo dividir el PDF: ${errorMessage(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      title="Organizar páginas"
      subtitle="Reordená, rotá, quitá o insertá páginas antes de aplicar"
      className="pages-modal"
      onClose={() => {
        if (!busy) close();
      }}
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={close}>
            Cancelar
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void apply()}>
            Aplicar
          </button>
        </>
      }
    >
      <div className="pages-toolbar">
        <button type="button" className="btn" disabled={busy} onClick={() => rotateAll(-90)}>
          Rotar todas ⟲
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => rotateAll(90)}>
          Rotar todas ⟳
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => void insertPdf()}>
          Insertar PDF…
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => void split()}>
          Dividir en páginas…
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => void mergePdfFiles()}>
          Combinar PDFs…
        </button>
        <div className="extract-group">
          <input
            className="input extract-input"
            type="text"
            placeholder="Extraer: p. ej. 1-3,5"
            aria-label="Páginas a extraer"
            value={extractText}
            disabled={busy}
            onChange={(e) => {
              setExtractText(e.target.value);
              setExtractError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void extract();
              }
            }}
          />
          <button type="button" className="btn" disabled={busy} onClick={() => void extract()}>
            Extraer…
          </button>
        </div>
        {extractError ? <span className="inline-error">{extractError}</span> : null}
      </div>

      {order.length === 0 ? (
        <div className="sidebar-empty">No hay páginas</div>
      ) : (
        <div className="pages-grid">
          {order.map((orig, pos) => {
            const delta = rots[orig] ?? 0;
            return (
              <div key={orig} className="page-card">
                <div className="page-card-head">
                  <span>Página {pos + 1}</span>
                  {delta !== 0 ? <span>{delta}°</span> : null}
                </div>
                <div className="page-card-thumb">
                  <div className="page-card-thumb-inner" style={{ transform: `rotate(${delta}deg)` }}>
                    <PageThumb pdf={pdf} pageIndex={orig} />
                  </div>
                </div>
                <div className="page-card-actions">
                  <IconBtn title="Rotar izquierda" disabled={busy} onClick={() => rotateOne(orig, -90)}>
                    <span className="flip-x">
                      <svg className="icon" width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M20 12a8 8 0 11-2.3-5.6" />
                        <path d="M20 3v5h-5" />
                      </svg>
                    </span>
                  </IconBtn>
                  <IconBtn title="Rotar derecha" disabled={busy} onClick={() => rotateOne(orig, 90)}>
                    <svg className="icon" width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M20 12a8 8 0 11-2.3-5.6" />
                      <path d="M20 3v5h-5" />
                    </svg>
                  </IconBtn>
                  <IconBtn title="Mover antes" disabled={busy || pos === 0} onClick={() => swap(pos, -1)}>
                    ←
                  </IconBtn>
                  <IconBtn title="Mover después" disabled={busy || pos === order.length - 1} onClick={() => swap(pos, 1)}>
                    →
                  </IconBtn>
                  <IconBtn title="Quitar" disabled={busy || order.length <= 1} onClick={() => removeAt(pos)}>
                    <svg className="icon" width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M5 7h14" />
                      <path d="M9 7V4h6v3" />
                      <path d="M7 7l1 13h8l1-13" />
                    </svg>
                  </IconBtn>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ModalShell>
  );
}

/* -------------------------------------------------------------------------- */
/* Metadata modal                                                              */
/* -------------------------------------------------------------------------- */

interface MetaFields {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
}

function MetadataModal(): ReactElement | null {
  const bytes = useStore((s) => s.bytes);
  const [fields, setFields] = useState<MetaFields>({
    title: '',
    author: '',
    subject: '',
    keywords: '',
    creator: ''
  });
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const st = useStore.getState();
    if (!st.bytes) {
      setLoadingMeta(false);
      return;
    }
    setLoadingMeta(true);
    readMetadata(st.bytes)
      .then((meta) => {
        if (!alive) return;
        setFields({
          title: meta.title ?? '',
          author: meta.author ?? '',
          subject: meta.subject ?? '',
          keywords: meta.keywords ?? '',
          creator: meta.creator ?? ''
        });
        setLoadingMeta(false);
      })
      .catch((err) => {
        if (!alive) return;
        setLoadingMeta(false);
        useStore.getState().showToast(`No se pudieron leer las propiedades: ${errorMessage(err)}`, 'error');
      });
    return () => {
      alive = false;
    };
  }, [bytes]);

  if (!bytes) return null;

  const setField = (key: keyof MetaFields, value: string): void => {
    setFields((prev) => ({ ...prev, [key]: value }));
  };

  const save = async (): Promise<void> => {
    if (busy) return;
    const st = useStore.getState();
    if (!st.bytes) return;
    setBusy(true);
    try {
      const newBytes = await setMetadata(st.bytes, {
        title: fields.title,
        author: fields.author,
        subject: fields.subject,
        keywords: fields.keywords,
        creator: fields.creator
      });
      await st.loadWorking(newBytes, st.annots, true);
      const cur = useStore.getState();
      cur.setDirty(true);
      cur.setModal(null);
      cur.showToast('Propiedades guardadas');
    } catch (err) {
      useStore.getState().showToast(`No se pudieron guardar las propiedades: ${errorMessage(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      title="Propiedades del documento"
      className="metadata-modal"
      onClose={() => {
        if (!busy) useStore.getState().setModal(null);
      }}
      footer={
        <>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => useStore.getState().setModal(null)}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || loadingMeta}
            onClick={() => void save()}
          >
            Guardar
          </button>
        </>
      }
    >
      {loadingMeta ? (
        <div className="sidebar-empty">Cargando propiedades…</div>
      ) : (
        <>
          <div className="field">
            <label className="field-label" htmlFor="meta-title">
              Título
            </label>
            <input
              id="meta-title"
              className="input"
              value={fields.title}
              disabled={busy}
              onChange={(e) => setField('title', e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="meta-author">
              Autor
            </label>
            <input
              id="meta-author"
              className="input"
              value={fields.author}
              disabled={busy}
              onChange={(e) => setField('author', e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="meta-subject">
              Asunto
            </label>
            <input
              id="meta-subject"
              className="input"
              value={fields.subject}
              disabled={busy}
              onChange={(e) => setField('subject', e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="meta-keywords">
              Palabras clave
            </label>
            <input
              id="meta-keywords"
              className="input"
              placeholder="separadas por coma"
              value={fields.keywords}
              disabled={busy}
              onChange={(e) => setField('keywords', e.target.value)}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="meta-creator">
              Creador
            </label>
            <input
              id="meta-creator"
              className="input"
              value={fields.creator}
              disabled={busy}
              onChange={(e) => setField('creator', e.target.value)}
            />
          </div>
        </>
      )}
    </ModalShell>
  );
}

/* -------------------------------------------------------------------------- */
/* Signature modal                                                             */
/* -------------------------------------------------------------------------- */

const SIG_W = 520;
const SIG_H = 180;

function SignatureModal(): ReactElement {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dprRef = useRef(1);
  const drawingRef = useRef(false);
  const lastRef = useRef<{ x: number; y: number } | null>(null);
  const [hasInk, setHasInk] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    dprRef.current = dpr;
    canvas.width = Math.round(SIG_W * dpr);
    canvas.height = Math.round(SIG_H * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, SIG_W, SIG_H);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    setHasInk(false);
  }, []);

  const pointFromEvent = (e: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * SIG_W,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * SIG_H
    };
  };

  const clear = (): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = dprRef.current;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, SIG_W, SIG_H);
    ctx.restore();
    setHasInk(false);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    e.preventDefault();
    const canvas = e.currentTarget;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // capture is best-effort
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const p = pointFromEvent(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 0.01, p.y + 0.01);
    ctx.stroke();
    lastRef.current = p;
    drawingRef.current = true;
    setHasInk(true);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (!drawingRef.current) return;
    const ctx = e.currentTarget.getContext('2d');
    if (!ctx) return;
    const p = pointFromEvent(e);
    const last = lastRef.current ?? p;
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    lastRef.current = p;
  };

  const endStroke = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // pointer not captured
    }
  };

  const insert = (): void => {
    if (!hasInk) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const st = useStore.getState();
    const meta = st.pagesMeta[st.currentPage];
    if (!meta) return;
    const dataUrl = canvas.toDataURL('image/png');
    const width = 150;
    const height = 150 * (canvas.height / canvas.width);
    const x = Math.max(0, (meta.width - width) / 2);
    const y = meta.height * 0.62;
    st.addAnnot({
      id: uid(),
      page: st.currentPage,
      kind: 'image',
      x,
      y,
      w: width,
      h: height,
      dataUrl
    });
    st.setTool('select');
    st.setModal(null);
    st.showToast('Firma insertada');
  };

  return (
    <ModalShell
      title="Firma"
      subtitle="Dibujá su firma dentro del recuadro"
      className="signature-modal"
      onClose={() => useStore.getState().setModal(null)}
      footer={
        <>
          <button type="button" className="btn" onClick={clear}>
            Borrar
          </button>
          <button type="button" className="btn" onClick={() => useStore.getState().setModal(null)}>
            Cancelar
          </button>
          <button type="button" className="btn btn-primary" disabled={!hasInk} onClick={insert}>
            Insertar firma
          </button>
        </>
      }
    >
      <canvas
        ref={canvasRef}
        className="signature-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endStroke}
        onPointerCancel={endStroke}
      />
    </ModalShell>
  );
}

/* -------------------------------------------------------------------------- */
/* Root overlays                                                               */
/* -------------------------------------------------------------------------- */

export function Overlays(): ReactElement {
  const password = useStore((s) => s.password);
  const modal = useStore((s) => s.modal);
  return (
    <>
      {password ? <PasswordModal /> : null}
      {modal === 'pages' ? <PagesModal /> : null}
      {modal === 'metadata' ? <MetadataModal /> : null}
      {modal === 'signature' ? <SignatureModal /> : null}
      {modal === 'forms' ? <FormsModal /> : null}
      {modal === 'ocr' ? <OcrModal /> : null}
      {modal === 'compress' ? <CompressModal /> : null}
      {modal === 'compare' ? <CompareModal /> : null}
      {modal === 'edittext' ? <EditTextModal /> : null}
    </>
  );
}
