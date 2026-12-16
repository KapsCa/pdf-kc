import { useStore } from '../store';
import { bakeAnnotations } from '@shared/pdf/annotations';
import { optimizePdf } from '@shared/pdf/compress';
import { imagesToPdf } from '@shared/pdf/images';
import { errorMessage, loadPdfDocument } from './pdf';
import { baseName, fileExt } from './bytes';

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1048576).toFixed(2)} MB`;
}

async function bakeWorking(): Promise<{ baked: Uint8Array; before: number; hadAnnots: boolean }> {
  const st = useStore.getState();
  if (!st.bytes) throw new Error('No hay documento abierto');
  const baked = st.annots.length ? await bakeAnnotations(st.bytes, st.annots) : st.bytes;
  return { baked, before: baked.byteLength, hadAnnots: st.annots.length > 0 };
}

/** Build a new PDF from image files chosen by the user. */
export async function imagesToPdfDialog(): Promise<void> {
  const st = useStore.getState();
  if (st.dirty && !window.confirm('Hay cambios sin guardar. ¿Crear un PDF nuevo de todos modos?')) return;
  try {
    const files = await window.pdfkc.openFile({ extensions: ['png', 'jpg', 'jpeg'], multiple: true });
    if (!files || files.length === 0) return;
    const images = files.map((f) => ({
      bytes: f.data,
      type: fileExt(f.name) === 'png' ? ('png' as const) : ('jpeg' as const)
    }));
    const bytes = await imagesToPdf(images);
    await useStore.getState().openOpened({ path: '', name: 'imagenes.pdf', data: bytes });
    useStore.setState({ path: null, dirty: true, name: 'imagenes.pdf' });
    window.pdfkc.setTitle('imagenes.pdf');
    useStore.getState().showToast(`PDF creado con ${files.length} imagen(es). Usá Guardar como para elegir el archivo.`);
  } catch (err) {
    useStore.getState().showToast(`No se pudo crear el PDF: ${errorMessage(err)}`, 'error');
  }
}

/** Render every page (annotations baked in) to a PNG file inside a chosen folder. */
export async function exportAllPagesPng(): Promise<void> {
  const st = useStore.getState();
  if (!st.bytes) return;
  try {
    st.showToast('Exportando páginas…');
    const { baked } = await bakeWorking();
    const pdf = await loadPdfDocument(baked);
    try {
      const files: Array<{ name: string; data: Uint8Array }> = [];
      const base = baseName(st.name || 'documento');
      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const baseRot = st.pagesMeta[p - 1]?.rotate ?? page.rotate ?? 0;
        const rotation = ((((baseRot + st.viewRotation) % 360) + 360) % 360);
        const vp = page.getViewport({ scale: 2, rotation });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('No se pudo crear el lienzo');
        await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('No se pudo generar la imagen');
        files.push({ name: `${base}-pagina-${p}.png`, data: new Uint8Array(await blob.arrayBuffer()) });
      }
      const res = await window.pdfkc.saveFiles(files);
      if (res) useStore.getState().showToast(`${res.written.length} imágenes exportadas`);
    } finally {
      void pdf.destroy().catch(() => undefined);
    }
  } catch (err) {
    useStore.getState().showToast(`No se pudo exportar: ${errorMessage(err)}`, 'error');
  }
}

export async function compressLossless(): Promise<boolean> {
  try {
    const { baked, before } = await bakeWorking();
    const out = await optimizePdf(baked);
    if (out.byteLength >= before) {
      useStore.getState().showToast(`El archivo ya estaba optimizado (${formatSize(before)})`);
      return true;
    }
    await useStore.getState().loadWorking(out, [], true);
    useStore.getState().setDirty(true);
    useStore.getState().showToast(`Tamaño: ${formatSize(before)} → ${formatSize(out.byteLength)}`);
    return true;
  } catch (err) {
    useStore.getState().showToast(`No se pudo comprimir: ${errorMessage(err)}`, 'error');
    return false;
  }
}

export async function compressRaster(dpi: number, quality: number): Promise<boolean> {
  const st = useStore.getState();
  if (!st.bytes) return false;
  try {
    st.showToast('Comprimiendo…');
    const { baked, before } = await bakeWorking();
    const src = await loadPdfDocument(baked);
    const images: Array<{ bytes: Uint8Array; type: 'jpeg' }> = [];
    const scale = dpi / 72;
    try {
      for (let p = 1; p <= src.numPages; p++) {
        const page = await src.getPage(p);
        const baseRot = st.pagesMeta[p - 1]?.rotate ?? page.rotate ?? 0;
        const rotation = (((baseRot % 360) + 360) % 360);
        const vp = page.getViewport({ scale, rotation });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('No se pudo crear el lienzo');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (!blob) throw new Error('No se pudo generar la imagen');
        images.push({ bytes: new Uint8Array(await blob.arrayBuffer()), type: 'jpeg' });
      }
    } finally {
      void src.destroy().catch(() => undefined);
    }
    const out = await imagesToPdf(images, { dpi });
    if (out.byteLength >= before) {
      useStore.getState().showToast(
        `No se redujo el tamaño (${formatSize(before)} → ${formatSize(out.byteLength)}); se conserva el original`
      );
      return true;
    }
    await useStore.getState().loadWorking(out, [], true);
    useStore.getState().setDirty(true);
    useStore.getState().showToast(`Tamaño: ${formatSize(before)} → ${formatSize(out.byteLength)}`);
    return true;
  } catch (err) {
    useStore.getState().showToast(`No se pudo comprimir: ${errorMessage(err)}`, 'error');
    return false;
  }
}
