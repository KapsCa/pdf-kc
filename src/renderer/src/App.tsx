import { useEffect } from 'react';
import type { ReactElement } from 'react';
import type { MenuAction } from '@shared/api';
import { useStore, type Tool } from './store';
import { openPdfDialog, openOpenedFile, saveDoc, printDoc } from './lib/actions';
import { imagesToPdfDialog } from './lib/moreActions';
import { errorMessage } from './lib/pdf';
import { Toolbar } from './components/Toolbar';
import { PropertiesBar } from './components/PropertiesBar';
import { Sidebar } from './components/Sidebar';
import { DocView } from './components/DocView';
import { Overlays } from './components/Overlays';
import { SelectionPopup } from './components/SelectionPopup';

const TOOL_LABELS: Record<Tool, string> = {
  select: 'Seleccionar',
  pan: 'Mover vista',
  text: 'Texto',
  note: 'Nota',
  ink: 'Lápiz',
  rect: 'Rectángulo',
  ellipse: 'Elipse',
  line: 'Línea',
  arrow: 'Flecha',
  redact: 'Redactar',
  edittext: 'Editar texto'
};

const TOOL_KEYS: Record<string, Tool> = {
  v: 'select',
  h: 'pan',
  t: 'text',
  n: 'note',
  p: 'ink',
  r: 'rect',
  e: 'ellipse',
  l: 'line',
  a: 'arrow',
  d: 'redact',
  x: 'edittext'
};

