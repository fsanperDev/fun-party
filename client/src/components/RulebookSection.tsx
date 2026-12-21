import { BookOpen, Download, ExternalLink, FileText, Link2, Loader2, RefreshCw, Sparkles, Trash2, Upload } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAiConfig } from '../hooks/useAi';
import { useRefreshRulebooks, useRulebook } from '../hooks/useRulebook';
import { providerLabel } from '../lib/ai';
import { extractRulesFromRulebook, type Extraction } from '../lib/rulebooks/extract';
import {
  deleteRulebook,
  fetchRulebookPdf,
  getRulebookFiles,
  RulebookBlockedError,
  saveRulebook,
  type RulebookMeta,
} from '../lib/rulebooks/store';
import type { Game } from '../lib/types';
import { alpha, shortDate } from '../lib/utils';
import { RulebookExtractDialog } from './RulebookExtractDialog';
import { RulebookViewer } from './RulebookViewer';
import { useConfirm } from './ui/Confirm';

const mb = (bytes: number) => `${(bytes / 1048576).toFixed(bytes < 1048576 ? 2 : 1).replace('.', ',')} MB`;

export function rulebookSummary(r: RulebookMeta) {
  const pages = `${r.pages} página${r.pages === 1 ? '' : 's'}`;
  return `${pages} · ${mb(r.size)} · ${r.source === 'url' ? 'descargado' : 'subido'} el ${shortDate(r.added_at)}`;
}

