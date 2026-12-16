import { useEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { FormFieldInfo } from '@shared/types';
import { fillFormFields, listFormFields } from '@shared/pdf/forms';
import { addSearchableText } from '@shared/pdf/ocr';
import { useStore } from '../store';
import { errorMessage, loadPdfDocument } from '../lib/pdf';
import { formatSize, compressLossless, compressRaster } from '../lib/moreActions';
import { recognizePdfPages } from '../lib/ocr';

/* -------------------------------------------------------------------------- */
/* Modal shell                                                                 */
/* -------------------------------------------------------------------------- */

interface ShellProps {
  title: string;
  subtitle?: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

function Shell({ title, subtitle, wide, onClose, children, footer }: ShellProps): ReactElement {
  return (
    <div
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
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ width: wide ? 'min(760px, 94vw)' : 'min(540px, 92vw)', maxHeight: '88vh' }}
      >
        <div className="modal-header">
          <h2 className="modal-title">{title}</h2>
          {subtitle ? <div className="modal-subtitle">{subtitle}</div> : null}
        </div>
        <div className="modal-body" style={{ overflowY: 'auto' }}>
          {children}
        </div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Forms                                                                       */
/* -------------------------------------------------------------------------- */

export function FormsModal(): ReactElement {
  const bytes = useStore((s) => s.bytes);
  const setModal = useStore((s) => s.setModal);
  const [fields, setFields] = useState<FormFieldInfo[] | null>(null);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [flatten, setFlatten] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!bytes) return;
    void listFormFields(bytes)
      .then((fs) => {
        if (!alive) return;
        setFields(fs);
        const v: Record<string, string | boolean> = {};
        for (const f of fs) {
          v[f.name] = f.type === 'checkbox' ? f.value === true : typeof f.value === 'string' ? f.value : '';
        }
        setValues(v);
      })
      .catch((err) => {
        if (!alive) return;
        setFields([]);
        useStore.getState().showToast(`No se pudieron leer los campos: ${errorMessage(err)}`, 'error');
      });
    return () => {
      alive = false;
    };
  }, [bytes]);

  const close = (): void => {
    if (!busy) setModal(null);
  };

  const apply = async (): Promise<void> => {
    const st = useStore.getState();
    if (!st.bytes) return;
    setBusy(true);
    try {
      const out = await fillFormFields(st.bytes, values, flatten);
      await st.loadWorking(out, st.annots, true);
      useStore.getState().setDirty(true);
      useStore.getState().setModal(null);
      useStore.getState().showToast('Formulario aplicado');
    } catch (err) {
      useStore.getState().showToast(`No se pudo aplicar el formulario: ${errorMessage(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const editable = (fields ?? []).filter((f) => f.type !== 'button' && f.type !== 'unsupported');

  return (
    <Shell
      title="Formularios"
      subtitle="Completá los campos del PDF y aplicalos al documento"
      wide
      onClose={close}
      footer={
        <>
          <button type="button" className="btn" onClick={close} disabled={busy}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void apply()}
            disabled={busy || editable.length === 0}
          >
            {busy ? 'Aplicando…' : 'Aplicar'}
          </button>
        </>
      }
    >
      {fields === null ? (
        <div className="muted">Leyendo campos del formulario…</div>
      ) : fields.length === 0 ? (
        <div className="muted">Este PDF no tiene campos de formulario.</div>
      ) : (
        <>
          {fields.map((f) => {
            const value = values[f.name];
            const isEditable = (f.type === 'text' || f.type === 'checkbox' || f.type === 'dropdown' || f.type === 'radio' || f.type === 'optionlist') && !f.readOnly;
            return (
              <div className="field" key={f.name}>
                <label className="field-label">
                  {f.name}
                  <span className="field-type">{fieldTypeLabel(f.type)}</span>
                </label>
                {f.type === 'text' ? (
                  <input
                    className="input"
                    type="text"
                    value={String(value ?? '')}
                    disabled={!isEditable}
                    onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                  />
                ) : f.type === 'checkbox' ? (
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={value === true}
                      disabled={!isEditable}
                      onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.checked }))}
                    />
                    <span>{value === true ? 'Marcado' : 'Sin marcar'}</span>
                  </label>
                ) : f.type === 'dropdown' || f.type === 'radio' || f.type === 'optionlist' ? (
                  <select
                    className="input"
                    value={String(value ?? '')}
                    disabled={!isEditable}
                    onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                  >
                    <option value="">—</option>
                    {(f.options ?? []).map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="muted">{f.readOnly ? 'Campo de solo lectura' : 'Tipo no editable'}</div>
                )}
              </div>
            );
          })}
          <label className="check-row" style={{ marginTop: 10 }}>
            <input type="checkbox" checked={flatten} onChange={(e) => setFlatten(e.target.checked)} />
            <span>Aplanar campos al aplicar (se fijan al contenido de la página)</span>
          </label>
        </>
      )}
    </Shell>
  );
}

function fieldTypeLabel(type: FormFieldInfo['type']): string {
  switch (type) {
    case 'text':
      return 'texto';
    case 'checkbox':
      return 'casilla';
    case 'dropdown':
      return 'lista';
    case 'radio':
      return 'opción';
    case 'optionlist':
      return 'lista múltiple';
    case 'button':
      return 'botón';
    default:
      return 'no soportado';
  }
}

/* -------------------------------------------------------------------------- */
/* OCR                                                                         */
/* -------------------------------------------------------------------------- */

export function OcrModal(): ReactElement {
  const setModal = useStore((s) => s.setModal);
  const [scope, setScope] = useState<'all' | 'current'>('all');
  const [langs, setLangs] = useState<'spa' | 'eng' | 'spa+eng'>(() =>
    navigator.language?.toLowerCase().startsWith('es') ? 'spa' : 'eng'
  );
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ text: string; pct: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelled = useRef(false);

  const close = (): void => {
    if (!busy) setModal(null);
  };

  const start = async (): Promise<void> => {
    const st = useStore.getState();
    if (!st.pdf || !st.bytes) return;
    cancelled.current = false;
    setBusy(true);
    setError(null);
    const pages = scope === 'all' ? Array.from({ length: st.numPages }, (_, i) => i) : [st.currentPage];
    const langList = langs === 'spa+eng' ? ['spa', 'eng'] : [langs];
    try {
      const results = await recognizePdfPages(st.pdf, pages, langList, (info) => {
        const pageNo = info.pageIndex + 1;
        setProgress({
          text: `${info.status} · página ${pageNo}`,
          pct: Math.round(((Math.max(0, pages.indexOf(info.pageIndex)) + info.progress) / pages.length) * 100)
        });
      });
      if (cancelled.current) return;
      setProgress({ text: 'Generando capa de texto…', pct: 95 });
      const current = useStore.getState();
      if (!current.bytes) return;
      const out = await addSearchableText(current.bytes, results);
      await current.loadWorking(out, current.annots, true);
      useStore.getState().setDirty(true);
      useStore.getState().setModal(null);
      useStore.getState().showToast(`OCR listo: ${results.length} página(s) con texto seleccionable`);
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      useStore.getState().showToast(`OCR falló: ${message}`, 'error');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <Shell
      title="Reconocer texto (OCR)"
      subtitle="Agrega una capa de texto invisible sobre páginas escaneadas para poder buscar y copiar"
      onClose={close}
      footer={
        <>
          <button type="button" className="btn" onClick={close} disabled={busy}>
            Cancelar
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void start()} disabled={busy}>
            {busy ? 'Reconociendo…' : 'Iniciar OCR'}
          </button>
        </>
      }
    >
      <div className="field">
        <label className="field-label">Páginas</label>
        <select className="input" value={scope} disabled={busy} onChange={(e) => setScope(e.target.value as 'all' | 'current')}>
          <option value="all">Todas las páginas</option>
          <option value="current">Solo la página actual</option>
        </select>
      </div>
      <div className="field">
        <label className="field-label">Idioma del texto</label>
        <select className="input" value={langs} disabled={busy} onChange={(e) => setLangs(e.target.value as 'spa' | 'eng' | 'spa+eng')}>
          <option value="spa">Español</option>
          <option value="eng">Inglés</option>
          <option value="spa+eng">Español + Inglés</option>
        </select>
      </div>
      <p className="muted" style={{ fontSize: 12.5, lineHeight: 1.45 }}>
        El OCR se ejecuta localmente con Tesseract (sin conexión). Las páginas originales no cambian de aspecto; el
        texto reconocido queda encima, invisible, para que el documento sea buscable y seleccionable.
      </p>
      {busy && progress ? (
        <div className="progress-wrap">
          <div className="progress-label">{progress.text}</div>
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${Math.min(100, Math.max(3, progress.pct))}%` }} />
          </div>
        </div>
      ) : null}
      {error ? <div className="modal-error">{error}</div> : null}
    </Shell>
  );
}

