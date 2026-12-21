import {
  ArrowLeft,
  BookOpen,
  ExternalLink,
  HelpCircle,
  Eye,
  EyeOff,
  ImageIcon,
  Loader2,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Star,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AskPanel } from '../components/AskPanel';
import { GameFormDialog } from '../components/GameFormDialog';
import { GameIcon } from '../components/GameIcon';
import { GameImageDialog } from '../components/GameImageDialog';
import { ImagesDialog } from '../components/ImagesDialog';
import { Quote, RefBadge } from '../components/RulebookExtractDialog';
import { RulebookSection } from '../components/RulebookSection';
import { RulebookViewer } from '../components/RulebookViewer';
import { useRulebook } from '../hooks/useRulebook';
import { findRef, type SectionKey } from '../lib/rulebooks/extract';
import { keys, useGame, useInvalidate } from '../hooks/queries';
import { useAiAvailability, useAiRunning, useDeviceAiGeneration } from '../hooks/useAi';
import { useReadAloud } from '../hooks/useReadAloud';
import { ASK_EVENT, type AskRequest } from '../lib/speech';
import { api, LOCAL_MODE } from '../lib/api';
import type { Game } from '../lib/types';
import { canReadAloud, READ_RATES, readSegments } from '../lib/readAloud';
import { alpha, cn, gameRule } from '../lib/utils';

/** Barra para escuchar las normas: reproducir/pausar, paso anterior/siguiente, velocidad y parar. */
function ReadAloudBar({ reader, total, color }: { reader: ReturnType<typeof useReadAloud>; total: number; color: string }) {
  const { status, index, rate } = reader;
  if (status === 'idle')
    return (
      <button
        onClick={reader.play}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface text-sm font-semibold hover:bg-surface-2"
      >
        <Volume2 className="size-4" style={{ color }} /> Escuchar cómo se juega
      </button>
    );
  const btn = 'flex size-10 items-center justify-center rounded-xl hover:bg-white/10 disabled:opacity-40';
  return (
    <div
      role="region"
      aria-label="Lectura en voz alta"
      className="sticky top-2 z-20 flex items-center gap-1 rounded-2xl border border-line-strong bg-[#11131d]/95 p-1.5 shadow-xl backdrop-blur"
    >
      <button aria-label="Paso anterior" onClick={reader.prev} disabled={index === 0} className={btn}>
        <SkipBack className="size-4" />
      </button>
      {status === 'playing' ? (
        <button aria-label="Pausar" onClick={reader.pause} className={btn} style={{ background: alpha(color, 0.25) }}>
          <Pause className="size-4" />
        </button>
      ) : (
        <button aria-label="Continuar" onClick={reader.play} className={btn} style={{ background: alpha(color, 0.25) }}>
          <Play className="size-4" />
        </button>
      )}
      <button aria-label="Paso siguiente" onClick={reader.next} disabled={index >= total - 1} className={btn}>
        <SkipForward className="size-4" />
      </button>
      <p className="min-w-0 flex-1 truncate px-1 text-center text-xs text-zinc-300" aria-live="polite">
        {status === 'paused' ? 'En pausa · ' : ''}
        {index + 1} de {total}
      </p>
      <button
        aria-label={`Velocidad ${rate}×`}
        onClick={() => reader.setRate(READ_RATES[(READ_RATES.indexOf(rate as (typeof READ_RATES)[number]) + 1) % READ_RATES.length])}
        className="h-10 rounded-xl px-2 font-mono text-xs hover:bg-white/10"
      >
        {rate}×
      </button>
      <button aria-label="Parar lectura" onClick={reader.stop} className={btn}>
        <Square className="size-3.5 fill-current" />
      </button>
    </div>
  );
}

/** Página y cita de un paso, si viene del reglamento. */
function StepRef({ game, section, text, onPage }: { game: Game; section: SectionKey; text: string; onPage?: (p: number) => void }) {
  const ref = findRef(game.rules_refs, section, text);
  if (!ref) return null;
  return (
    <span onClick={(e) => e.stopPropagation()}>
      <RefBadge page={ref.page} verified={ref.verified} onPage={onPage} />
      <Quote quote={ref.quote} />
    </span>
  );
}

