import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { replaceTextRun } from '@shared/pdf/edittext';
import { useStore } from '../store';
import { errorMessage } from '../lib/pdf';

function initSize(v: number | undefined): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 12;
  return Math.round(Math.max(4, Math.min(200, n)) * 100) / 100;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return { r: 0, g: 0, b: 0 };
  const n = parseInt(m[1], 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

export function EditTextModal(): ReactElement | null {
  const target = useStore((s) => s.editingRun);
  const setModal = useStore((s) => s.setModal);
  const [text, setText] = useState(target?.run.text ?? '');
  const [fontSize, setFontSize] = useState(initSize(target?.run.fontSize));
  const [color, setColor] = useState('#000000');
  const [bold, setBold] = useState(target?.run.bold ?? false);
  const [italic, setItalic] = useState(target?.run.italic ?? false);
  const [underline, setUnderline] = useState(false);
  const [strike, setStrike] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setText(target?.run.text ?? '');
    setFontSize(initSize(target?.run.fontSize));
    setColor('#000000');
    setBold(target?.run.bold ?? false);
    setItalic(target?.run.italic ?? false);
    setUnderline(false);
    setStrike(false);
    setError(null);
  }, [target]);

  if (!target) return null;

  const close = (): void => {
    if (busy) return;
    setModal(null);
    useStore.getState().setEditingRun(null);
  };

  const apply = async (remove: boolean): Promise<void> => {
    const st = useStore.getState();
    if (!st.bytes) return;
    setBusy(true);
    setError(null);
    try {
      const out = await replaceTextRun(
        st.bytes,
        target.page,
        target.run.index,
        remove ? '' : text,
        remove
          ? undefined
          : {
              fontSize: Math.max(4, Math.min(200, fontSize)),
              color: hexToRgb(color),
              bold,
              italic,
              underline,
              strike
            }
      );
      await st.loadWorking(out, st.annots, true);
      useStore.getState().setDirty(true);
      useStore.getState().setModal(null);
      useStore.getState().setEditingRun(null);
      useStore.getState().showToast(remove ? 'Texto eliminado de la página' : 'Texto actualizado');
    } catch (err) {
      setError(errorMessage(err));
      useStore.getState().showToast(`No se pudo editar el texto: ${errorMessage(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          e.preventDefault();
          close();
        }
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Editar texto"
        style={{ width: 'min(560px, 92vw)' }}
      >
        <div className="modal-header">
          <h2 className="modal-title">Editar texto</h2>
          <div className="modal-subtitle">
            Página {target.page + 1} · texto existente del documento
          </div>
        </div>
        <div className="modal-body">
          <div className="field">
            <label className="field-label">Texto</label>
            <textarea
              className="input"
              rows={3}
              value={text}
              autoFocus
              disabled={busy}
              style={{
                resize: 'vertical',
                fontFamily: 'inherit',
                fontWeight: bold ? 700 : 400,
                fontStyle: italic ? 'italic' : 'normal',
                textDecorationLine:
                  [underline ? 'underline' : '', strike ? 'line-through' : '']
                    .filter(Boolean)
                    .join(' ') || undefined
              }}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void apply(false);
                }
              }}
            />
          </div>
          <div style={{ display: 'flex', gap: 14, alignItems: 'flex-end' }}>
            <div className="field" style={{ flex: 1 }}>
              <label className="field-label">Tamaño (pt)</label>
              <input
                className="input"
                type="number"
                min={4}
                max={200}
                step={0.25}
                value={fontSize}
                disabled={busy}
                onChange={(e) => setFontSize(Number(e.target.value) || 12)}
              />
            </div>
            <div className="field">
              <label className="field-label">Color</label>
              <input
                type="color"
                value={color}
                disabled={busy}
                style={{ width: 48, height: 32, padding: 2, background: 'transparent', border: '1px solid var(--border, #2e3340)', borderRadius: 6 }}
                onChange={(e) => setColor(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label">Estilo</label>
              <div className="chips" role="group" aria-label="Estilo de texto">
                <button
                  type="button"
                  className={`chip${bold ? ' active' : ''}`}
                  title="Negrita"
                  aria-label="Negrita"
                  aria-pressed={bold}
                  style={{ fontWeight: 700, height: 32, minWidth: 32 }}
                  disabled={busy}
                  onClick={() => setBold((v) => !v)}
                >
                  N
                </button>
                <button
                  type="button"
                  className={`chip${italic ? ' active' : ''}`}
                  title="Cursiva"
                  aria-label="Cursiva"
                  aria-pressed={italic}
                  style={{ fontStyle: 'italic', height: 32, minWidth: 32 }}
                  disabled={busy}
                  onClick={() => setItalic((v) => !v)}
                >
                  I
                </button>
                <button
                  type="button"
                  className={`chip${underline ? ' active' : ''}`}
                  title="Subrayado"
                  aria-label="Subrayado"
                  aria-pressed={underline}
                  style={{ textDecoration: 'underline', height: 32, minWidth: 32 }}
                  disabled={busy}
                  onClick={() => setUnderline((v) => !v)}
                >
                  U
                </button>
                <button
                  type="button"
                  className={`chip${strike ? ' active' : ''}`}
                  title="Tachado"
                  aria-label="Tachado"
                  aria-pressed={strike}
                  style={{ textDecoration: 'line-through', height: 32, minWidth: 32 }}
                  disabled={busy}
                  onClick={() => setStrike((v) => !v)}
                >
                  S
                </button>
              </div>
            </div>
          </div>
          <p className="muted" style={{ fontSize: 12.5, lineHeight: 1.45 }}>
            El texto original se elimina del contenido del PDF y se reemplaza por el nuevo texto en la misma
            posición (variantes de Helvetica según el estilo). Usá «Quitar texto» para borrarlo de la página.
          </p>
          {error ? <div className="modal-error">{error}</div> : null}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={close} disabled={busy}>
            Cancelar
          </button>
          <button type="button" className="btn danger" onClick={() => void apply(true)} disabled={busy}>
            Quitar texto
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void apply(false)} disabled={busy}>
            {busy ? 'Aplicando…' : 'Aplicar'}
          </button>
        </div>
      </div>
    </div>
  );
}
