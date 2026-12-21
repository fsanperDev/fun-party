import type { PDFDocumentProxy } from 'pdfjs-dist';
import { ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getRulebookFiles, type RulebookMeta } from '../lib/rulebooks/store';

/**
 * Visor del reglamento guardado (PDF o fotos), con navegación por páginas.
 * `page` permite abrirlo directamente en una página (lo usará «pág. N» en la Parte 4).
 */
export function RulebookViewer({
  meta,
  open,
  onClose,
  page: initialPage = 1,
}: {
  meta: RulebookMeta;
  open: boolean;
  onClose: () => void;
  page?: number;
}) {
  const [page, setPage] = useState(initialPage);
  const [pageInput, setPageInput] = useState(String(initialPage));
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const total = meta.pages;
  const go = (n: number) => {
    const p = Math.min(total, Math.max(1, n));
    setPage(p);
    setPageInput(String(p));
  };

  useEffect(() => {
    if (open) go(initialPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPage]);

  // Cargar archivos al abrir.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const urls: string[] = [];
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const files = await getRulebookFiles(meta.game_id);
        if (meta.kind === 'pdf') {
          const { openPdf } = await import('../lib/rulebooks/pdf');
          const d = await openPdf(await files[0].arrayBuffer());
          if (cancelled) return void d.loadingTask.destroy();
          setDoc(d);
        } else {
          for (const f of files) urls.push(URL.createObjectURL(f));
          if (!cancelled) setImages(urls);
        }
      } catch {
        if (!cancelled) setError('No se pudo abrir el reglamento.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
      setImages([]);
      setDoc((d) => {
        void d?.loadingTask.destroy();
        return null;
      });
    };
  }, [open, meta.game_id, meta.kind, meta.added_at]);

  // Dibujar la página del PDF.
  useEffect(() => {
    if (!doc || loading || !canvasRef.current || !boxRef.current) return;
    let cancel: (() => void) | undefined;
    let alive = true;
    import('../lib/rulebooks/pdf').then(async ({ renderPdfPage }) => {
      if (!alive || !canvasRef.current || !boxRef.current) return;
      try {
        cancel = await renderPdfPage(doc, page, canvasRef.current, Math.min(boxRef.current.clientWidth, 900));
      } catch {
        /* render cancelado al cambiar de página */
      }
    });
    return () => {
      alive = false;
      cancel?.();
    };
  }, [doc, page, loading]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') go(page + 1);
      if (e.key === 'ArrowLeft') go(page - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, page]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          data-arrows="own"
          aria-modal="true"
          aria-label={`Reglamento: ${meta.file_name}`}
          className="fixed inset-0 z-[75] flex flex-col bg-[#07080d]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <header className="flex items-center gap-2 border-b border-line px-3 py-2">
            <p className="min-w-0 flex-1 truncate text-sm font-semibold">{meta.file_name}</p>
            <button aria-label="Cerrar reglamento" onClick={onClose} className="rounded-lg p-2 text-zinc-300 hover:bg-surface-2">
              <X className="size-5" />
            </button>
          </header>
          <div ref={boxRef} className="min-h-0 flex-1 overflow-auto p-3">
            {loading && (
              <div className="flex h-full items-center justify-center text-zinc-500">
                <Loader2 className="size-6 animate-spin" />
              </div>
            )}
            {error && <p className="mt-10 text-center text-sm text-rose-300">{error}</p>}
            {!loading && !error && meta.kind === 'pdf' && <canvas ref={canvasRef} aria-label={`Página ${page}`} className="mx-auto block rounded bg-white" />}
            {!loading && !error && meta.kind === 'images' && images[page - 1] && (
              <img src={images[page - 1]} alt={`Página ${page}`} className="mx-auto block max-w-full rounded" />
            )}
          </div>
          <footer className="safe-bottom flex items-center justify-center gap-3 border-t border-line px-3 py-2">
            <button aria-label="Página anterior" disabled={page <= 1} onClick={() => go(page - 1)} className="rounded-xl border border-line p-2 disabled:opacity-30">
              <ChevronLeft className="size-5" />
            </button>
            <form
              className="flex items-center gap-1.5 text-sm text-zinc-300"
              onSubmit={(e) => {
                e.preventDefault();
                go(Number(pageInput) || 1);
              }}
            >
              Pág.
              <input
                aria-label="Ir a la página"
                inputMode="numeric"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))}
                onBlur={() => go(Number(pageInput) || page)}
                className="h-9 w-12 rounded-lg border border-line bg-surface-2 text-center font-mono"
              />
              de {total}
            </form>
            <button aria-label="Página siguiente" disabled={page >= total} onClick={() => go(page + 1)} className="rounded-xl border border-line p-2 disabled:opacity-30">
              <ChevronRight className="size-5" />
            </button>
          </footer>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
