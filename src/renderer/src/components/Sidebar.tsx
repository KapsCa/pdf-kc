import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';

type PageRef = Parameters<PDFDocumentProxy['getPageIndex']>[0];
import { Icon } from './Icon';
import { PageThumb } from './Overlays';
import { useStore } from '../store';

interface OutlineItem {
  title: string;
  dest: string | unknown[] | null;
  items: OutlineItem[];
}

function ThumbsPanel({
  pdf,
  numPages,
  currentPage
}: {
  pdf: PDFDocumentProxy;
  numPages: number;
  currentPage: number;
}): ReactElement {
  return (
    <div className="thumbs-list">
      {Array.from({ length: numPages }, (_, i) => (
        <button
          key={i}
          type="button"
          className={`thumb-item${i === currentPage ? ' current' : ''}`}
          title={`Página ${i + 1}`}
          onClick={() => {
            const st = useStore.getState();
            st.scrollToPage(i);
            st.setCurrentPage(i);
          }}
        >
          <PageThumb pdf={pdf} pageIndex={i} />
          <span className="thumb-num">{i + 1}</span>
        </button>
      ))}
    </div>
  );
}

function OutlineNodes({
  items,
  depth,
  onPick
}: {
  items: OutlineItem[];
  depth: number;
  onPick: (dest: OutlineItem['dest']) => void;
}): ReactElement {
  return (
    <div className="outline-children">
      {items.map((item, i) => (
        <div key={i} className="outline-node">
          <button
            type="button"
            className="outline-item"
            style={{ paddingLeft: 8 + depth * 12 }}
            title={item.title}
            onClick={() => onPick(item.dest)}
          >
            {item.title || '(Sin título)'}
          </button>
          {item.items && item.items.length > 0 ? (
            <OutlineNodes items={item.items} depth={depth + 1} onPick={onPick} />
          ) : null}
        </div>
      ))}
    </div>
  );
}

function OutlinePanel({ pdf }: { pdf: PDFDocumentProxy }): ReactElement {
  const [items, setItems] = useState<OutlineItem[] | null>(null);

  useEffect(() => {
    let alive = true;
    setItems(null);
    pdf
      .getOutline()
      .then((outline) => {
        if (!alive) return;
        setItems((outline ?? []) as OutlineItem[]);
      })
      .catch(() => {
        if (alive) setItems([]);
      });
    return () => {
      alive = false;
    };
  }, [pdf]);

  const goTo = async (dest: OutlineItem['dest']): Promise<void> => {
    try {
      let target: unknown = dest;
      if (typeof target === 'string') target = await pdf.getDestination(target);
      if (!Array.isArray(target) || target.length === 0) return;
      const first = target[0];
      let idx: number;
      if (typeof first === 'number') {
        idx = first;
      } else if (first) {
        idx = await pdf.getPageIndex(first as PageRef);
      } else {
        return;
      }
      if (Number.isFinite(idx) && idx >= 0) {
        const st = useStore.getState();
        st.setCurrentPage(idx);
        st.scrollToPage(idx);
      }
    } catch {
      // Invalid or unresolved destination: ignore.
    }
  };

  if (items === null) {
    return <div className="sidebar-empty">Cargando esquema…</div>;
  }
  if (items.length === 0) {
    return <div className="sidebar-empty">Este PDF no tiene esquema</div>;
  }
  return (
    <div className="outline-tree">
      <OutlineNodes items={items} depth={0} onPick={(dest) => void goTo(dest)} />
    </div>
  );
}

function SearchPanel(): ReactElement {
  const query = useStore((s) => s.searchQuery);
  const matches = useStore((s) => s.matches);
  const matchIndex = useStore((s) => s.matchIndex);
  const searching = useStore((s) => s.searching);
  const setSearchQuery = useStore((s) => s.setSearchQuery);
  const runSearch = useStore((s) => s.runSearch);
  const nextMatch = useStore((s) => s.nextMatch);
  const goToMatch = useStore((s) => s.goToMatch);

  const counter = searching
    ? 'Buscando…'
    : matches.length === 0 && query.trim()
      ? 'Sin coincidencias'
      : `${matchIndex + 1} de ${matches.length}`;

  return (
    <div className="search-panel">
      <div className="search-form">
        <input
          className="search-input"
          type="text"
          autoFocus
          placeholder="Buscar en el documento"
          value={query}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void runSearch();
            }
          }}
        />
        <button
          type="button"
          className="icon-btn search-nav-btn"
          title="Coincidencia anterior"
          aria-label="Coincidencia anterior"
          disabled={matches.length === 0}
          onClick={() => nextMatch(-1)}
        >
          ‹
        </button>
        <button
          type="button"
          className="icon-btn search-nav-btn"
          title="Siguiente coincidencia"
          aria-label="Siguiente coincidencia"
          disabled={matches.length === 0}
          onClick={() => nextMatch(1)}
        >
          ›
        </button>
      </div>
      <div className="search-count">{counter}</div>
      {matches.length > 0 ? (
        <div className="search-results">
          {matches.map((m, i) => (
            <button
              key={i}
              type="button"
              className={`search-result${i === matchIndex ? ' current' : ''}`}
              onClick={() => goToMatch(i)}
            >
              <span className="search-page">Página {m.page + 1}</span>
              <span className="search-snippet">{m.snippet}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function Sidebar(): ReactElement {
  const sidebar = useStore((s) => s.sidebar);
  const pdf = useStore((s) => s.pdf);
  const numPages = useStore((s) => s.numPages);
  const currentPage = useStore((s) => s.currentPage);
  const setSidebar = useStore((s) => s.setSidebar);

  const title = sidebar === 'thumbs' ? 'Miniaturas' : sidebar === 'outline' ? 'Esquema' : 'Buscar';

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span className="sidebar-title">{title}</span>
        <button
          type="button"
          className="icon-btn sidebar-close"
          title="Cerrar panel"
          aria-label="Cerrar panel"
          onClick={() => setSidebar(null)}
        >
          <Icon name="close" size={14} />
        </button>
      </div>
      <div className="sidebar-body">
        {sidebar === 'thumbs' && pdf ? (
          <ThumbsPanel pdf={pdf} numPages={numPages} currentPage={currentPage} />
        ) : null}
        {sidebar === 'outline' && pdf ? <OutlinePanel pdf={pdf} /> : null}
        {sidebar === 'search' ? <SearchPanel /> : null}
      </div>
    </aside>
  );
}