/* -------------------------------------------------------------------------- */
/* Compress                                                                    */
/* -------------------------------------------------------------------------- */

export function CompressModal(): ReactElement {
  const bytes = useStore((s) => s.bytes);
  const setModal = useStore((s) => s.setModal);
  const [mode, setMode] = useState<'lossless' | 'raster'>('lossless');
  const [dpi, setDpi] = useState(150);
  const [quality, setQuality] = useState(72);
  const [busy, setBusy] = useState(false);

  const close = (): void => {
    if (!busy) setModal(null);
  };

  const apply = async (): Promise<boolean> => {
    setBusy(true);
    try {
      const ok = mode === 'lossless' ? await compressLossless() : await compressRaster(dpi, quality / 100);
      if (ok) setModal(null);
      return ok;
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell
      title="Comprimir PDF"
      subtitle="Reducí el tamaño del archivo"
      onClose={close}
      footer={
        <>
          <button type="button" className="btn" onClick={close} disabled={busy}>
            Cancelar
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void apply()} disabled={busy || !bytes}>
            {busy ? 'Comprimiendo…' : 'Comprimir'}
          </button>
        </>
      }
    >
      {bytes ? <p className="muted" style={{ fontSize: 12.5 }}>Tamaño actual: {formatSize(bytes.byteLength)}</p> : null}
      <div className="field">
        <label className="radio-row">
          <input type="radio" name="cmp-mode" checked={mode === 'lossless'} disabled={busy} onChange={() => setMode('lossless')} />
          <span>
            <strong>Limpieza de estructura (sin pérdida)</strong>
            <br />
            <span className="muted">Reescribe el archivo con objetos comprimidos. Conserva texto, vectores y calidad.</span>
          </span>
        </label>
        <label className="radio-row">
          <input type="radio" name="cmp-mode" checked={mode === 'raster'} disabled={busy} onChange={() => setMode('raster')} />
          <span>
            <strong>Rasterizar a JPEG</strong>
            <br />
            <span className="muted">
              Convierte cada página en una imagen: reduce mucho el tamaño en escaneos, pero el texto deja de ser
              seleccionable y las anotaciones quedan fijas.
            </span>
          </span>
        </label>
      </div>
      {mode === 'raster' ? (
        <>
          <div className="field">
            <label className="field-label">Resolución</label>
            <select className="input" value={dpi} disabled={busy} onChange={(e) => setDpi(Number(e.target.value))}>
              <option value={96}>96 DPI (máxima compresión)</option>
              <option value={120}>120 DPI</option>
              <option value={150}>150 DPI (equilibrado)</option>
              <option value={200}>200 DPI (buena calidad)</option>
            </select>
          </div>
          <div className="field">
            <label className="field-label">Calidad JPEG: {quality}%</label>
            <input
              className="input"
              type="range"
              min={30}
              max={95}
              step={1}
              value={quality}
              disabled={busy}
              onChange={(e) => setQuality(Number(e.target.value))}
            />
          </div>
        </>
      ) : null}
    </Shell>
  );
}

