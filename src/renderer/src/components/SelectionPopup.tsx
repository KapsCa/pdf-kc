import type { ReactElement } from 'react';
import type { Annot } from '@shared/types';
import { useStore } from '../store';
import { uid } from '../lib/bytes';

type UnderlineKind = 'underline' | 'strikeout';

export function SelectionPopup(): ReactElement | null {
  const popup = useStore((s) => s.selectionPopup);

  if (!popup) return null;

  const apply = (kind: 'highlight' | UnderlineKind): void => {
    const st = useStore.getState();
    const annot: Annot =
      kind === 'highlight'
        ? {
            id: uid(),
            page: popup.page,
            kind: 'highlight',
            rects: popup.rects,
            color: st.style.highlightColor,
            opacity: 0.4
          }
        : {
            id: uid(),
            page: popup.page,
            kind,
            rects: popup.rects,
            color: st.style.color
          };
    st.addAnnot(annot);
    window.getSelection()?.removeAllRanges();
    st.setSelectionPopup(null);
  };

  const copy = (): void => {
    const selection = window.getSelection();
    const text = selection?.toString() ?? '';
    const finish = (): void => {
      window.getSelection()?.removeAllRanges();
      useStore.getState().setSelectionPopup(null);
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      void navigator.clipboard
        .writeText(text)
        .then(() => {
          finish();
          useStore.getState().showToast('Texto copiado');
        })
        .catch(() => {
          finish();
          useStore.getState().showToast('No se pudo copiar el texto', 'error');
        });
    } else {
      finish();
      useStore.getState().showToast('No se pudo copiar el texto', 'error');
    }
  };

  return (
    <div
      className="selection-popup"
      style={{ left: popup.x, top: popup.y, transform: 'translate(-100%, -120%)' }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <button type="button" onClick={() => apply('highlight')}>
        Resaltar
      </button>
      <button type="button" onClick={() => apply('underline')}>
        Subrayar
      </button>
      <button type="button" onClick={() => apply('strikeout')}>
        Tachar
      </button>
      <button type="button" onClick={copy}>
        Copiar
      </button>
    </div>
  );
}
