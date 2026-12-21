/**
 * Parte 5: preguntar dudas durante la partida.
 *
 * La IA del usuario responde SOLO con el reglamento guardado (o, si no hay, con las normas de
 * la ficha, avisándolo). Cada respuesta lleva la página y la frase original, que se comprueban
 * contra el texto del PDF igual que en «Cómo se juega». Si el reglamento no lo dice, la respuesta
 * es «El reglamento no lo aclara» y, como mucho, la sección más relacionada.
 */
import { parseJsonObject } from '../../../../server/src/core/ai-prompt';
import type { AiConfig } from '../ai/config';
import { AiError, callAi } from '../ai/providers';
import type { Game, Match } from '../types';
import { locateQuote, normalizeForQuote, rulebookPayload } from './extract';
import type { RulebookMeta } from './store';

export const NOT_IN_RULEBOOK_ANSWER = 'El reglamento no lo aclara.';
export const NOT_IN_SHEET_ANSWER = 'La ficha del juego no lo aclara.';
export const SHEET_NOTICE = 'Según la ficha del juego, no el reglamento oficial.';

export interface AskCitation {
  page: number;
  quote: string;
  verified: boolean;
}

export interface AskItem {
  id: string;
  question: string;
  at: string;
  /** De dónde sale la respuesta. */
  source: 'rulebook' | 'sheet';
  found: boolean;
  answer: string;
  citations: AskCitation[];
  /** Sección más relacionada cuando el reglamento no lo aclara. */
  related?: { section: string; page: number | null } | null;
  /** La IA respondió sin indicar dónde lo dice el reglamento. */
  uncited?: boolean;
}

// ---------------------------------------------------------------------------
// Instrucciones
// ---------------------------------------------------------------------------

const JSON_SHAPE = `Responde SOLO con un objeto JSON válido (sin markdown):
{"found": true o false,
 "answer": "respuesta",
 "citations": [{"page": 3, "quote": "frase original"}],
 "related": {"section": "nombre de la sección", "page": 4} o null}`;

export const askSystem = (gameName: string, source: 'rulebook' | 'sheet') =>
  source === 'rulebook'
    ? `Eres el árbitro de una partida de «${gameName}». Resuelves dudas usando ÚNICAMENTE el reglamento adjunto.

Reglas obligatorias:
1. No inventes, completes ni deduzcas reglas. No uses lo que sepas del juego ni de otras ediciones.
2. Si el reglamento responde a la duda: "found": true, "answer" en español de España, breve (de 2 a 4 frases), clara para leerse en voz alta, sin listas ni formato. En "citations" pon la página del ARCHIVO (empezando en 1; con texto, la de los marcadores «=== Página N ===») y la frase que lo dice copiada LITERALMENTE, en su idioma original (de 5 a 40 palabras, un único fragmento continuo, sin «...»).
3. Si el reglamento no lo dice: "found": false, "answer": "${NOT_IN_RULEBOOK_ANSWER}" y "citations": []. Como mucho, indica en "related" la sección más relacionada y su página, sin proponer ninguna regla.
4. El estado de la partida, si se incluye, solo sirve para entender la pregunta (quién, cuántos puntos, qué ronda); nunca para inventar reglas.

${JSON_SHAPE}`
    : `Eres el árbitro de una partida de «${gameName}». No hay reglamento oficial: resuelves dudas usando ÚNICAMENTE las normas de la ficha del juego que se incluyen.

Reglas obligatorias:
1. No inventes, completes ni deduzcas reglas. No uses lo que sepas del juego.
2. Si las normas responden a la duda: "found": true y "answer" en español de España, breve (de 2 a 4 frases), clara para leerse en voz alta, sin listas ni formato. "citations": [].
3. Si no lo dicen: "found": false, "answer": "${NOT_IN_SHEET_ANSWER}" y como mucho la sección más relacionada en "related" (con "page": null).
4. El estado de la partida, si se incluye, solo sirve para entender la pregunta.

${JSON_SHAPE}`;

