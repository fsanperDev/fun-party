import { describe, expect, it } from 'vitest';
import type { AiConfig } from '../ai/config';
import { parseCommand, parseQuestion } from '../voice';
import { askRulebook, loadHistory, matchState, NOT_IN_RULEBOOK_ANSWER, saveHistory, spokenAnswer, validateAnswer } from './ask';
import type { RulebookMeta } from './store';

const PAGES = [
  'Objetivo del juego: tener la menor puntuación posible al final de la partida.',
  'Preparación. Cada jugador recibe doce cartas boca abajo, colocadas en tres filas de cuatro.',
  'Desarrollo. En su turno, el jugador roba una carta del mazo o de la pila de descartes. La partida termina cuando un jugador alcanza los 100 puntos.',
];
const meta = (over: Partial<RulebookMeta> = {}): RulebookMeta => ({
  game_id: 'skyjo',
  kind: 'pdf',
  file_name: 'skyjo.pdf',
  size: 2000,
  pages: 3,
  source: 'upload',
  url: '',
  added_at: '2026-12-21T10:00:00Z',
  text: PAGES,
  ...over,
});
const game = { name: 'Skyjo', objective: 'Menos puntos', setup: ['Reparte 12 cartas'], rules: ['Roba una carta'], scoring_notes: ['Fin a 100'] };
const cfg: AiConfig = { provider: 'anthropic', model: 'm', apiKey: 'k' };
function fakeFetch(reply: unknown) {
  const calls: { body: Record<string, unknown> }[] = [];
  const f = (async (_url: string, init: RequestInit) => {
    calls.push({ body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(reply) }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe('voz: preguntas', () => {
  it('reconoce «pregunta», «una duda» y «¿se puede…?»', () => {
    expect(parseQuestion('Pregunta: se puede robar del descarte')).toBe('¿se puede robar del descarte?');
    expect(parseQuestion('una duda, ¿cuántas cartas se reparten?')).toBe('¿cuántas cartas se reparten?');
    expect(parseQuestion('Oye Fun Party, tengo una duda qué pasa si empatamos')).toBe('¿qué pasa si empatamos?');
    expect(parseQuestion('¿Se puede pasar el turno?')).toBe('¿Se puede pasar el turno?');
    expect(parseQuestion('qué pasa si alguien llega a 100')).toBe('¿qué pasa si alguien llega a 100?');
    expect(parseQuestion('pregunta')).toBe('');
  });

  it('no confunde las preguntas con otros comandos', () => {
    expect(parseQuestion('Skyjo, Ana, 10 puntos')).toBeNull();
    expect(parseQuestion('quién va ganando')).toBeNull();
    expect(parseCommand('una duda: se puede robar dos cartas', [])).toEqual({ type: 'ask', question: '¿se puede robar dos cartas?' });
    expect(parseCommand('quién va ganando', []).type).toBe('who');
  });
});

describe('respuestas solo desde el reglamento', () => {
  it('cita verificada en el PDF (y página corregida si la IA se equivoca)', () => {
    const a = validateAnswer(
      { found: true, answer: 'Sí, puedes robar del descarte.', citations: [{ page: 1, quote: 'el jugador roba una carta del mazo o de la pila de descartes' }] },
      'rulebook',
      meta(),
    );
    expect(a).toMatchObject({ found: true, citations: [{ page: 3, verified: true }] });
    expect(a.uncited).toBeUndefined();
  });

  it('cita inventada: «sin verificar»; sin cita: se avisa', () => {
    expect(validateAnswer({ found: true, answer: 'Sí.', citations: [{ page: 2, quote: 'Se puede robar dos cartas a la vez' }] }, 'rulebook', meta()).citations[0].verified).toBe(false);
    expect(validateAnswer({ found: true, answer: 'Sí.', citations: [] }, 'rulebook', meta()).uncited).toBe(true);
    expect(validateAnswer({ found: true, answer: 'Sí.', citations: [{ page: 9, quote: 'x y z w v' }] }, 'rulebook', meta()).citations).toEqual([]);
  });

  it('si no está en el reglamento: «El reglamento no lo aclara» y como mucho la sección relacionada', () => {
    const a = validateAnswer(
      { found: false, answer: 'No lo dice, pero normalmente se juega con comodines.', citations: [{ page: 1, quote: 'x' }], related: { section: 'Desarrollo', page: 3 } },
      'rulebook',
      meta(),
    );
    expect(a.found).toBe(false);
    expect(a.answer).toBe(`${NOT_IN_RULEBOOK_ANSWER} Lo más relacionado está en «Desarrollo», página 3.`);
    expect(a.citations).toEqual([]);
    // La IA dice «found: true» pero contesta que no lo aclara: se trata como no encontrado.
    expect(validateAnswer({ found: true, answer: 'El reglamento no lo aclara.' }, 'rulebook', meta()).found).toBe(false);
  });

  it('pregunta con PDF de texto: envía el texto por páginas, el estado de la partida y reglas estrictas', async () => {
    const { f, calls } = fakeFetch({ found: true, answer: 'Termina al llegar a 100 puntos.', citations: [{ page: 3, quote: 'La partida termina cuando un jugador alcanza los 100 puntos' }] });
    const r = await askRulebook(
      cfg,
      {
        game,
        question: '¿Cuándo termina?',
        rulebook: { meta: meta(), files: [new Blob(['%PDF-'])] },
        match: { current_round: 2, players: [{ id: 'a', name: 'Ana' } as never], totals: { a: 40 }, current_player_id: 'a', status: 'active', settings: { end_type: 'target', target_score: 100 } as never },
      },
      f,
    );
    expect(r).toMatchObject({ source: 'rulebook', found: true, citations: [{ page: 3, verified: true }] });
    const body = calls[0].body;
    expect(String(body.system)).toMatch(/ÚNICAMENTE el reglamento adjunto/);
    expect(String(body.system)).toContain(NOT_IN_RULEBOOK_ANSWER);
    const prompt = (body.messages as { content: unknown }[])[0].content as string;
    expect(prompt).toContain('=== Página 3 ===');
    expect(prompt).toContain('Ronda 2. Turno de Ana. Puntuaciones: Ana: 40.');
  });

  it('sin reglamento: responde con la ficha y lo avisa', async () => {
    const { f, calls } = fakeFetch({ found: true, answer: 'Se reparten 12 cartas.' });
    const r = await askRulebook(cfg, { game, question: '¿Cuántas cartas?' }, f);
    expect(r.source).toBe('sheet');
    expect(spokenAnswer(r)).toMatch(/^Según la ficha del juego, no el reglamento oficial\. Se reparten 12 cartas\.$/);
    expect((calls[0].body.messages as { content: string }[])[0].content).toContain('1. Reparte 12 cartas');
  });

  it('estado de la partida resumido', () => {
    expect(
      matchState({
        current_round: 3,
        players: [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Luis' }] as never,
        totals: { a: 10, b: 5 },
        current_player_id: 'b',
        status: 'active',
        settings: { end_type: 'rounds', rounds_count: 3 } as never,
      }),
    ).toBe('Ronda 3. Turno de Luis. Puntuaciones: Ana: 10, Luis: 5. Se juegan 3 rondas.');
  });

  it('historial por partida en el dispositivo', () => {
    const store = new Map<string, string>();
    globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as Storage;
    saveHistory('match:1', [{ id: 'x', question: '¿?', at: 'now', source: 'rulebook', found: false, answer: NOT_IN_RULEBOOK_ANSWER, citations: [] }]);
    expect(loadHistory('match:1')).toHaveLength(1);
    expect(loadHistory('match:2')).toEqual([]);
  });
});
