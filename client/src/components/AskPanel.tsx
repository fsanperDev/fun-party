import { BookOpen, HelpCircle, Loader2, Mic, Send, Trash2, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAiConfig } from '../hooks/useAi';
import { useRulebook } from '../hooks/useRulebook';
import { AI_PROVIDERS } from '../lib/ai';
import { askRulebook, clearHistory, loadHistory, saveHistory, SHEET_NOTICE, spokenAnswer, type AskItem } from '../lib/rulebooks/ask';
import { getRulebook, getRulebookFiles } from '../lib/rulebooks/store';
import { getRecognition, speak } from '../lib/speech';
import type { Game, Match } from '../lib/types';
import { cn } from '../lib/utils';
import { Quote, RefBadge } from './RulebookExtractDialog';
import { RulebookViewer } from './RulebookViewer';
import { Sheet } from './ui/Dialog';

const SPEAK_KEY = 'funparty.ask.speak';
const loadSpeak = () => {
  try {
    return localStorage.getItem(SPEAK_KEY) === '1';
  } catch {
    return false;
  }
};

/**
 * «Preguntar»: chat de dudas sobre las normas. Responde la IA del usuario solo con el reglamento
 * guardado (o con la ficha, avisándolo). Historial por partida (o por juego) en el dispositivo.
 */
