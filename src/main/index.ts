import { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, shell } from 'electron';
import { basename, join, normalize, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import type { MenuAction } from '@shared/api';
import type { OpenedFile, SaveFilter } from '@shared/types';

const isDev = !!process.env['ELECTRON_RENDERER_URL'];
const devServerUrl = process.env['ELECTRON_RENDERER_URL'];
const rendererDir = resolve(__dirname, '..', 'renderer');

let mainWindow: BrowserWindow | null = null;

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true
    }
  }
]);

app.setName('PDF-KC');
if (process.platform === 'win32') app.setAppUserModelId('com.pdfkc.app');

function sendMenu(action: MenuAction): void {
  mainWindow?.webContents.send('menu:action', action);
}

async function fileToOpened(path: string): Promise<OpenedFile> {
  const buf = await readFile(path);
  return { path, name: basename(path), data: new Uint8Array(buf) };
}

function isPdfPath(path: string): boolean {
  return path.toLowerCase().endsWith('.pdf');
}

/** First existing PDF path passed on the command line (double-click / Open with). */
function startupPdfArg(argv: string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue;
    const abs = resolve(arg);
    if (isPdfPath(abs) && existsSync(abs)) return abs;
  }
  return null;
}

function buildMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Archivo',
      submenu: [
        { label: 'Abrir…', accelerator: 'CmdOrCtrl+O', click: () => sendMenu('open') },
        { type: 'separator' },
        { label: 'Guardar', accelerator: 'CmdOrCtrl+S', click: () => sendMenu('save') },
        { label: 'Guardar como…', accelerator: 'CmdOrCtrl+Shift+S', click: () => sendMenu('save-as') },
        { type: 'separator' },
        { label: 'Imprimir…', accelerator: 'CmdOrCtrl+P', click: () => sendMenu('print') },
        { type: 'separator' },
        { label: 'Salir', role: 'quit' }
      ]
    },
    {
      label: 'Edición',
      submenu: [
        { label: 'Deshacer', click: () => sendMenu('undo') },
        { label: 'Rehacer', click: () => sendMenu('redo') },
        { type: 'separator' },
        { label: 'Eliminar', click: () => sendMenu('delete') },
        { type: 'separator' },
        { label: 'Seleccionar todo', click: () => sendMenu('select-all') }
      ]
    },
    {
      label: 'Ver',
      submenu: [
        { label: 'Acercar', accelerator: 'CmdOrCtrl+=', click: () => sendMenu('zoom-in') },
        { label: 'Alejar', accelerator: 'CmdOrCtrl+-', click: () => sendMenu('zoom-out') },
        { label: 'Ajustar al ancho', click: () => sendMenu('fit-width') },
        { label: 'Ajustar a la página', click: () => sendMenu('fit-page') },
        { type: 'separator' },
        { label: 'Rotar vista', click: () => sendMenu('rotate-view') },
        { type: 'separator' },
        { label: 'Pantalla completa', role: 'togglefullscreen' },
        { label: 'Herramientas de desarrollo', role: 'toggleDevTools' }
      ]
    },
    {
      label: 'Herramientas',
      submenu: [
        { label: 'Buscar…', accelerator: 'CmdOrCtrl+F', click: () => sendMenu('find') },
        { label: 'Organizar páginas…', click: () => sendMenu('pages') },
        { label: 'Propiedades del documento…', click: () => sendMenu('metadata') }
      ]
    },
    {
      label: 'Ayuda',
      submenu: [
        {
          label: 'Acerca de PDF-KC',
          click: () => {
            void dialog.showMessageBox({
              type: 'info',
              title: 'PDF-KC',
              message: `PDF-KC ${app.getVersion()}`,
              detail:
                'Editor de PDF de escritorio para Windows y Linux. Sin marcas de agua, sin cuentas y sin límites de funciones.'
            });
          }
        }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerProtocol(): void {
  protocol.handle('app', (request) => {
    const url = new URL(request.url);
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const target = normalize(join(rendererDir, rel || 'index.html'));
    if (!target.startsWith(rendererDir + sep) && target !== rendererDir) {
      return new Response('Not found', { status: 404 });
    }
    return net.fetch(pathToFileURL(target).toString());
  });
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: '#14161b',
    title: 'PDF-KC',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());

  const startupFile = startupPdfArg(process.argv);
  mainWindow.webContents.once('did-finish-load', () => {
    if (startupFile && mainWindow) mainWindow.webContents.send('file:open-path', startupFile);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = isDev ? url.startsWith(devServerUrl ?? '\u0000') : url.startsWith('app://bundle/');
    if (!allowed) event.preventDefault();
  });

  if (isDev && devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadURL('app://bundle/index.html');
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpc(): void {
  ipcMain.handle('dialog:open-pdf', async (): Promise<OpenedFile | null> => {
    const win = mainWindow;
    const result = win
      ? await dialog.showOpenDialog(win, {
          title: 'Abrir PDF',
          filters: [{ name: 'Documentos PDF', extensions: ['pdf'] }],
          properties: ['openFile']
        })
      : await dialog.showOpenDialog({
          title: 'Abrir PDF',
          filters: [{ name: 'Documentos PDF', extensions: ['pdf'] }],
          properties: ['openFile']
        });
    if (result.canceled || result.filePaths.length === 0) return null;
    return fileToOpened(result.filePaths[0]);
  });

  ipcMain.handle(
    'dialog:open-file',
    async (_e, opts: { extensions: string[]; multiple?: boolean }): Promise<OpenedFile[] | null> => {
      const filters = [{ name: 'Archivos', extensions: opts.extensions }];
      const properties: Array<'openFile' | 'multiSelections'> = ['openFile'];
      if (opts.multiple) properties.push('multiSelections');
      const result = mainWindow
        ? await dialog.showOpenDialog(mainWindow, { filters, properties })
        : await dialog.showOpenDialog({ filters, properties });
      if (result.canceled || result.filePaths.length === 0) return null;
      return Promise.all(result.filePaths.map((p) => fileToOpened(p)));
    }
  );

  ipcMain.handle('fs:read', async (_e, path: string): Promise<OpenedFile | null> => {
    try {
      return await fileToOpened(path);
    } catch {
      return null;
    }
  });

  ipcMain.handle(
    'dialog:save-as',
    async (
      _e,
      opts: { defaultName: string; data: Uint8Array; filters?: SaveFilter[] }
    ): Promise<{ path: string } | null> => {
      const optsDialog: Electron.SaveDialogOptions = {
        title: 'Guardar como',
        defaultPath: opts.defaultName,
        filters: opts.filters ?? [{ name: 'Documentos PDF', extensions: ['pdf'] }]
      };
      const result = mainWindow
        ? await dialog.showSaveDialog(mainWindow, optsDialog)
        : await dialog.showSaveDialog(optsDialog);
      if (result.canceled || !result.filePath) return null;
      await writeFile(result.filePath, Buffer.from(opts.data));
      return { path: result.filePath };
    }
  );

  ipcMain.handle('fs:write-path', async (_e, path: string, data: Uint8Array): Promise<void> => {
    await writeFile(path, Buffer.from(data));
  });

  ipcMain.handle(
    'dialog:save-files',
    async (
      _e,
      opts: { files: Array<{ name: string; data: Uint8Array }> }
    ): Promise<{ dir: string; written: string[] } | null> => {
      const result = mainWindow
        ? await dialog.showOpenDialog(mainWindow, {
            title: 'Elegir carpeta de destino',
            properties: ['openDirectory', 'createDirectory']
          })
        : await dialog.showOpenDialog({
            title: 'Elegir carpeta de destino',
            properties: ['openDirectory', 'createDirectory']
          });
      if (result.canceled || result.filePaths.length === 0) return null;
      const dir = result.filePaths[0];
      await mkdir(dir, { recursive: true });
      const written: string[] = [];
      for (const file of opts.files) {
        const safeName = file.name.replace(/[\\/:*?"<>|]/g, '_');
        const target = join(dir, safeName);
        await writeFile(target, Buffer.from(file.data));
        written.push(target);
      }
      return { dir, written };
    }
  );

  ipcMain.handle('dialog:save-image', async (_e, opts: { defaultName: string; data: Uint8Array }): Promise<{ path: string } | null> => {
    const result = mainWindow
      ? await dialog.showSaveDialog(mainWindow, {
          title: 'Exportar imagen',
          defaultPath: opts.defaultName,
          filters: [
            { name: 'Imagen PNG', extensions: ['png'] },
            { name: 'Imagen JPEG', extensions: ['jpg', 'jpeg'] }
          ]
        })
      : await dialog.showSaveDialog({
          title: 'Exportar imagen',
          defaultPath: opts.defaultName,
          filters: [
            { name: 'Imagen PNG', extensions: ['png'] },
            { name: 'Imagen JPEG', extensions: ['jpg', 'jpeg'] }
          ]
        });
    if (result.canceled || !result.filePath) return null;
    await writeFile(result.filePath, Buffer.from(opts.data));
    return { path: result.filePath };
  });

  ipcMain.handle('window:set-title', (_e, name: string) => {
    mainWindow?.setTitle(name ? `${name} — PDF-KC` : 'PDF-KC');
  });

  ipcMain.handle('window:print', async (): Promise<boolean> => {
    if (!mainWindow) return false;
    return new Promise((resolvePrint) => {
      mainWindow!.webContents.print({ silent: false, printBackground: true }, (success) => {
        resolvePrint(success);
      });
    });
  });

  ipcMain.handle('app:is-pdf', (_e, path: string) => isPdfPath(path));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      const file = startupPdfArg(argv);
      if (file) mainWindow.webContents.send('file:open-path', file);
    }
  });

  app.whenReady().then(() => {
    registerProtocol();
    registerIpc();
    buildMenu();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