/* -------------------------------------------------------------------------- */
/* Compare                                                                     */
/* -------------------------------------------------------------------------- */

interface CompareRow {
  page: number;
  status: 'same' | 'different' | 'current-only' | 'other-only';
  aSnippet?: string;
  bSnippet?: string;
}

async function pageTexts(pdf: PDFDocumentProxy): Promise<string[]> {
  const out: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const items = content.items as unknown as Array<{ str?: string }>;
    out.push(items.map((i) => i.str ?? '').join(' ').replace(/\s+/g, ' ').trim());
  }
  return out;
}

function snippetDiff(a: string, b: string): { aSnippet: string; bSnippet: string } {
  let i = 0;
  const min = Math.min(a.length, b.length);
  while (i < min && a[i] === b[i]) i++;
  const start = Math.max(0, i - 30);
  return {
    aSnippet: (start > 0 ? '…' : '') + a.slice(start, i + 45),
    bSnippet: (start > 0 ? '…' : '') + b.slice(start, i + 45)
  };
}

export function CompareModal(): ReactElement {
  const setModal = useStore((s) => s.setModal);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ otherName: string; rows: CompareRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const close = (): void => {
    if (!busy) setModal(null);
  };

  const choose = async (): Promise<void> => {
    setError(null);
    setBusy(true);
    let other: PDFDocumentProxy | null = null;
    try {
      const files = await window.pdfkc.openFile({ extensions: ['pdf'] });
      if (!files || files.length === 0) return;
      const st = useStore.getState();
      if (!st.pdf) return;
      other = await loadPdfDocument(files[0].data);
      const [currentTexts, otherTexts] = await Promise.all([pageTexts(st.pdf), pageTexts(other)]);
      const max = Math.max(currentTexts.length, otherTexts.length);
      const rows: CompareRow[] = [];
      for (let p = 0; p < max; p++) {
        const a = currentTexts[p];
        const b = otherTexts[p];
        if (a === undefined) rows.push({ page: p, status: 'other-only' });
        else if (b === undefined) rows.push({ page: p, status: 'current-only' });
        else if (a === b) rows.push({ page: p, status: 'same' });
        else rows.push({ page: p, status: 'different', ...snippetDiff(a, b) });
      }
      setResult({ otherName: files[0].name, rows });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      if (other) void other.destroy().catch(() => undefined);
      setBusy(false);
    }
  };

  const statusLabel: Record<CompareRow['status'], string> = {
    same: 'Igual',
    different: 'Diferente',
    'current-only': 'Solo en el actual',
    'other-only': 'Solo en el otro'
  };

  return (
    <Shell
      title="Comparar documentos"
      subtitle="Compara el texto de este PDF contra otro archivo, página por página"
      wide
      onClose={close}
      footer={
        <>
          <button type="button" className="btn" onClick={close} disabled={busy}>
            Cerrar
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void choose()} disabled={busy}>
            {busy ? 'Comparando…' : 'Elegir PDF a comparar…'}
          </button>
        </>
      }
    >
      <p className="muted" style={{ fontSize: 12.5, lineHeight: 1.45 }}>
        Se comparan los textos extraíbles de cada página (no los cambios puramente visuales).
      </p>
      {result ? (
        <>
          <div className="compare-head">
            Contra: <strong>{result.otherName}</strong>
          </div>
          <div className="compare-list">
            {result.rows.map((r) => (
              <div key={r.page} className={`compare-row status-${r.status}`}>
                <div className="compare-page">Página {r.page + 1}</div>
                <div className="compare-status">{statusLabel[r.status]}</div>
                {r.status === 'different' ? (
                  <div className="compare-snippets">
                    <div>Actual: {r.aSnippet || '(sin texto)'}</div>
                    <div>Otro: {r.bSnippet || '(sin texto)'}</div>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </>
      ) : null}
      {error ? <div className="modal-error">{error}</div> : null}
    </Shell>
  );
}