export function AskPanel({
  open,
  onClose,
  game,
  match,
  scope,
  request,
}: {
  open: boolean;
  onClose: () => void;
  game: Game;
  match?: Match | null;
  /** Dónde se guarda el historial: `match:<id>` o `game:<id>`. */
  scope: string;
  /** Pregunta que llega por voz (se envía sola y la respuesta se lee). */
  request?: { question: string; spoken: boolean; n: number } | null;
}) {
  const ai = useAiConfig();
  const { data: rulebook } = useRulebook(game.id);
  const [items, setItems] = useState<AskItem[]>(() => loadHistory(scope));
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(loadSpeak);
  const [page, setPage] = useState<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const handled = useRef(0);
  const canListen = typeof window !== 'undefined' && !!getRecognition();

  useEffect(() => setItems(loadHistory(scope)), [scope]);
  useEffect(() => {
    if (open) setTimeout(() => endRef.current?.scrollIntoView?.({ block: 'end' }), 50);
  }, [open, items.length, busy]);

  async function ask(question: string, spoken = false) {
    const q = question.trim();
    if (!q || busy) return;
    if (!ai) return setError('Configura tu clave de IA en Ajustes › IA para poder preguntar.');
    setBusy(true);
    setError(null);
    setText('');
    try {
      // Se lee del dispositivo en el momento (al llegar por voz, la pantalla aún puede estar cargándolo).
      const meta = await getRulebook(game.id);
      const files = meta ? await getRulebookFiles(game.id) : [];
      const r = await askRulebook(ai, { game, question: q, rulebook: meta && files.length ? { meta, files } : null, match: match ?? null });
      const item: AskItem = { ...r, id: crypto.randomUUID?.() ?? String(Date.now()), at: new Date().toISOString() };
      const next = [...loadHistory(scope), item];
      saveHistory(scope, next);
      setItems(next);
      if (spoken || autoSpeak) speak(spokenAnswer(item));
    } catch (e) {
      setError((e as Error).message);
      setText(q);
    } finally {
      setBusy(false);
    }
  }

  // Preguntas por voz: cada una se envía una sola vez.
  useEffect(() => {
    if (!open || !request || handled.current === request.n) return;
    handled.current = request.n;
    if (request.question) void ask(request.question, request.spoken);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, request]);

  function listen() {
    const rec = getRecognition();
    if (!rec) return;
    setListening(true);
    let finalText = '';
    rec.onresult = (e) => {
      const r = e.results[e.results.length - 1];
      finalText = r[0].transcript;
      setText(finalText);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => {
      setListening(false);
      if (finalText.trim()) void ask(finalText, true);
    };
    rec.start();
  }

  function toggleSpeak() {
    const v = !autoSpeak;
    setAutoSpeak(v);
    try {
      localStorage.setItem(SPEAK_KEY, v ? '1' : '0');
    } catch {
      /* nada */
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={`Preguntar · ${game.name}`} className="h-[85dvh]">
      <div className="flex h-full flex-col">
        <div className="space-y-2">
          {rulebook ? (
            <p className="flex items-center gap-2 rounded-xl bg-surface px-3 py-2 text-xs text-zinc-400">
              <BookOpen className="size-4 shrink-0 text-violet-300" />
              Respondo solo con el reglamento oficial ({rulebook.file_name}) y te digo la página.
            </p>
          ) : (
            <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
              No hay reglamento guardado: respondo con las normas de la ficha. Para respuestas del reglamento oficial,{' '}
              <Link to={`/juegos/${encodeURIComponent(game.id)}`} onClick={onClose} className="font-semibold underline">
                súbelo en la ficha del juego
              </Link>
              .
            </p>
          )}
          {!ai && (
            <p className="rounded-xl bg-surface px-3 py-2 text-xs text-zinc-400">
              Para preguntar necesitas tu clave de IA en{' '}
              <Link to="/ajustes?tab=ia" onClick={onClose} className="font-semibold text-violet-300 underline">
                Ajustes › IA
              </Link>
              .
            </p>
          )}
        </div>

        <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto" aria-live="polite">
          {items.length === 0 && !busy && (
            <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-zinc-500">
              <HelpCircle className="size-8" />
              <p>
                Pregunta lo que quieras de las normas: «¿se puede robar del descarte?», «¿qué pasa si empatamos?»…
                {canListen ? ' También por voz.' : ''}
              </p>
            </div>
          )}
          {items.map((it) => (
            <div key={it.id} className="space-y-1.5">
              <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-violet-600 px-3 py-2 text-sm text-white">{it.question}</p>
              <div
                role="article"
                aria-label="Respuesta"
                className={cn(
                  'w-fit max-w-[92%] rounded-2xl rounded-bl-md border px-3 py-2 text-sm',
                  it.found ? 'border-line bg-surface text-zinc-200' : 'border-amber-500/30 bg-amber-500/10 text-amber-50',
                )}
              >
                {it.source === 'sheet' && <p className="mb-1 text-[11px] font-semibold text-amber-300">{SHEET_NOTICE}</p>}
                <p>{it.answer}</p>
                {it.citations.map((c, i) => (
                  <span key={i} className="mt-1 block">
                    <RefBadge page={c.page} verified={c.verified} onPage={rulebook ? setPage : undefined} />
                    <Quote quote={c.quote} />
                  </span>
                ))}
                {it.related?.page && rulebook && (
                  <button onClick={() => setPage(it.related!.page)} className="mt-1 text-xs text-violet-300 underline">
                    Ver «{it.related.section}» (pág. {it.related.page})
                  </button>
                )}
                {it.uncited && <p className="mt-1 text-[11px] text-amber-300">La IA no indicó dónde lo dice el reglamento: compruébalo antes de aplicarlo.</p>}
                <button onClick={() => speak(spokenAnswer(it))} aria-label="Leer respuesta" className="mt-1 block text-zinc-500 hover:text-zinc-200">
                  <Volume2 className="size-3.5" />
                </button>
              </div>
            </div>
          ))}
          {busy && (
            <p className="flex items-center gap-2 text-sm text-zinc-400">
              <Loader2 className="size-4 animate-spin" /> Buscando en el {rulebook ? 'reglamento' : 'ficha'}…
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-xl bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
              {error}
            </p>
          )}
          <div ref={endRef} />
        </div>

        <form
          className="mt-3 flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(text);
          }}
        >
          <textarea
            aria-label="Tu pregunta"
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void ask(text);
              }
            }}
            placeholder={listening ? 'Escuchando…' : 'Escribe tu duda…'}
            className="field max-h-28 min-h-11 flex-1 resize-none py-2.5"
          />
          {canListen && (
            <button
              type="button"
              onClick={listen}
              disabled={busy || listening}
              aria-label="Preguntar por voz"
              className={cn('flex size-11 items-center justify-center rounded-xl border border-line-strong', listening && 'bg-rose-500/20 text-rose-200')}
            >
              <Mic className="size-4" />
            </button>
          )}
          <button
            type="submit"
            disabled={busy || !text.trim()}
            aria-label="Enviar pregunta"
            className="flex size-11 items-center justify-center rounded-xl bg-violet-600 text-white disabled:opacity-50"
          >
            <Send className="size-4" />
          </button>
        </form>
        <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500">
          <button type="button" onClick={toggleSpeak} aria-pressed={autoSpeak} className="flex items-center gap-1 hover:text-zinc-300">
            {autoSpeak ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />} Leer en voz alta
          </button>
          {ai && <span>Con {AI_PROVIDERS[ai.provider].label}</span>}
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => {
                clearHistory(scope);
                setItems([]);
              }}
              className="flex items-center gap-1 hover:text-zinc-300"
            >
              <Trash2 className="size-3.5" /> Borrar historial
            </button>
          )}
        </div>
      </div>
      {rulebook && <RulebookViewer meta={rulebook} open={page !== null} page={page ?? 1} onClose={() => setPage(null)} />}
    </Sheet>
  );
}
