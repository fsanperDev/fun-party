/**
 * Lectura de PDFs con pdf.js (se carga bajo demanda para no engordar la app).
 * Extrae el texto de cada página y permite dibujar una página en un canvas.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';

let lib: Promise<typeof import('pdfjs-dist')> | null = null;

async function pdfjs() {
  lib ??= (async () => {
    // El worker se compila como un .js normal (no .mjs) para que cualquier hosting lo sirva bien.
    const [mod, { default: PdfWorker }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?worker')]);
    mod.GlobalWorkerOptions.workerPort = new PdfWorker();
    return mod;
  })();
  return lib;
}

export async function openPdf(data: ArrayBuffer | Uint8Array): Promise<PDFDocumentProxy> {
  const { getDocument } = await pdfjs();
  // pdf.js puede quedarse con el buffer: se le pasa una copia.
  const bytes = data instanceof Uint8Array ? data.slice() : new Uint8Array(data.slice(0));
  return getDocument({ data: bytes }).promise;
}

/** Texto de cada página (vacío en las páginas escaneadas sin texto seleccionable). */
export async function extractPdfText(data: ArrayBuffer): Promise<{ pages: number; text: string[] }> {
  const doc = await openPdf(data);
  try {
    const text: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const parts: string[] = [];
      for (const item of content.items) {
        if (!('str' in item)) continue;
        parts.push(item.str);
        if (item.hasEOL) parts.push('\n');
        else if (item.str && !item.str.endsWith(' ')) parts.push(' ');
      }
      text.push(
        parts
          .join('')
          .replace(/[ \t]+\n/g, '\n')
          .replace(/[ \t]{2,}/g, ' ')
          .trim(),
      );
      page.cleanup();
    }
    return { pages: doc.numPages, text };
  } finally {
    void doc.loadingTask.destroy();
  }
}

/** Dibuja la página `n` (empezando en 1) ajustada al ancho indicado. */
export async function renderPdfPage(doc: PDFDocumentProxy, n: number, canvas: HTMLCanvasElement, cssWidth: number) {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const viewport = page.getViewport({ scale: (cssWidth / base.width) * ratio });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  canvas.style.width = `${Math.floor(viewport.width / ratio)}px`;
  canvas.style.height = `${Math.floor(viewport.height / ratio)}px`;
  const task = page.render({ canvas, viewport });
  await task.promise;
  return () => task.cancel();
}
