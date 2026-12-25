import { create } from 'zustand';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Annot, OpenedFile, Rect } from '@shared/types';
import { translateAnnot } from '@shared/annot';
import {
  computePageMeta,
  errorMessage,
  isPasswordError,
  loadPdfDocument,
  passwordErrorCode,
  pdfjsLib
} from './lib/pdf';
import { findMatchesInItems } from './lib/search';
import type { SearchMatch, SearchTextItem } from './lib/search';

export type Tool =
  | 'select'
  | 'pan'
  | 'text'
  | 'note'
  | 'ink'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'redact'
  | 'edittext';

export type SidebarTab = 'thumbs' | 'outline' | 'search';
export type ModalKind =
  | 'pages'
  | 'metadata'
  | 'signature'
  | 'forms'
  | 'ocr'
  | 'compress'
  | 'compare'
  | 'edittext'
  | null;

export interface EditTextRunLike {
  index: number;
  text: string;
  fontSize: number;
  x: number;
  baselineY: number;
  width: number;
  rect: { x: number; y: number; w: number; h: number };
  bold?: boolean;
  italic?: boolean;
}

export interface EditRunTarget {
  page: number;
  run: EditTextRunLike;
}

export interface StyleOptions {
  color: string;
  textColor: string;
  highlightColor: string;
  fill: string;
  fillEnabled: boolean;
  opacity: number;
  fontSize: number;
  textBold: boolean;
  textItalic: boolean;
  textUnderline: boolean;
  textStrike: boolean;
  strokeWidth: number;
  inkWidth: number;
}

export interface PageMeta {
  width: number;
  height: number;
  rotate: number;
}

export interface SelectionPopup {
  page: number;
  rects: Rect[];
  x: number;
  y: number;
}

export interface Toast {
  id: number;
  message: string;
  kind: 'info' | 'error';
}

const RECENT_KEY = 'pdfkc.recent';
const MAX_RECENT = 8;

