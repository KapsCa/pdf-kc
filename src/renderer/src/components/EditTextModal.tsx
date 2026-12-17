import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { replaceTextRun } from '@shared/pdf/edittext';
import { useStore } from '../store';
import { errorMessage } from '../lib/pdf';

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
  const [fontSize, setFontSize] = useState(Math.max(4, Math.round(target?.run.fontSize ?? 12)));
  const [color, setColor] = useState('#111827');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setText(target?.run.text ?? '');
    setFontSize(Math.max(4, Math.round(target?.run.fontSize ?? 12)));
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
        remove ? undefined : { fontSize: Math.max(4, Math.min(200, fontSize)), color: hexToRgb(color) }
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
              style={{ resize: 'vertical', fontFamily: 'inherit' }}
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
          </div>
          <p className="muted" style={{ fontSize: 12.5, lineHeight: 1.45 }}>
            El texto original se elimina del contenido del PDF y se reemplaza por el nuevo texto en la misma
            posición (fuente Helvetica). Usá «Quitar texto» para borrarlo de la página.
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