/** Sección «Reglamento» de la ficha: subir PDF/fotos, descargar del enlace oficial, ver, reemplazar y eliminar. */
export function RulebookSection({ game }: { game: Game }) {
  const { data: rulebook, isLoading } = useRulebook(game.id);
  const refresh = useRefreshRulebooks();
  const confirm = useConfirm();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<null | 'upload' | 'url'>(null);
  const [url, setUrl] = useState(game.rules_url ?? '');
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null);
  const [viewerPage, setViewerPage] = useState<number | null>(null);
  const ai = useAiConfig();
  const [extracting, setExtracting] = useState(false);
  const [extraction, setExtraction] = useState<Extraction | null>(null);

  async function generate() {
    if (!rulebook || !ai) return;
    setExtracting(true);
    try {
      const files = await getRulebookFiles(game.id);
      const x = await extractRulesFromRulebook(ai, game.name, rulebook, files);
      const total = Object.values(x.sections).flat().length;
      if (!total) {
        toast.error(
          x.discarded
            ? 'La IA no indicó página y cita para nada de lo extraído, así que se ha descartado. Prueba de nuevo o con otro modelo.'
            : 'La IA no encontró objetivo, preparación, normas ni puntuación en este reglamento.',
        );
        return;
      }
      setExtraction(x);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setExtracting(false);
    }
  }

  async function onFiles(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (fileRef.current) fileRef.current.value = '';
    if (!files.length) return;
    setBusy('upload');
    try {
      const meta = await saveRulebook(game.id, files, { source: 'upload' });
      await refresh();
      setBlockedUrl(null);
      toast.success(`Reglamento guardado (${meta.pages} página${meta.pages === 1 ? '' : 's'})`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function fromUrl() {
    const link = url.trim();
    if (!link) return toast.error('Pega el enlace al PDF del reglamento');
    setBusy('url');
    setBlockedUrl(null);
    try {
      const pdf = await fetchRulebookPdf(link);
      const name = decodeURIComponent(new URL(link).pathname.split('/').pop() || 'reglamento.pdf');
      const meta = await saveRulebook(game.id, [pdf], { source: 'url', url: link, fileName: name.endsWith('.pdf') ? name : `${name}.pdf` });
      await refresh();
      toast.success(`Reglamento descargado (${meta.pages} páginas)`);
    } catch (e) {
      if (e instanceof RulebookBlockedError) setBlockedUrl(link);
      else toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    const ok = await confirm({
      title: '¿Eliminar el reglamento?',
      description: 'Se borrará de este dispositivo. La ficha del juego no cambia.',
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    await deleteRulebook(game.id);
    await refresh();
    toast('Reglamento eliminado');
  }

  const input = (
    <input
      ref={fileRef}
      type="file"
      accept="application/pdf,.pdf,image/*"
      multiple
      className="hidden"
      aria-label="Archivo del reglamento"
      onChange={(e) => onFiles(e.target.files)}
    />
  );

  return (
    <section aria-label="Reglamento">
      <h2 className="mb-2 text-base font-bold">Reglamento</h2>
      {input}
      {isLoading ? null : rulebook ? (
        <div className="card p-3.5">
          <div className="flex items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl" style={{ background: alpha(game.color, 0.15), color: game.color }}>
              <FileText className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{rulebook.file_name}</p>
              <p className="text-xs text-zinc-500">{rulebookSummary(rulebook)}</p>
            </div>
          </div>
          {rulebook.kind === 'pdf' && rulebook.text.every((t) => !t.trim()) && (
            <p className="mt-2 text-xs text-amber-300/90">PDF escaneado: no tiene texto seleccionable. Se puede ver, y la IA podrá leerlo como imagen.</p>
          )}
          {rulebook.kind === 'images' && <p className="mt-2 text-xs text-zinc-500">Fotos de las páginas: la IA las leerá como imágenes.</p>}
          <div className="mt-3 grid grid-cols-3 gap-2">
            <button onClick={() => setViewerPage(1)} className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-surface-2 text-sm font-semibold hover:bg-surface-3">
              <BookOpen className="size-4" /> Ver
            </button>
            <button
              onClick={() => fileRef.current?.click()}
              disabled={busy !== null}
              className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-line text-sm hover:bg-surface-2 disabled:opacity-50"
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Reemplazar
            </button>
            <button onClick={remove} className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-line text-sm text-rose-300 hover:bg-surface-2">
              <Trash2 className="size-4" /> Eliminar
            </button>
          </div>
          {rulebook.url && (
            <a href={rulebook.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs text-violet-300">
              Enlace original <ExternalLink className="size-3" />
            </a>
          )}
          {ai ? (
            <button
              onClick={generate}
              disabled={extracting}
              className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-70"
            >
              {extracting ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
              {extracting ? 'Leyendo el reglamento… (puede tardar 1–2 min)' : 'Generar desde el reglamento'}
            </button>
          ) : (
            <p className="mt-3 rounded-xl bg-surface p-2.5 text-xs text-zinc-400">
              Para generar «Cómo se juega» a partir del reglamento, configura tu clave en{' '}
              <Link to="/ajustes?tab=ia" className="font-semibold text-violet-300 underline">
                Ajustes › IA
              </Link>
              .
            </p>
          )}
          {ai && (
            <p className="mt-1.5 text-[11px] text-zinc-500">
              Se envía el reglamento solo a {providerLabel(ai)}. Extrae únicamente lo que dice el reglamento, con la página y la cita de cada paso.
            </p>
          )}
          <RulebookViewer meta={rulebook} open={viewerPage !== null} page={viewerPage ?? 1} onClose={() => setViewerPage(null)} />
          <RulebookExtractDialog game={game} extraction={extraction} onClose={() => setExtraction(null)} onPage={setViewerPage} />
        </div>
      ) : (
        <div className="card space-y-3 p-3.5">
          <p className="text-sm text-zinc-400">
            Guarda el <b className="text-zinc-200">reglamento oficial de la editorial</b> (PDF o fotos de las páginas) para consultarlo durante la partida. Se
            guarda solo en este dispositivo.
          </p>
          <button
            onClick={() => fileRef.current?.click()}
            disabled={busy !== null}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-60"
          >
            {busy === 'upload' ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} Subir PDF o fotos
          </button>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void fromUrl();
            }}
          >
            <label className="relative flex-1">
              <Link2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-500" />
              <input
                className="field h-11 pl-9 text-sm"
                placeholder="Enlace al PDF oficial (https://…)"
                aria-label="Enlace al PDF oficial"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setBlockedUrl(null);
                }}
              />
            </label>
            <button
              type="submit"
              disabled={busy !== null || !url.trim()}
              className="flex h-11 items-center gap-1.5 rounded-xl border border-line-strong px-3 text-sm hover:bg-surface-2 disabled:opacity-50"
            >
              {busy === 'url' ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Usar enlace
            </button>
          </form>
          {blockedUrl && (
            <div role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
              <p>La web de la editorial no permite descargar el PDF desde la app. Ábrelo, descárgalo en tu dispositivo y súbelo con «Subir PDF o fotos».</p>
              <a href={blockedUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 font-semibold text-amber-200 underline">
                Abrir el enlace <ExternalLink className="size-3.5" />
              </a>
            </div>
          )}
          <p className="text-xs text-zinc-500">
            Usa el reglamento oficial de la editorial. Los archivos de la sección «Files» de BoardGameGeek suelen ser traducciones o resúmenes no oficiales.
          </p>
        </div>
      )}
    </section>
  );
}
