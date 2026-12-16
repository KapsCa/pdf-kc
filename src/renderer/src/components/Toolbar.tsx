import type { ReactElement } from 'react';
import { Icon, type IconName } from './Icon';
import { useStore, type Tool } from '../store';
import { openPdfDialog, saveDoc, exportCurrentPagePng, printDoc } from '../lib/actions';
import { exportAllPagesPng } from '../lib/moreActions';
import { bytesToBase64, fileExt, uid } from '../lib/bytes';
import { errorMessage } from '../lib/pdf';

const TOOLS: Array<{ tool: Tool; icon: IconName; label: string; title: string }> = [
  { tool: 'select', icon: 'select', label: 'Seleccionar', title: 'Seleccionar (V)' },
  { tool: 'pan', icon: 'pan', label: 'Mover vista', title: 'Mover vista (H)' },
  { tool: 'text', icon: 'text', label: 'Texto', title: 'Texto (T)' },
  { tool: 'note', icon: 'note', label: 'Nota', title: 'Nota (N)' },
  { tool: 'ink', icon: 'pen', label: 'Lápiz', title: 'Lápiz (P)' },
  { tool: 'rect', icon: 'rect', label: 'Rectángulo', title: 'Rectángulo (R)' },
  { tool: 'ellipse', icon: 'ellipse', label: 'Elipse', title: 'Elipse (E)' },
  { tool: 'line', icon: 'line', label: 'Línea', title: 'Línea (L)' },
  { tool: 'arrow', icon: 'arrow', label: 'Flecha', title: 'Flecha (A)' },
  { tool: 'redact', icon: 'redact', label: 'Redactar', title: 'Redactar (D)' },
  { tool: 'edittext', icon: 'edittext', label: 'Editar texto', title: 'Editar texto existente (X)' }
];

