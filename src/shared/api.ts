import type { OpenedFile, SaveFilter } from './types';

export type MenuAction =
  | 'open'
  | 'save'
  | 'save-as'
  | 'print'
  | 'undo'
  | 'redo'
  | 'zoom-in'
  | 'zoom-out'
  | 'fit-width'
  | 'fit-page'
  | 'rotate-view'
  | 'find'
  | 'pages'
  | 'metadata'
  | 'select-all'
  | 'delete';

export interface PdfKcApi {
  /** Open the native dialog and read the chosen PDF. */
  openPdf(): Promise<OpenedFile | null>;
  /** Open the native dialog for a generic file (images, pdf for insert/merge). */
  openFile(opts: { extensions: string[]; multiple?: boolean }): Promise<OpenedFile[] | null>;
  /** Read a file by absolute path (drag & drop). */
  readFile(path: string): Promise<OpenedFile | null>;
  /** Resolve the absolute path of a dropped File object. */
  pathForFile(file: File): string;
  /** Save bytes through the native "Save As" dialog. */
  saveAs(opts: { defaultName: string; data: Uint8Array; filters?: SaveFilter[] }): Promise<{ path: string } | null>;
  /** Ask for a destination folder and write several files (split / batch export). */
  saveFiles(files: Array<{ name: string; data: Uint8Array }>): Promise<{ dir: string; written: string[] } | null>;
  /** Write bytes to an existing path (Save, no dialog). */
  writePath(path: string, data: Uint8Array): Promise<void>;
  /** Tell the main process the current document name (window title). */
  setTitle(title: string): void;
  /** Native print of the current window content. */
  print(): Promise<boolean>;
  /** Subscribe to PDF paths passed on the command line (Open with / second instance). */
  onOpenPath(cb: (path: string) => void): () => void;
  /** Subscribe to native menu actions. */
  onMenu(cb: (action: MenuAction) => void): () => void;
  platform: string;
}

declare global {
  interface Window {
    pdfkc: PdfKcApi;
  }
}