function readRecent(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeRecent(list: string[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // ignore storage failures
  }
}

export const DEFAULT_STYLE: StyleOptions = {
  color: '#e03131',
  textColor: '#000000',
  highlightColor: '#ffe066',
  fill: '#ffd43b',
  fillEnabled: false,
  opacity: 0.5,
  fontSize: 14,
  textBold: false,
  textItalic: false,
  textUnderline: false,
  textStrike: false,
  strokeWidth: 2,
  inkWidth: 2
};

export interface AppState {
  // document
  path: string | null;
  name: string;
  bytes: Uint8Array | null;
  pdf: PDFDocumentProxy | null;
  numPages: number;
  pagesMeta: PageMeta[];
  loading: boolean;
  dirty: boolean;
  password: { path: string; name: string; bytes: Uint8Array; error?: string } | null;

  // view
  zoom: number;
  fitMode: 'custom' | 'fit-width' | 'fit-page';
  viewRotation: number;
  currentPage: number;
  sidebar: SidebarTab | null;
  scrollTarget: { page: number; nonce: number } | null;

  // tools
  tool: Tool;
  style: StyleOptions;

  // annotations
  annots: Annot[];
  selectedId: string | null;
  editingId: string | null;
  past: Annot[][];
  future: Annot[][];
  selectionPopup: SelectionPopup | null;

  // search
  searchQuery: string;
  matches: SearchMatch[];
  matchIndex: number;
  searching: boolean;

  // ui
  modal: ModalKind;
  editingRun: EditRunTarget | null;
  toast: Toast | null;
  recent: string[];

  // actions
  openOpened: (file: OpenedFile) => Promise<void>;
  submitPassword: (password: string) => Promise<void>;
  cancelPassword: () => void;
  closeDoc: () => void;
  loadWorking: (bytes: Uint8Array, annots?: Annot[], keepView?: boolean) => Promise<void>;
  setZoom: (zoom: number) => void;
  setFit: (mode: 'fit-width' | 'fit-page' | 'custom') => void;
  applyFitZoom: (zoom: number) => void;
  rotateView: (delta: number) => void;
  setCurrentPage: (page: number) => void;
  scrollToPage: (page: number) => void;
  setSidebar: (tab: SidebarTab | null) => void;
  setTool: (tool: Tool) => void;
  setStyle: (patch: Partial<StyleOptions>) => void;
  addAnnot: (annot: Annot) => void;
  commitAnnots: (next: Annot[]) => void;
  applyAnnots: (next: Annot[]) => void;
  commitHistory: (previous: Annot[]) => void;
  updateAnnot: (id: string, patch: Partial<Annot>) => void;
  removeAnnot: (id: string) => void;
  duplicateAnnot: (id: string) => void;
  select: (id: string | null) => void;
  setEditing: (id: string | null) => void;
  setSelectionPopup: (popup: SelectionPopup | null) => void;
  undo: () => void;
  redo: () => void;
  setSearchQuery: (q: string) => void;
  runSearch: () => Promise<void>;
  goToMatch: (index: number) => void;
  nextMatch: (dir: 1 | -1) => void;
  setModal: (modal: ModalKind) => void;
  setEditingRun: (target: EditRunTarget | null) => void;
  showToast: (message: string, kind?: 'info' | 'error') => void;
  setDirty: (dirty: boolean) => void;
}

let toastSeq = 0;

export const useStore = create<AppState>((set, get) => ({
  path: null,
  name: '',
  bytes: null,
  pdf: null,
  numPages: 0,
  pagesMeta: [],
  loading: false,
  dirty: false,
  password: null,

  zoom: 1,
  fitMode: 'fit-width',
  viewRotation: 0,
  currentPage: 0,
  sidebar: 'thumbs',
  scrollTarget: null,

  tool: 'select',
  style: { ...DEFAULT_STYLE },

  annots: [],
  selectedId: null,
  editingId: null,
  past: [],
  future: [],
  selectionPopup: null,

  searchQuery: '',
  matches: [],
  matchIndex: -1,
  searching: false,

  modal: null,
  editingRun: null,
  toast: null,
  recent: readRecent(),

  openOpened: async (file) => {
    set({ loading: true });
    try {
      const pdf = await loadPdfDocument(file.data);
      const meta = await computePageMeta(pdf);
      const old = get().pdf;
      set({
        path: file.path,
        name: file.name,
        bytes: file.data,
        pdf,
        numPages: pdf.numPages,
        pagesMeta: meta,
        annots: [],
        past: [],
        future: [],
        selectedId: null,
        editingId: null,
        selectionPopup: null,
        dirty: false,
        tool: 'select',
        viewRotation: 0,
        fitMode: 'fit-width',
        zoom: 1,
        currentPage: 0,
        scrollTarget: { page: 0, nonce: Date.now() },
        matches: [],
        matchIndex: -1,
        searchQuery: '',
        modal: null,
        password: null,
        sidebar: get().sidebar ?? 'thumbs'
      });
      window.pdfkc.setTitle(file.name);
      if (file.path) {
        const recent = [file.path, ...get().recent.filter((p) => p !== file.path)].slice(0, MAX_RECENT);
        writeRecent(recent);
        set({ recent });
      }
      if (old) void old.destroy().catch(() => undefined);
    } catch (err) {
      if (isPasswordError(err)) {
        set({
          password: {
            path: file.path,
            name: file.name,
            bytes: file.data,
            error:
              passwordErrorCode(err) === 2 ? 'La contraseña no es correcta. Probá de nuevo.' : undefined
          }
        });
      } else {
        get().showToast(`No se pudo abrir el PDF: ${errorMessage(err)}`, 'error');
      }
    } finally {
      set({ loading: false });
    }
  },

  submitPassword: async (password) => {
    const pending = get().password;
    if (!pending) return;
    set({ loading: true });
    try {
      const pdf = await loadPdfDocument(pending.bytes, password);
      const meta = await computePageMeta(pdf);
      const old = get().pdf;
      set({
        path: pending.path,
        name: pending.name,
        bytes: pending.bytes,
        pdf,
        numPages: pdf.numPages,
        pagesMeta: meta,
        annots: [],
        past: [],
        future: [],
        selectedId: null,
        editingId: null,
        selectionPopup: null,
        dirty: false,
        tool: 'select',
        viewRotation: 0,
        fitMode: 'fit-width',
        zoom: 1,
        currentPage: 0,
        scrollTarget: { page: 0, nonce: Date.now() },
        matches: [],
        matchIndex: -1,
        searchQuery: '',
        modal: null,
        password: null
      });
      window.pdfkc.setTitle(pending.name);
      const recent = [pending.path, ...get().recent.filter((p) => p !== pending.path)].slice(0, MAX_RECENT);
      writeRecent(recent);
      set({ recent });
      if (old) void old.destroy().catch(() => undefined);
    } catch (err) {
      if (isPasswordError(err)) {
        set({
          password: {
            ...pending,
            error:
              passwordErrorCode(err) === 2 ? 'La contraseña no es correcta. Probá de nuevo.' : undefined
          }
        });
      } else {
        set({ password: null });
        get().showToast(`No se pudo abrir el PDF: ${errorMessage(err)}`, 'error');
      }
    } finally {
      set({ loading: false });
    }
  },

  cancelPassword: () => set({ password: null }),

  closeDoc: () => {
    const old = get().pdf;
    set({
      path: null,
      name: '',
      bytes: null,
      pdf: null,
      numPages: 0,
      pagesMeta: [],
      annots: [],
      past: [],
      future: [],
      selectedId: null,
      editingId: null,
      selectionPopup: null,
      dirty: false,
      matches: [],
      matchIndex: -1,
      searchQuery: '',
      modal: null,
      currentPage: 0,
      viewRotation: 0,
      zoom: 1,
      fitMode: 'fit-width'
    });
    window.pdfkc.setTitle('');
    if (old) void old.destroy().catch(() => undefined);
  },

  loadWorking: async (bytes, annots, keepView) => {
    const current = get();
    const pdf = await loadPdfDocument(bytes);
    const meta = await computePageMeta(pdf);
    const old = current.pdf;
    const page = Math.min(current.currentPage, Math.max(0, pdf.numPages - 1));
    set({
      bytes,
      pdf,
      numPages: pdf.numPages,
      pagesMeta: meta,
      annots: annots ?? current.annots,
      past: [],
      future: [],
      selectedId: null,
      editingId: null,
      selectionPopup: null,
      currentPage: page,
      matches: [],
      matchIndex: -1,
      scrollTarget: keepView ? { page, nonce: Date.now() } : current.scrollTarget
    });
    if (old) void old.destroy().catch(() => undefined);
  },

  setZoom: (zoom) => set({ zoom: Math.min(6, Math.max(0.15, zoom)), fitMode: 'custom' }),
  setFit: (mode) => set({ fitMode: mode }),
  applyFitZoom: (zoom) => set({ zoom: Math.min(6, Math.max(0.15, zoom)) }),
  rotateView: (delta) => set((s) => ({ viewRotation: (((s.viewRotation + delta) % 360) + 360) % 360 })),
  setCurrentPage: (page) => {
    if (page !== get().currentPage) set({ currentPage: page });
  },
  scrollToPage: (page) => set({ scrollTarget: { page, nonce: Date.now() } }),
  setSidebar: (tab) => set((s) => ({ sidebar: s.sidebar === tab ? null : tab })),
  setTool: (tool) =>
    set({ tool, selectionPopup: null, editingId: null, selectedId: tool === 'select' ? get().selectedId : null }),
  setStyle: (patch) => set((s) => ({ style: { ...s.style, ...patch } })),

  addAnnot: (annot) =>
    set((s) => ({
      annots: [...s.annots, annot],
      past: [...s.past.slice(-99), s.annots],
      future: [],
      dirty: true,
      selectedId: annot.id
    })),

  commitAnnots: (next) =>
    set((s) => ({
      annots: next,
      past: [...s.past.slice(-99), s.annots],
      future: [],
      dirty: true
    })),

  applyAnnots: (next) => set({ annots: next, dirty: true }),

  commitHistory: (previous) =>
    set((s) => ({
      past: [...s.past.slice(-99), previous],
      future: [],
      dirty: true
    })),

  updateAnnot: (id, patch) =>
    set((s) => ({
      annots: s.annots.map((a) => (a.id === id ? ({ ...a, ...patch } as Annot) : a)),
      dirty: true
    })),

  removeAnnot: (id) =>
    set((s) => ({
      annots: s.annots.filter((a) => a.id !== id),
      past: [...s.past.slice(-99), s.annots],
      future: [],
      selectedId: s.selectedId === id ? null : s.selectedId,
      editingId: s.editingId === id ? null : s.editingId,
      dirty: true
    })),

  duplicateAnnot: (id) => {
    const s = get();
    const src = s.annots.find((a) => a.id === id);
    if (!src) return;
    const copy = {
      ...translateAnnot(src, 10, 10),
      id: `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    } as Annot;
    set((st) => ({
      annots: [...st.annots, copy],
      past: [...st.past.slice(-99), st.annots],
      future: [],
      selectedId: copy.id,
      dirty: true
    }));
  },

  select: (id) => set({ selectedId: id, selectionPopup: null }),
  setEditing: (id) => set({ editingId: id }),
  setSelectionPopup: (popup) => set({ selectionPopup: popup }),

  undo: () =>
    set((s) => {
      if (s.past.length === 0) return s;
      const previous = s.past[s.past.length - 1];
      return {
        annots: previous,
        past: s.past.slice(0, -1),
        future: [s.annots, ...s.future].slice(0, 100),
        selectedId: null,
        editingId: null,
        dirty: true
      };
    }),

  redo: () =>
    set((s) => {
      if (s.future.length === 0) return s;
      const next = s.future[0];
      return {
        annots: next,
        past: [...s.past.slice(-99), s.annots],
        future: s.future.slice(1),
        selectedId: null,
        editingId: null,
        dirty: true
      };
    }),

  setSearchQuery: (q) => set({ searchQuery: q }),

  runSearch: async () => {
    const { pdf, searchQuery, numPages, pagesMeta } = get();
    const q = searchQuery.trim();
    if (!pdf || !q) {
      set({ matches: [], matchIndex: -1 });
      return;
    }
    set({ searching: true });
    try {
      const matches: SearchMatch[] = [];
      for (let p = 1; p <= numPages; p++) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        const items = content.items as unknown as SearchTextItem[];
        const height = pagesMeta[p - 1]?.height ?? page.getViewport({ scale: 1, rotation: 0 }).height;
        matches.push(...findMatchesInItems(items, height, p - 1, q));
      }
      set({ matches, matchIndex: matches.length ? 0 : -1, searching: false });
      if (matches.length) get().goToMatch(0);
    } catch (err) {
      set({ searching: false });
      get().showToast(`Error al buscar: ${errorMessage(err)}`, 'error');
    }
  },

  goToMatch: (index) => {
    const { matches } = get();
    if (index < 0 || index >= matches.length) return;
    const m = matches[index];
    set({ matchIndex: index });
    get().scrollToPage(m.page);
  },

  nextMatch: (dir) => {
    const { matches, matchIndex } = get();
    if (matches.length === 0) return;
    const next = (matchIndex + dir + matches.length) % matches.length;
    get().goToMatch(next);
  },

  setModal: (modal) => set({ modal, selectionPopup: null }),
  setEditingRun: (target) => set({ editingRun: target }),
  showToast: (message, kind = 'info') => {
    const id = ++toastSeq;
    set({ toast: { id, message, kind } });
    setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, kind === 'error' ? 6000 : 3200);
  },
  setDirty: (dirty) => set({ dirty })
}));

export { pdfjsLib };