function WelcomeScreen(): ReactElement {
  const loading = useStore((s) => s.loading);
  const recent = useStore((s) => s.recent);

  const openRecent = async (path: string): Promise<void> => {
    try {
      const file = await window.pdfkc.readFile(path);
      if (!file) {
        useStore.getState().showToast('No se encontró el archivo', 'error');
        return;
      }
      await openOpenedFile(file);
    } catch (err) {
      useStore.getState().showToast(`No se pudo abrir el PDF: ${errorMessage(err)}`, 'error');
    }
  };

  return (
    <div className="welcome">
      <div className="welcome-card">
        <h1 className="welcome-title">PDF-KC</h1>
        <p className="welcome-subtitle">Editor de PDF para Windows y Linux · sin marcas de agua</p>
        <button
          type="button"
          className="btn btn-primary"
          disabled={loading}
          onClick={() => void openPdfDialog()}
        >
          Abrir PDF
        </button>
        <button
          type="button"
          className="btn"
          disabled={loading}
          onClick={() => void imagesToPdfDialog()}
        >
          Crear PDF desde imágenes
        </button>
        <p className="drop-hint">O arrastrá un PDF a esta ventana</p>
        {loading ? <div className="welcome-loading">Cargando…</div> : null}
        {recent.length > 0 ? (
          <div className="recent">
            <div className="recent-title">Archivos recientes</div>
            {recent.map((p) => (
              <button
                key={p}
                type="button"
                className="recent-item"
                title={p}
                onClick={() => void openRecent(p)}
              >
                {p}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function App(): ReactElement {
  const hasDoc = useStore((s) => s.pdf !== null);
  const sidebar = useStore((s) => s.sidebar);
  const name = useStore((s) => s.name);
  const dirty = useStore((s) => s.dirty);
  const currentPage = useStore((s) => s.currentPage);
  const numPages = useStore((s) => s.numPages);
  const zoom = useStore((s) => s.zoom);
  const tool = useStore((s) => s.tool);
  const toast = useStore((s) => s.toast);

  // Files passed on the command line (Open with / second instance).
  useEffect(() => {
    return window.pdfkc.onOpenPath((path) => {
      void window.pdfkc.readFile(path).then((file) => {
        if (file) return openOpenedFile(file);
        useStore.getState().showToast('No se encontró el archivo', 'error');
        return undefined;
      });
    });
  }, []);

  // Native menu events.
  useEffect(() => {
    const onMenu = (action: MenuAction): void => {
      const st = useStore.getState();
      switch (action) {
        case 'open':
          void openPdfDialog();
          break;
        case 'save':
          void saveDoc(false);
          break;
        case 'save-as':
          void saveDoc(true);
          break;
        case 'print':
          void printDoc();
          break;
        case 'undo':
          st.undo();
          break;
        case 'redo':
          st.redo();
          break;
        case 'zoom-in':
          st.setZoom(st.zoom * 1.15);
          break;
        case 'zoom-out':
          st.setZoom(st.zoom / 1.15);
          break;
        case 'fit-width':
          st.setFit('fit-width');
          break;
        case 'fit-page':
          st.setFit('fit-page');
          break;
        case 'rotate-view':
          st.rotateView(90);
          break;
        case 'find':
          st.setSidebar('search');
          break;
        case 'pages':
          if (st.bytes) st.setModal('pages');
          break;
        case 'metadata':
          if (st.bytes) st.setModal('metadata');
          break;
        case 'select-all': {
          const active = document.activeElement;
          if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) active.select();
          break;
        }
        case 'delete':
          if (st.selectedId) st.removeAnnot(st.selectedId);
          break;
      }
    };
    return window.pdfkc.onMenu(onMenu);
  }, []);

  // Global keyboard shortcuts.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
      }
      const st = useStore.getState();
      if (st.password || st.modal) return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod) {
        const key = e.key.toLowerCase();
        if (key === 'z') {
          e.preventDefault();
          if (e.shiftKey) st.redo();
          else st.undo();
          return;
        }
        if (key === 'y') {
          e.preventDefault();
          st.redo();
          return;
        }
        if (key === 'f') {
          e.preventDefault();
          st.setSidebar('search');
          return;
        }
        return;
      }
      if (e.altKey) return;

      switch (e.key) {
        case 'Delete':
        case 'Backspace':
          if (st.selectedId) {
            e.preventDefault();
            st.removeAnnot(st.selectedId);
          }
          return;
        case 'Escape':
          st.select(null);
          st.setTool('select');
          return;
        case '+':
        case '=':
          if (st.pdf) st.setZoom(st.zoom * 1.15);
          return;
        case '-':
          if (st.pdf) st.setZoom(st.zoom / 1.15);
          return;
        default:
          break;
      }

      if (!st.pdf) return;
      const nextTool = TOOL_KEYS[e.key.toLowerCase()];
      if (nextTool) st.setTool(nextTool);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Drag & drop PDFs anywhere in the window.
  useEffect(() => {
    const onDragOver = (e: DragEvent): void => {
      e.preventDefault();
    };
    const onDrop = (e: DragEvent): void => {
      e.preventDefault();
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      const file = Array.from(files).find((f) => f.name.toLowerCase().endsWith('.pdf'));
      if (!file) return;
      const open = async (): Promise<void> => {
        try {
          const path = window.pdfkc.pathForFile(file);
          const opened = await window.pdfkc.readFile(path);
          if (!opened) throw new Error('No se pudo leer el archivo');
          await openOpenedFile(opened);
        } catch (err) {
          useStore.getState().showToast(`No se pudo abrir el PDF: ${errorMessage(err)}`, 'error');
        }
      };
      void open();
    };
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('drop', onDrop);
    };
  }, []);

  return (
    <>
      <div className="app">
        <Toolbar />
        {hasDoc ? <PropertiesBar /> : null}
        <div className="main">
          {hasDoc && sidebar !== null ? <Sidebar /> : null}
          {hasDoc ? <DocView /> : <WelcomeScreen />}
        </div>
        {hasDoc ? (
          <div className="status-bar">
            <span className="status-name" title={name}>
              {name}
              {dirty ? (
                <span className="status-dirty" title="Cambios sin guardar">
                  {' '}
                  •
                </span>
              ) : null}
            </span>
            <span className="status-spacer" />
            <span>
              {currentPage + 1} / {numPages}
            </span>
            <span>{Math.round(zoom * 100)}%</span>
            <span className="status-tool">Herramienta: {TOOL_LABELS[tool]}</span>
          </div>
        ) : null}
      </div>
      <SelectionPopup />
      <Overlays />
      {toast ? <div className={`toast${toast.kind === 'error' ? ' error' : ''}`}>{toast.message}</div> : null}
    </>
  );
}

export default App;
