import { AlertTriangle, Check, ChevronDown, Pencil, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { keys, useInvalidate } from '../hooks/queries';
import { api } from '../lib/api';
import {
  extractionCounts,
  mergeRefs,
  NOT_IN_RULEBOOK,
  SECTIONS,
  type ExtractedItem,
  type Extraction,
  type SectionKey,
} from '../lib/rulebooks/extract';
import type { Game } from '../lib/types';
import { cn } from '../lib/utils';
import { Dialog } from './ui/Dialog';

type Draft = Record<SectionKey, { accepted: boolean; editing: boolean; items: ExtractedItem[] }>;

const draftFrom = (x: Extraction): Draft =>
  Object.fromEntries(SECTIONS.map(({ key }) => [key, { accepted: x.sections[key].length > 0, editing: false, items: x.sections[key] }])) as Draft;

/** Página y cita de un elemento extraído (también lo usa la ficha). */
export function RefBadge({ page, verified, onPage }: { page: number; verified: boolean; onPage?: (page: number) => void }) {
  return (
    <span className="ml-1.5 inline-flex items-center gap-1 align-middle">
      {onPage ? (
        <button
          type="button"
          onClick={() => onPage(page)}
          aria-label={`Ver página ${page} del reglamento`}
          className="rounded-md bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-violet-300 hover:bg-white/10"
        >
          pág. {page}
        </button>
      ) : (
        <span className="rounded-md bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-zinc-400">pág. {page}</span>
      )}
      {!verified && (
        <span
          className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-300"
          title="La cita no se ha encontrado en el texto del reglamento: compruébala en la página indicada."
        >
          sin verificar
        </span>
      )}
    </span>
  );
}

export function Quote({ quote }: { quote: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="mt-1 block">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex items-center gap-0.5 text-[11px] text-zinc-500 hover:text-zinc-300"
      >
        <ChevronDown className={cn('size-3 transition-transform', open && 'rotate-180')} /> {open ? 'Ocultar cita' : 'Ver cita'}
      </button>
      {open && <q className="mt-1 block border-l-2 border-line-strong pl-2 text-xs text-zinc-400 italic">{quote}</q>}
    </span>
  );
}

/** Vista previa de lo extraído del reglamento: aceptar, editar o descartar cada sección antes de guardar. */
export function RulebookExtractDialog({
  game,
  extraction,
  onClose,
  onPage,
}: {
  game: Game;
  extraction: Extraction | null;
  onClose: () => void;
  onPage?: (page: number) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const invalidate = useInvalidate();
  useEffect(() => setDraft(extraction ? draftFrom(extraction) : null), [extraction]);
  if (!extraction || !draft) return <Dialog open={false} onClose={onClose}>{null}</Dialog>;

  const counts = extractionCounts(extraction);
  const set = (key: SectionKey, patch: Partial<Draft[SectionKey]>) => setDraft((d) => d && { ...d, [key]: { ...d[key], ...patch } });
  const editItem = (key: SectionKey, i: number, text: string) =>
    setDraft((d) => d && { ...d, [key]: { ...d[key], items: d[key].items.map((it, j) => (j === i ? { ...it, text } : it)) } });
  const removeItem = (key: SectionKey, i: number) =>
    setDraft((d) => d && { ...d, [key]: { ...d[key], items: d[key].items.filter((_, j) => j !== i) } });
  const accepted = SECTIONS.filter(({ key }) => draft[key].accepted && draft[key].items.some((i) => i.text.trim()));

  async function save() {
    if (!draft || !accepted.length) return;
    setSaving(true);
    try {
      const chosen: Partial<Record<SectionKey, ExtractedItem[]>> = {};
      const body: Record<string, unknown> = { rules_source: 'rulebook' };
      for (const { key } of accepted) {
        const items = draft[key].items.map((i) => ({ ...i, text: i.text.trim() })).filter((i) => i.text);
        chosen[key] = items;
        body[key] = key === 'objective' ? items[0].text : items.map((i) => i.text);
      }
      body.rules_refs = mergeRefs(game.rules_refs, chosen);
      await api.games.update(game.id, body);
      await invalidate(keys.games, keys.game(game.id));
      toast.success('«Cómo se juega» guardado desde el reglamento');
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      className="max-w-lg"
      title="Revisa lo extraído del reglamento"
      description={`${counts.total} elemento${counts.total === 1 ? '' : 's'} con su página y cita${
        counts.unverified ? ` · ${counts.unverified} sin verificar` : ''
      }${extraction.discarded ? ` · ${extraction.discarded} descartado${extraction.discarded === 1 ? '' : 's'} por no indicar página o cita` : ''}.`}
      footer={
        <div className="flex gap-2">
          <button onClick={onClose} className="h-11 flex-1 rounded-xl border border-line text-sm hover:bg-surface-2">
            Cancelar
          </button>
          <button
            onClick={save}
            disabled={!accepted.length || saving}
            className="h-11 flex-[2] rounded-xl bg-violet-600 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
          >
            Guardar en la ficha ({accepted.length})
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        {!extraction.verifiable && (
          <p className="flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-100">
            <AlertTriangle className="size-4 shrink-0" />
            El reglamento son fotos o un escaneo sin texto: las citas no se pueden comprobar automáticamente. Revísalas en el visor.
          </p>
        )}
        {extraction.fallbackReason && (
          <p className="rounded-xl bg-surface p-2.5 text-xs text-zinc-400">Se envió el texto del PDF a la IA porque {extraction.fallbackReason}.</p>
        )}
        <p className="text-xs text-zinc-500">Las secciones aceptadas sustituyen a las de la ficha; las descartadas se quedan como están.</p>
        {SECTIONS.map(({ key, title }) => {
          const s = draft[key];
          const empty = extraction.sections[key].length === 0;
          return (
            <section key={key} aria-label={title} className={cn('card p-3', !s.accepted && 'opacity-60')}>
              <div className="flex items-center gap-2">
                <h3 className="flex-1 text-sm font-bold">{title}</h3>
                {!empty && (
                  <>
                    <button
                      onClick={() => set(key, { editing: !s.editing })}
                      aria-pressed={s.editing}
                      className={cn('flex h-8 items-center gap-1 rounded-lg px-2 text-xs hover:bg-surface-2', s.editing && 'bg-surface-2')}
                    >
                      <Pencil className="size-3.5" /> Editar
                    </button>
                    <button
                      onClick={() => set(key, { accepted: !s.accepted })}
                      aria-pressed={s.accepted}
                      aria-label={`${s.accepted ? 'Descartar' : 'Aceptar'} ${title}`}
                      className={cn(
                        'flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold',
                        s.accepted ? 'bg-emerald-500/15 text-emerald-300' : 'bg-surface-2 text-zinc-400',
                      )}
                    >
                      {s.accepted ? <Check className="size-3.5" /> : <X className="size-3.5" />} {s.accepted ? 'Aceptada' : 'Descartada'}
                    </button>
                  </>
                )}
              </div>
              {empty ? (
                <p className="mt-1.5 text-xs text-zinc-500">
                  {NOT_IN_RULEBOOK}. Se conserva lo que ya tenía la ficha.
                </p>
              ) : (
                <ol className="mt-2 space-y-2.5">
                  {s.items.map((it, i) => (
                    <li key={i} className="text-sm text-zinc-300">
                      {s.editing ? (
                        <div className="flex gap-1.5">
                          <textarea
                            value={it.text}
                            onChange={(e) => editItem(key, i, e.target.value)}
                            aria-label={`${title}, elemento ${i + 1}`}
                            rows={2}
                            className="field min-h-0 flex-1 py-1.5 text-sm"
                          />
                          <button
                            onClick={() => removeItem(key, i)}
                            aria-label={`Quitar ${title.toLowerCase()} ${i + 1}`}
                            className="self-start rounded-lg p-2 text-zinc-500 hover:bg-surface-2 hover:text-rose-300"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      ) : (
                        <span>{it.text}</span>
                      )}
                      <RefBadge page={it.page} verified={it.verified} onPage={onPage} />
                      <Quote quote={it.quote} />
                    </li>
                  ))}
                </ol>
              )}
            </section>
          );
        })}
      </div>
    </Dialog>
  );
}