export function Toolbar(): ReactElement {
  const bytes = useStore((s) => s.bytes);
  const tool = useStore((s) => s.tool);
  const zoom = useStore((s) => s.zoom);
  const fitMode = useStore((s) => s.fitMode);
  const sidebar = useStore((s) => s.sidebar);
  const pastLen = useStore((s) => s.past.length);
  const futureLen = useStore((s) => s.future.length);

  const insertImage = async (): Promise<void> => {
    try {
      const files = await window.pdfkc.openFile({ extensions: ['png', 'jpg', 'jpeg'] });
      if (!files || files.length === 0) return;
      const file = files[0];
      const ext = fileExt(file.name);
      const mime = ext === 'png' ? 'png' : 'jpeg';
      const dataUrl = `data:image/${mime};base64,${bytesToBase64(file.data)}`;
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('No se pudo leer la imagen'));
        img.src = dataUrl;
      });
      const st = useStore.getState();
      const meta = st.pagesMeta[st.currentPage];
      if (!meta) throw new Error('La página actual no está disponible');
      const naturalW = img.naturalWidth || 1;
      const naturalH = img.naturalHeight || 1;
      const w = Math.min(meta.width * 0.5, naturalW * 0.75);
      const h = w * (naturalH / naturalW);
      const x = (meta.width - w) / 2;
      const y = meta.height / 3;
      st.addAnnot({
        id: uid(),
        page: st.currentPage,
        kind: 'image',
        x,
        y,
        w,
        h,
        dataUrl
      });
      st.setTool('select');
    } catch (err) {
      useStore.getState().showToast(`No se pudo insertar la imagen: ${errorMessage(err)}`, 'error');
    }
  };

  const st = useStore.getState();

  return (
    <div className="toolbar">
      <span className="brand">PDF-KC</span>

      <button type="button" className="icon-btn" title="Abrir PDF" onClick={() => void openPdfDialog()}>
        <Icon name="folder" />
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Guardar"
        disabled={!bytes}
        onClick={() => void saveDoc(false)}
      >
        <Icon name="save" />
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Guardar como…"
        disabled={!bytes}
        onClick={() => void saveDoc(true)}
      >
        <Icon name="saveAs" />
      </button>

      <span className="sep" />

      {TOOLS.map((t) => (
        <button
          key={t.tool}
          type="button"
          className={`icon-btn${tool === t.tool ? ' active' : ''}`}
          title={t.title}
          aria-label={t.label}
          disabled={!bytes}
          onClick={() => st.setTool(t.tool)}
        >
          <Icon name={t.icon} />
        </button>
      ))}

      <span className="sep" />

      <button
        type="button"
        className="icon-btn"
        title="Insertar imagen"
        disabled={!bytes}
        onClick={() => void insertImage()}
      >
        <Icon name="image" />
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Insertar firma"
        disabled={!bytes}
        onClick={() => st.setModal('signature')}
      >
        <Icon name="signature" />
      </button>

      <span className="sep" />

      <button
        type="button"
        className="icon-btn"
        title="Alejar"
        disabled={!bytes}
        onClick={() => st.setZoom(st.zoom / 1.15)}
      >
        <Icon name="zoomOut" />
      </button>
      <button
        type="button"
        className="icon-btn zoom-value"
        title="Restablecer zoom al 100%"
        disabled={!bytes}
        onClick={() => st.setZoom(1)}
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Acercar"
        disabled={!bytes}
        onClick={() => st.setZoom(st.zoom * 1.15)}
      >
        <Icon name="zoomIn" />
      </button>
      <button
        type="button"
        className={`icon-btn${fitMode === 'fit-width' ? ' active' : ''}`}
        title="Ajustar al ancho"
        disabled={!bytes}
        onClick={() => st.setFit('fit-width')}
      >
        <Icon name="fitWidth" />
      </button>
      <button
        type="button"
        className={`icon-btn${fitMode === 'fit-page' ? ' active' : ''}`}
        title="Ajustar a la página"
        disabled={!bytes}
        onClick={() => st.setFit('fit-page')}
      >
        <Icon name="fitPage" />
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Rotar vista"
        disabled={!bytes}
        onClick={() => st.rotateView(90)}
      >
        <Icon name="rotate" />
      </button>

      <span className="sep" />

      <button
        type="button"
        className="icon-btn"
        title="Deshacer"
        disabled={pastLen === 0}
        onClick={() => st.undo()}
      >
        <Icon name="undo" />
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Rehacer"
        disabled={futureLen === 0}
        onClick={() => st.redo()}
      >
        <Icon name="redo" />
      </button>

      <span className="sep" />

      <button
        type="button"
        className={`icon-btn${sidebar === 'thumbs' ? ' active' : ''}`}
        title="Panel lateral"
        disabled={!bytes}
        onClick={() => st.setSidebar('thumbs')}
      >
        <Icon name="sidebar" />
      </button>
      <button
        type="button"
        className={`icon-btn${sidebar === 'search' ? ' active' : ''}`}
        title="Buscar"
        disabled={!bytes}
        onClick={() => st.setSidebar('search')}
      >
        <Icon name="search" />
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Organizar páginas"
        disabled={!bytes}
        onClick={() => st.setModal('pages')}
      >
        <Icon name="pages" />
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Propiedades del documento"
        disabled={!bytes}
        onClick={() => st.setModal('metadata')}
      >
        <Icon name="metadata" />
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Exportar página como PNG"
        disabled={!bytes}
        onClick={() => void exportCurrentPagePng()}
      >
        <Icon name="exportImage" />
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Exportar todas las páginas como PNG"
        disabled={!bytes}
        onClick={() => void exportAllPagesPng()}
      >
        <Icon name="exportAll" />
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Formularios"
        disabled={!bytes}
        onClick={() => st.setModal('forms')}
      >
        <Icon name="form" />
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Reconocer texto (OCR)"
        disabled={!bytes}
        onClick={() => st.setModal('ocr')}
      >
        <Icon name="ocr" />
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Comprimir PDF"
        disabled={!bytes}
        onClick={() => st.setModal('compress')}
      >
        <Icon name="compress" />
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Comparar con otro PDF"
        disabled={!bytes}
        onClick={() => st.setModal('compare')}
      >
        <Icon name="compare" />
      </button>
      <button
        type="button"
        className="icon-btn"
        title="Imprimir"
        disabled={!bytes}
        onClick={() => void printDoc()}
      >
        <Icon name="print" />
      </button>
    </div>
  );
}