/** Contenido de normas reutilizado en la ficha y en el panel "Normas" de la partida. */
export function GameRules({ game }: { game: Game }) {
  const { data: rulebook } = useRulebook(game.id);
  const [page, setPage] = useState<number | null>(null);
  const onPage = rulebook ? setPage : undefined;
  const fromRulebook = game.rules_source === 'rulebook' && (game.rules_refs?.length ?? 0) > 0;
  const segments = useMemo(() => readSegments(game), [game]);
  const reader = useReadAloud(segments);
  const listRef = useRef<HTMLDivElement>(null);
  const reading = reader.status !== 'idle';

  // Mantiene a la vista el fragmento que se está leyendo.
  useEffect(() => {
    if (!reader.current) return;
    listRef.current?.querySelector(`[data-read="${reader.current}"]`)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [reader.current]);

  /** Props de cada fragmento: resaltado mientras suena y, durante la lectura, tocarlo salta a él. */
  const seg = (key: string) => {
    const i = segments.findIndex((s) => s.key === key);
    const active = reader.current === key;
    return {
      'data-read': key,
      'aria-current': active ? ('step' as const) : undefined,
      onClick: reading && i >= 0 ? () => reader.jump(i) : undefined,
      className: cn('rounded-xl transition-colors', active && 'bg-white/[0.07] ring-1 ring-white/15', reading && 'cursor-pointer'),
    };
  };

  return (
    <div className="space-y-6" ref={listRef}>
      {canReadAloud() && segments.length > 0 && <ReadAloudBar reader={reader} total={segments.length} color={game.color} />}
      {fromRulebook && (
        <p className="flex items-center gap-2 rounded-xl bg-surface px-3 py-2 text-xs text-zinc-400">
          <BookOpen className="size-4 shrink-0 text-violet-300" />
          Extraído del reglamento oficial. Cada paso indica su página{rulebook ? ' (pulsa para verla)' : ''} y la cita original.
        </p>
      )}
      {game.objective && (
        <div
          {...seg('objective')}
          className={cn('rounded-2xl border px-4 py-3', seg('objective').className)}
          style={{ borderColor: alpha(game.color, 0.35), background: alpha(game.color, 0.08) }}
        >
          <p className="text-[11px] font-bold tracking-[0.2em] uppercase" style={{ color: game.color }}>
            Objetivo
          </p>
          <p className="mt-1 text-[15px] text-zinc-100">
            {game.objective}
            <StepRef game={game} section="objective" text={game.objective} onPage={onPage} />
          </p>
        </div>
      )}
      {(
        [
          ['Preparación', 'setup', game.setup],
          ['Cómo se juega, paso a paso', 'rules', game.rules],
        ] as const
      ).map(
        ([title, section, steps]) =>
          steps.length > 0 && (
            <section key={title}>
              <h3 className="mb-3 text-lg font-bold">{title}</h3>
              <ol className="space-y-1">
                {steps.map((s, i) => {
                  const p = seg(`${section}-${i}`);
                  return (
                    <li key={i} {...p} className={cn('-mx-2 flex gap-3 px-2 py-1.5 text-sm leading-relaxed text-zinc-300', p.className)}>
                      <span
                        className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg font-mono text-[11px] font-bold"
                        style={{ background: alpha(game.color, 0.15), color: game.color }}
                      >
                        {i + 1}
                      </span>
                      <span>
                        {s}
                        <StepRef game={game} section={section} text={s} onPage={onPage} />
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>
          ),
      )}
      {game.scoring_notes.length > 0 && (
        <section>
          <h3 className="mb-3 text-lg font-bold">Puntuación</h3>
          <ul className="space-y-1">
            {game.scoring_notes.map((s, i) => {
              const p = seg(`scoring-${i}`);
              return (
                <li key={i} {...p} className={cn('-mx-2 flex gap-2 px-2 py-1 text-sm text-zinc-300', p.className)}>
                  <Star className="mt-0.5 size-4 shrink-0" style={{ color: game.color }} />
                  <span>
                    {s}
                    <StepRef game={game} section="scoring_notes" text={s} onPage={onPage} />
                  </span>
                </li>
              );
            })}
          </ul>
          <p {...seg('app')} className={cn('mt-4 border border-line bg-surface px-3 py-2.5 text-sm text-zinc-300', seg('app').className)}>
            <span className="text-[11px] font-bold tracking-wider text-violet-400 uppercase">En Fun Party</span> · {gameRule(game)}
          </p>
        </section>
      )}
      {game.rules_url && (
        <a
          href={game.rules_url}
          target="_blank"
          rel="noreferrer"
          className="flex h-11 items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface text-sm font-medium hover:bg-surface-2"
        >
          <ExternalLink className="size-4" /> Reglamento oficial del fabricante
        </a>
      )}
      {rulebook && <RulebookViewer meta={rulebook} open={page !== null} page={page ?? 1} onClose={() => setPage(null)} />}
    </div>
  );
}

export default function GameDetail() {
  const { id = '' } = useParams();
  const { data: game, isLoading, error } = useGame(id);
  const [editing, setEditing] = useState(false);
  const [managing, setManaging] = useState(false);
  const [imageDialog, setImageDialog] = useState<{ edit: string | null } | null>(null);
  const [asking, setAsking] = useState(false);
  const [askReq, setAskReq] = useState<{ question: string; spoken: boolean; n: number } | null>(null);
  useEffect(() => {
    const onAsk = (e: Event) => {
      setAskReq({ ...(e as CustomEvent<AskRequest>).detail, n: Date.now() });
      setAsking(true);
    };
    window.addEventListener(ASK_EVENT, onAsk);
    return () => window.removeEventListener(ASK_EVENT, onAsk);
  }, []);
  const [viewer, setViewer] = useState<string | null>(null);
  const invalidate = useInvalidate();
  const ai = useAiAvailability();
  const deviceAi = useDeviceAiGeneration();
  const [retrying, setRetrying] = useState(false);
  const generating = useAiRunning(id);
  const navigate = useNavigate();

  if (isLoading)
    return (
      <div className="mt-20 flex justify-center text-zinc-500">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  if (error || !game) return <p className="mt-10 text-center text-zinc-400">Juego no encontrado.</p>;

  async function toggleHidden() {
    if (!game) return;
    await api.games.update(game.id, { hidden: !game.hidden });
    await invalidate(keys.games, keys.game(game.id));
    toast.success(game.hidden ? `${game.name} vuelve a tus juegos` : `${game.name} oculto`);
    if (!game.hidden) navigate('/juegos');
  }

  return (
    <div className="-mx-4 -mt-4">
      <div className="px-4 pt-4 pb-5" style={{ background: `linear-gradient(180deg, ${alpha(game.color, 0.18)}, transparent)` }}>
        <Link to="/juegos" aria-label="Volver" className="inline-flex size-9 items-center justify-center rounded-xl bg-black/30 text-zinc-200 hover:bg-black/50">
          <ArrowLeft className="size-4" />
        </Link>
        <div className="mt-3 flex items-center gap-4">
          <div className="relative shrink-0">
            <button onClick={() => (game.image_url ? setViewer(game.image_url) : setImageDialog({ edit: null }))} aria-label={game.name}>
              <GameIcon game={game} className="h-32 w-26 rounded-2xl text-5xl" />
            </button>
            <button
              onClick={() => setImageDialog({ edit: null })}
              aria-label="Cambiar imagen"
              className="absolute -right-2 -bottom-2 flex size-9 items-center justify-center rounded-full border border-line-strong bg-[#11131d] text-zinc-100 shadow-lg hover:bg-surface-2"
            >
              <Pencil className="size-4" />
            </button>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold tracking-[0.2em] uppercase" style={{ color: game.color }}>
              {game.category}
            </p>
            <h1 className="mt-0.5 text-3xl font-extrabold tracking-tight">{game.name}</h1>
            {game.manufacturer && <p className="text-sm text-zinc-400">{game.manufacturer}</p>}
            <span className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-2 py-1 text-xs text-zinc-300">
              <Users className="size-3.5" /> {game.min_players}–{game.max_players} jugadores
            </span>
          </div>
        </div>
        {game.ai_status === 'pending' && (
          <p className="mt-4 flex items-center gap-2 text-sm text-violet-300">
            <Loader2 className="size-4 animate-spin" /> La IA está preparando las normas y la puntuación…
          </p>
        )}
        {game.ai_status === 'error' && <p className="mt-4 text-sm text-rose-300">La IA no pudo preparar la ficha: {game.ai_error}</p>}
        {/* Con la clave del dispositivo la generación corre en el navegador: si se cerró la app o falló, se puede reintentar. */}
        {(game.ai_status === 'error' || game.ai_status === 'pending') && !ai.server && ai.device && !generating && (
          <button
            disabled={retrying}
            onClick={async () => {
              setRetrying(true);
              try {
                await deviceAi.fill(game);
              } finally {
                setRetrying(false);
              }
            }}
            className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 px-2.5 py-1 text-xs text-violet-200 disabled:opacity-50"
          >
            <RotateCcw className="size-3.5" /> {game.ai_status === 'pending' ? '¿Se ha quedado parado? Reintentar' : 'Reintentar con IA'}
          </button>
        )}
        {game.description && <p className="mt-4 text-[15px] leading-relaxed text-zinc-300">{game.description}</p>}
      </div>

      <div className="space-y-6 px-4">
        <div className="flex gap-2">
          <Link
            to={`/nueva?juego=${encodeURIComponent(game.id)}`}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl text-base font-bold text-white"
            style={{ background: game.color }}
          >
            <Play className="size-4 fill-current" /> Jugar
          </Link>
          <button aria-label="Preguntar" onClick={() => setAsking(true)} className="flex size-12 items-center justify-center rounded-2xl border border-line-strong bg-surface hover:bg-surface-2">
            <HelpCircle className="size-4" />
          </button>
          <button aria-label="Editar parámetros" onClick={() => setEditing(true)} className="flex size-12 items-center justify-center rounded-2xl border border-line-strong bg-surface hover:bg-surface-2">
            <SlidersHorizontal className="size-4" />
          </button>
          <button
            aria-label={game.hidden ? 'Mostrar juego' : 'Ocultar juego'}
            onClick={toggleHidden}
            className="flex size-12 items-center justify-center rounded-2xl border border-line-strong bg-surface hover:bg-surface-2"
          >
            {game.hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
          </button>
        </div>

        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-base font-bold">Imágenes</h2>
            <button onClick={() => setManaging(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong px-2 py-1 text-xs text-zinc-300 hover:bg-surface-2">
              <ImageIcon className="size-3.5" /> Gestionar
            </button>
          </div>
          {game.images.length ? (
            <div className="no-scrollbar -mx-4 flex snap-x gap-2.5 overflow-x-auto px-4">
              {game.images.map((src, i) => (
                <button
                  key={i}
                  aria-label={`${game.name} ${i + 1}`}
                  onClick={() => setViewer(src)}
                  className="relative flex h-36 w-48 shrink-0 snap-start items-center justify-center overflow-hidden rounded-2xl text-4xl"
                  style={{ background: alpha(game.color, 0.15) }}
                >
                  <span aria-hidden>{game.emoji}</span>
                  <img
                    src={src}
                    alt={`${game.name} ${i + 1}`}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    onError={(e) => (e.currentTarget.style.display = 'none')}
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>
          ) : (
            <button onClick={() => setManaging(true)} className="w-full rounded-2xl border border-dashed border-line-strong py-6 text-sm text-zinc-500">
              {LOCAL_MODE ? 'Sin imágenes todavía. Añade una foto o un enlace de imagen.' : 'Sin imágenes todavía. Añade una foto o impórtalas de BoardGameGeek.'}
            </button>
          )}
        </section>

        <RulebookSection game={game} />

        <GameRules game={game} />
      </div>

      <GameFormDialog open={editing} onClose={() => setEditing(false)} game={game} />
      <ImagesDialog
        open={managing}
        onClose={() => setManaging(false)}
        game={game}
        onEdit={(src) => {
          setManaging(false);
          setImageDialog({ edit: src });
        }}
      />
      <AskPanel open={asking} onClose={() => setAsking(false)} game={game} scope={`game:${game.id}`} request={askReq} />
      <GameImageDialog game={game} open={imageDialog !== null} editSrc={imageDialog?.edit} onClose={() => setImageDialog(null)} />
      {createPortal(
        <AnimatePresence>
          {viewer && (
            <motion.div
              className="fixed inset-0 z-[80] flex items-center justify-center bg-black/90 p-4"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setViewer(null)}
            >
              <button aria-label="Cerrar" className="absolute top-4 right-4 rounded-full bg-white/10 p-2 text-white">
                <X className="size-5" />
              </button>
              <img src={viewer} alt="" referrerPolicy="no-referrer" className="max-h-full max-w-full rounded-xl object-contain" />
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}
