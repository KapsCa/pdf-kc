import { useStore } from '../store';
import { errorMessage } from './pdf';
import { bakeAnnotations } from '@shared/pdf/annotations';
import { baseName } from './bytes';
import { loadPdfDocument } from './pdf';

/** Open the native dialog and load the chosen PDF into the store. */
export async function openPdfDialog(): Promise<void> {
  const st = useStore.getState();
  if (st.dirty && !window.confirm('Hay cambios sin guardar. ¿Abrir otro PDF igualmente?')) return;
  const file = await window.pdfkc.openPdf();
  if (file) await useStore.getState().openOpened(file);
}

export async function openOpenedFile(file: { path: string; name: string; data: Uint8Array }): Promise<void> {
  const st = useStore.getState();
  if (st.dirty && !window.confirm('Hay cambios sin guardar. ¿Abrir otro PDF igualmente?')) return;
  await useStore.getState().openOpened(file);
}

/**
 * Save the working document. Annotations are baked into the PDF, then become
 * part of the working bytes (the original file is only touched when the user
 * explicitly saves over it).
 */
export async function saveDoc(forceDialog = false): Promise<boolean> {
  const st = useStore.getState();
  if (!st.bytes) return false;
  try {
    const baked = await bakeAnnotations(st.bytes, st.annots);
    let path: string | null = forceDialog ? null : st.path;
    if (!path) {
      const res = await window.pdfkc.saveAs({
        defaultName: st.name || 'documento.pdf',
        data: baked
      });
      if (!res) return false;
      path = res.path;
    } else {
      await window.pdfkc.writePath(path, baked);
    }
    const savedName = path.split(/[\\/]/).pop() || st.name;
    await useStore.getState().loadWorking(baked, [], true);
    useStore.setState({ path, name: savedName, dirty: false });
    window.pdfkc.setTitle(savedName);
    useStore.getState().showToast('Documento guardado');
    return true;
  } catch (err) {
    useStore.getState().showToast(`No se pudo guardar: ${errorMessage(err)}`, 'error');
    return false;
  }
}

/** Export the current page (with annotations baked in) as a PNG file. */
export async function exportCurrentPagePng(): Promise<void> {
  const st = useStore.getState();
  if (!st.bytes || !st.pdf) return;
  try {
    const baked = await bakeAnnotations(st.bytes, st.annots);
    const pdf = await loadPdfDocument(baked);
    try {
      const pageNum = st.currentPage + 1;
      const page = await pdf.getPage(pageNum);
      const baseRot = st.pagesMeta[st.currentPage]?.rotate ?? page.rotate ?? 0;
      const rotation = (((baseRot + st.viewRotation) % 360) + 360) % 360;
      const vp = page.getViewport({ scale: 2, rotation });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No se pudo crear el lienzo');
      await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('No se pudo generar la imagen');
      const data = new Uint8Array(await blob.arrayBuffer());
      const defaultName = `${baseName(st.name || 'documento')}-pagina-${pageNum}.png`;
      const res = await window.pdfkc.saveAs({
        defaultName,
        data,
        filters: [{ name: 'Imagen PNG', extensions: ['png'] }]
      });
      if (res) useStore.getState().showToast('Página exportada como PNG');
    } finally {
      void pdf.destroy().catch(() => undefined);
    }
  } catch (err) {
    useStore.getState().showToast(`No se pudo exportar la página: ${errorMessage(err)}`, 'error');
  }
}

export async function printDoc(): Promise<void> {
  const st = useStore.getState();
  if (!st.bytes) return;
  await window.pdfkc.print();
}