/** Normas de la ficha como texto (cuando no hay reglamento). */
export function sheetText(game: Pick<Game, 'name' | 'objective' | 'setup' | 'rules' | 'scoring_notes'>) {
  const list = (title: string, items: string[]) => (items.length ? `${title}:\n${items.map((s, i) => `${i + 1}. ${s}`).join('\n')}` : '');
  return [
    game.objective ? `Objetivo: ${game.objective}` : '',
    list('Preparación', game.setup),
    list('Cómo se juega', game.rules),
    list('Puntuación', game.scoring_notes),
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Estado de la partida en pocas líneas (solo para entender preguntas como «¿cuánto le falta a Ana?»). */
export function matchState(m: Pick<Match, 'current_round' | 'players' | 'totals' | 'current_player_id' | 'status' | 'settings'>) {
  const scores = m.players.map((p) => `${p.name}: ${m.totals[p.id] ?? 0}`).join(', ');
  const turn = m.players.find((p) => p.id === m.current_player_id)?.name;
  const goal =
    m.settings.end_type === 'target' && m.settings.target_score != null
      ? ` La partida acaba al llegar a ${m.settings.target_score}.`
      : m.settings.end_type === 'rounds' && m.settings.rounds_count
        ? ` Se juegan ${m.settings.rounds_count} rondas.`
        : '';
  return `Ronda ${m.current_round}. ${turn ? `Turno de ${turn}. ` : ''}Puntuaciones: ${scores}.${goal}`;
}

// ---------------------------------------------------------------------------
// Validación de la respuesta
// ---------------------------------------------------------------------------

const toPage = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN);

export function validateAnswer(
  raw: Record<string, unknown>,
  source: 'rulebook' | 'sheet',
  meta: Pick<RulebookMeta, 'pages' | 'text'> | null,
): Omit<AskItem, 'id' | 'question' | 'at'> {
  const pages = meta?.pages ?? 0;
  const verifiable = !!meta?.text.some((t) => t.trim());
  const notFoundText = source === 'rulebook' ? NOT_IN_RULEBOOK_ANSWER : NOT_IN_SHEET_ANSWER;
  let answer = typeof raw.answer === 'string' ? raw.answer.trim().slice(0, 1200) : '';
  const saysNotFound = normalizeForQuote(answer).startsWith(normalizeForQuote(notFoundText).slice(0, 20));
  const found = raw.found === true && !!answer && !saysNotFound;

  const citations: AskCitation[] = [];
  if (source === 'rulebook' && found && Array.isArray(raw.citations)) {
    for (const c of raw.citations.slice(0, 4)) {
      if (!c || typeof c !== 'object') continue;
      const o = c as Record<string, unknown>;
      const page = toPage(o.page);
      const quote = typeof o.quote === 'string' ? o.quote.trim().replace(/^["«“']+|["»”']+$/g, '').slice(0, 600) : '';
      if (!quote || !Number.isInteger(page) || page < 1 || page > pages) continue;
      if (!verifiable) {
        citations.push({ page, quote, verified: false });
        continue;
      }
      const at = locateQuote(quote, meta!.text, page);
      citations.push(at === null ? { page, quote, verified: false } : { page: at, quote, verified: true });
    }
  }

  let related: AskItem['related'] = null;
  const r = raw.related as Record<string, unknown> | null | undefined;
  if (!found && r && typeof r === 'object' && typeof r.section === 'string' && r.section.trim()) {
    const page = toPage(r.page);
    related = { section: r.section.trim().slice(0, 120), page: source === 'rulebook' && Number.isInteger(page) && page >= 1 && page <= pages ? page : null };
  }

  if (!found) {
    // Siempre la frase exacta; nada de reglas inventadas tras ella.
    answer = notFoundText;
    if (related) answer += ` Lo más relacionado está en «${related.section}»${related.page ? `, página ${related.page}` : ''}.`;
  }

  return {
    source,
    found,
    answer,
    citations,
    related,
    ...(source === 'rulebook' && found && citations.length === 0 ? { uncited: true } : {}),
  };
}

// ---------------------------------------------------------------------------
// Pregunta
// ---------------------------------------------------------------------------

export interface AskInput {
  game: Pick<Game, 'name' | 'objective' | 'setup' | 'rules' | 'scoring_notes'>;
  question: string;
  /** Reglamento guardado (si lo hay). */
  rulebook?: { meta: RulebookMeta; files: Blob[] } | null;
  match?: Parameters<typeof matchState>[0] | null;
}

export async function askRulebook(cfg: AiConfig, input: AskInput, fetchImpl?: typeof fetch): Promise<Omit<AskItem, 'id' | 'at'>> {
  const question = input.question.trim().slice(0, 500);
  if (!question) throw new AiError('other', 'Escribe la pregunta.');
  const source = input.rulebook ? 'rulebook' : 'sheet';
  const state = input.match ? `\n\nEstado de la partida (solo para entender la pregunta): ${matchState(input.match)}` : '';

  let prompt: string;
  let attachments: Parameters<typeof callAi>[1]['attachments'] = [];
  if (input.rulebook) {
    const { meta, files } = input.rulebook;
    // Con texto seleccionable se envía el texto por páginas: más rápido y barato para cada pregunta.
    const hasText = meta.text.some((t) => t.trim());
    const payload = await rulebookPayload(meta, files, hasText ? 'para preguntas se envía el texto' : undefined);
    attachments = payload.attachments;
    prompt = `${payload.text ? `Reglamento, página a página:\n\n${payload.text}\n\n` : ''}Duda: ${question}${state}`;
  } else {
    prompt = `Normas de la ficha del juego «${input.game.name}»:\n\n${sheetText(input.game)}\n\nDuda: ${question}${state}`;
  }

  const text = await callAi(
    cfg,
    { system: askSystem(input.game.name, source), prompt, attachments, cacheAttachments: true, json: true, maxTokens: 1200, timeoutMs: 90_000 },
    fetchImpl,
  );
  let raw: Record<string, unknown>;
  try {
    raw = parseJsonObject(text);
  } catch {
    throw new AiError('other', 'La IA no devolvió la respuesta en el formato esperado. Inténtalo de nuevo.');
  }
  return { question, ...validateAnswer(raw, source, input.rulebook?.meta ?? null) };
}

// ---------------------------------------------------------------------------
// Historial (en el dispositivo, por partida o por juego)
// ---------------------------------------------------------------------------

const HISTORY_PREFIX = 'funparty.ask.';
const MAX_HISTORY = 50;

export const historyKey = (scope: string) => `${HISTORY_PREFIX}${scope}`;

export function loadHistory(scope: string): AskItem[] {
  try {
    const v = JSON.parse(localStorage.getItem(historyKey(scope)) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function saveHistory(scope: string, items: AskItem[]) {
  try {
    localStorage.setItem(historyKey(scope), JSON.stringify(items.slice(-MAX_HISTORY)));
  } catch {
    /* sin almacenamiento: el historial dura solo esta visita */
  }
}

export function clearHistory(scope: string) {
  try {
    localStorage.removeItem(historyKey(scope));
  } catch {
    /* nada */
  }
}

/** Texto para leer en voz alta (sin la cita, que puede estar en otro idioma). */
export const spokenAnswer = (item: Pick<AskItem, 'answer' | 'source' | 'citations'>) =>
  `${item.source === 'sheet' ? `${SHEET_NOTICE} ` : ''}${item.answer}${item.citations[0] ? ` Página ${item.citations[0].page} del reglamento.` : ''}`;
