import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { MenuAction, PdfKcApi } from '@shared/api';
import type { OpenedFile, SaveFilter } from '@shared/types';

function toBytes(data: unknown): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array((data as ArrayBufferView).buffer);
  return new Uint8Array();
}

export function normalizeFile(file: OpenedFile | null): OpenedFile | null {
  if (!file) return null;
  return { path: file.path, name: file.name, data: toBytes(file.data) };
}

const api: PdfKcApi = {
  openPdf: async () => normalizeFile((await ipcRenderer.invoke('dialog:open-pdf')) as OpenedFile | null),
  openFile: async (opts: { extensions: string[]; multiple?: boolean }) => {
    const files = (await ipcRenderer.invoke('dialog:open-file', opts)) as OpenedFile[] | null;
    return files ? files.map((f) => normalizeFile(f)!) : null;
  },
  readFile: async (path: string) => normalizeFile((await ipcRenderer.invoke('fs:read', path)) as OpenedFile | null),
  pathForFile: (file: File) => webUtils.getPathForFile(file),
  saveAs: (opts: { defaultName: string; data: Uint8Array; filters?: SaveFilter[] }) =>
    ipcRenderer.invoke('dialog:save-as', opts),
  saveFiles: (files: Array<{ name: string; data: Uint8Array }>) =>
    ipcRenderer.invoke('dialog:save-files', { files }),
  writePath: (path: string, data: Uint8Array) => ipcRenderer.invoke('fs:write-path', path, data),
  setTitle: (title: string) => {
    void ipcRenderer.invoke('window:set-title', title);
  },
  print: () => ipcRenderer.invoke('window:print') as Promise<boolean>,
  onOpenPath: (cb: (path: string) => void) => {
    const listener = (_e: unknown, path: string) => cb(path);
    ipcRenderer.on('file:open-path', listener);
    return () => ipcRenderer.removeListener('file:open-path', listener);
  },
  onMenu: (cb: (action: MenuAction) => void) => {
    const listener = (_e: unknown, action: MenuAction) => cb(action);
    ipcRenderer.on('menu:action', listener);
    return () => ipcRenderer.removeListener('menu:action', listener);
  },
  platform: process.platform
};

contextBridge.exposeInMainWorld('pdfkc', api);
