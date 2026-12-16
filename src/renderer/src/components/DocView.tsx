import { useEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import { useStore } from '../store';
import { PageView } from './PageView';

export function DocView(): ReactElement {
  const numPages = useStore((s) => s.numPages);
  const pagesMeta = useStore((s) => s.pagesMeta);
  const fitMode = useStore((s) => s.fitMode);
  const viewRotation = useStore((s) => s.viewRotation);
  const currentPage = useStore((s) => s.currentPage);
  const scrollTarget = useStore((s) => s.scrollTarget);
  const scrollerRef = useRef<HTMLDivElement>(null);

  // Fit width / fit page: derive the numeric zoom from the viewport size.
  useEffect(() => {
    if (fitMode === 'custom') return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const meta = pagesMeta[currentPage] ?? pagesMeta[0];
    if (!meta) return;
    const compute = (): void => {
      const rotated = viewRotation % 180 !== 0;
      const vpW = rotated ? meta.height : meta.width;
      const vpH = rotated ? meta.width : meta.height;
      const availW = Math.max(120, scroller.clientWidth - 56);
      const availH = Math.max(120, scroller.clientHeight - 40);
      const z = fitMode === 'fit-width' ? availW / vpW : Math.min(availW / vpW, availH / vpH);
      useStore.getState().applyFitZoom(z);
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(scroller);
    return () => ro.disconnect();
  }, [fitMode, currentPage, pagesMeta, viewRotation, numPages]);

  // Explicit scroll requests (open, page nav, search match navigation).
  useEffect(() => {
    if (!scrollTarget) return;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const el = scroller.querySelector(`[data-page-index="${scrollTarget.page}"]`) as HTMLElement | null;
    if (!el) return;
    const delta = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollTo({ top: Math.max(0, scroller.scrollTop + delta - 12) });
  }, [scrollTarget]);

  const onScroll = (): void => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const st = useStore.getState();
    if (st.selectionPopup) st.setSelectionPopup(null);
    const top = scroller.getBoundingClientRect().top + 90;
    const wraps = scroller.querySelectorAll<HTMLElement>('.page-wrap');
    let best = st.currentPage;
    let found = false;
    let nearest = st.currentPage;
    let nearestDist = Infinity;
    wraps.forEach((node) => {
      const r = node.getBoundingClientRect();
      if (r.top <= top && r.bottom > top) {
        const idx = Number(node.dataset.pageIndex ?? '0');
        best = idx;
        found = true;
      }
      const d = Math.abs(r.top - top);
      if (!found && d < nearestDist) {
        nearestDist = d;
        nearest = Number(node.dataset.pageIndex ?? '0');
      }
    });
    st.setCurrentPage(found ? best : nearest);
  };

  return (
    <div className="doc-scroll" ref={scrollerRef} onScroll={onScroll}>
      <div className="pages">
        {Array.from({ length: numPages }, (_, i) =>
          pagesMeta[i] ? <PageView key={i} pageIndex={i} meta={pagesMeta[i]} /> : null
        )}
      </div>
    </div>
  );
}
