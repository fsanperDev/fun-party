import { describe, expect, it } from 'vitest';
import type { AiConfig } from '../ai/config';
import { callAi } from '../ai/providers';
import {
  extractRulesFromRulebook,
  findRef,
  locateQuote,
  mergeRefs,
  normalizeForQuote,
  quoteInText,
  validateExtraction,
} from './extract';
import type { RulebookMeta } from './store';

type Call = { url: string; body: Record<string, unknown> };
function fakeFetch(responses: { status: number; body: unknown }[]) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    const r = responses[Math.min(calls.length - 1, responses.length - 1)];
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const cfg = (provider: AiConfig['provider']): AiConfig => ({ provider, model: 'm', apiKey: 'k' });
const claudeReply = (obj: unknown) => ({ status: 200, body: { content: [{ type: 'text', text: JSON.stringify(obj) }] } });

const PAGES = [
  'SKYJO\nObjetivo del juego: tener la menor puntua-\nción posible al final de la partida.',
  'Preparación\nCada jugador recibe doce cartas boca abajo, colocadas en tres filas de cuatro.',
  'Fin de la partida\nLa partida termina cuando un jugador alcanza o supera los 100 puntos.',
];
const meta = (over: Partial<RulebookMeta> = {}): RulebookMeta => ({
  game_id: 'skyjo',
  kind: 'pdf',
  file_name: 'skyjo.pdf',
  size: 2000,
  pages: 3,
  source: 'upload',
  url: '',
  added_at: '2026-12-02T10:00:00Z',
  text: PAGES,
  ...over,
});
const pdfBlob = () => new Blob(['%PDF-1.7 prueba'], { type: 'application/pdf' });

describe('validador de citas', () => {
  it('normaliza acentos, mayúsculas, signos y palabras cortadas por guion', () => {
    expect(normalizeForQuote('Puntua-\nción  ¡FINAL!')).toBe('puntuacion final');
    expect(quoteInText('tener la menor puntuación posible', PAGES[0])).toBe(true);
    expect(quoteInText('«Cada jugador recibe DOCE cartas boca abajo»', PAGES[1])).toBe(true);
  });

  it('tolera espacios partidos por pdf.js y citas con «...» en orden', () => {
    expect(quoteInText('cada jugador recibe doce cartas', 'Cada juga dor recibe do ce cartas')).toBe(true);
    expect(quoteInText('Cada jugador recibe ... en tres filas de cuatro', PAGES[1])).toBe(true);
    expect(quoteInText('en tres filas ... Cada jugador recibe', PAGES[1])).toBe(false);
  });

  it('no da por buena una cita inventada', () => {
    expect(quoteInText('Gana quien tenga más puntos', PAGES.join('\n'))).toBe(false);
  });

  it('localiza la cita en otra página o cruzando el salto de página', () => {
    expect(locateQuote('alcanza o supera los 100 puntos', PAGES, 1)).toBe(3);
    expect(locateQuote('tres filas de cuatro. Fin de la partida', PAGES, 2)).toBe(2);
    expect(locateQuote('no existe en ningún sitio', PAGES, 1)).toBeNull();
  });

  it('valida la respuesta: descarta sin página o sin cita, marca sin verificar y corrige la página', () => {
    const x = validateExtraction(
      {
        language: 'es',
        objective: { text: 'Tener la menor puntuación.', page: 1, quote: 'tener la menor puntuación posible' },
        setup: [
          { text: 'Reparte 12 cartas boca abajo.', page: 2, quote: 'Cada jugador recibe doce cartas boca abajo' },
          { text: 'Sin página', quote: 'Cada jugador recibe doce cartas' },
          { text: 'Sin cita', page: 2, quote: '' },
          { text: 'Página imposible', page: 9, quote: 'Cada jugador recibe doce cartas' },
        ],
        rules: [
          { text: 'Termina a los 100 puntos.', page: 1, quote: 'La partida termina cuando un jugador alcanza o supera los 100 puntos' },
          { text: 'Regla inventada', page: 3, quote: 'El jugador más joven empieza' },
        ],
        scoring_notes: [{ text: 'No aparece en el reglamento' }],
      },
      meta(),
    );
    expect(x.discarded).toBe(3);
    expect(x.verifiable).toBe(true);
    expect(x.sections.objective).toEqual([{ text: 'Tener la menor puntuación.', page: 1, quote: 'tener la menor puntuación posible', verified: true }]);
    expect(x.sections.setup).toHaveLength(1);
    expect(x.sections.rules[0]).toMatchObject({ page: 3, verified: true, pageCorrected: true });
    expect(x.sections.rules[1]).toMatchObject({ verified: false, page: 3 });
    expect(x.sections.scoring_notes).toEqual([]);
  });

  it('fotos o PDF escaneado: no se puede verificar, todo queda «sin verificar»', () => {
    const x = validateExtraction({ objective: { text: 'a', page: 1, quote: 'algo literal' } }, meta({ kind: 'images', text: ['', '', ''] }));
    expect(x.verifiable).toBe(false);
    expect(x.sections.objective[0].verified).toBe(false);
  });

  it('referencias: se sustituyen solo las secciones aceptadas', () => {
    const prev = [
      { section: 'setup' as const, text: 'viejo', page: 1, quote: 'q', verified: true },
      { section: 'rules' as const, text: 'viejo', page: 1, quote: 'q', verified: true },
    ];
    const refs = mergeRefs(prev, { rules: [{ text: 'nuevo', page: 2, quote: 'q2', verified: false }] });
    expect(refs).toEqual([prev[0], { section: 'rules', text: 'nuevo', page: 2, quote: 'q2', verified: false }]);
    expect(findRef(refs, 'rules', 'nuevo')?.page).toBe(2);
    expect(findRef(refs, 'rules', 'viejo')).toBeUndefined();
  });
});

describe('envío del reglamento a la IA', () => {
  it('Claude: PDF como documento (con caché) antes del texto', async () => {
    const { f, calls } = fakeFetch([{ status: 200, body: { content: [{ type: 'text', text: 'ok' }] } }]);
    await callAi(cfg('anthropic'), { prompt: 'p', attachments: [{ type: 'pdf', name: 'r.pdf', data: 'QUJD' }], cacheAttachments: true }, f);
    const content = (calls[0].body.messages as { content: unknown[] }[])[0].content;
    expect(content).toEqual([
      { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'QUJD' }, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: 'p' },
    ]);
  });

  it('ChatGPT: PDF como archivo y fotos como image_url', async () => {
    const { f, calls } = fakeFetch([{ status: 200, body: { choices: [{ message: { content: 'ok' } }] } }]);
    await callAi(
      cfg('openai'),
      { prompt: 'p', attachments: [{ type: 'pdf', name: 'r.pdf', data: 'QUJD' }, { type: 'image', mime: 'image/png', data: 'WFla' }] },
      f,
    );
    const content = (calls[0].body.messages as { content: unknown[] }[])[0].content;
    expect(content).toEqual([
      { type: 'file', file: { filename: 'r.pdf', file_data: 'data:application/pdf;base64,QUJD' } },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,WFla' } },
      { type: 'text', text: 'p' },
    ]);
  });

  it('Gemini: PDF como inline_data', async () => {
    const { f, calls } = fakeFetch([{ status: 200, body: { candidates: [{ content: { parts: [{ text: 'ok' }] } }] } }]);
    await callAi(cfg('gemini'), { prompt: 'p', attachments: [{ type: 'pdf', name: 'r.pdf', data: 'QUJD' }] }, f);
    expect((calls[0].body.contents as { parts: unknown[] }[])[0].parts).toEqual([
      { inline_data: { mime_type: 'application/pdf', data: 'QUJD' } },
      { text: 'p' },
    ]);
  });

  it('extrae y valida con el PDF adjunto e instrucciones de no interpretar', async () => {
    const { f, calls } = fakeFetch([
      claudeReply({ objective: { text: 'Menor puntuación', page: 1, quote: 'tener la menor puntuación posible' }, setup: [], rules: [], scoring_notes: [] }),
    ]);
    const x = await extractRulesFromRulebook(cfg('anthropic'), 'Skyjo', meta(), [pdfBlob()], f);
    expect(x.sentAs).toBe('pdf');
    expect(x.sections.objective[0].verified).toBe(true);
    expect(String(calls[0].body.system)).toMatch(/ÚNICAMENTE información que aparezca en el reglamento/);
    const content = (calls[0].body.messages as { content: { type: string }[] }[])[0].content;
    expect(content[0].type).toBe('document');
  });

  it('si el proveedor rechaza el PDF, reintenta enviando el texto con marcadores de página', async () => {
    const { f, calls } = fakeFetch([
      { status: 400, body: { error: { message: 'PDF documents are not supported by this model' } } },
      claudeReply({ objective: null, setup: [], rules: [], scoring_notes: [] }),
    ]);
    const x = await extractRulesFromRulebook(cfg('anthropic'), 'Skyjo', meta(), [pdfBlob()], f);
    expect(calls).toHaveLength(2);
    expect(x.sentAs).toBe('text');
    expect(x.fallbackReason).toMatch(/no aceptó el PDF/);
    const second = (calls[1].body.messages as { content: unknown }[])[0].content;
    expect(second).toMatch(/=== Página 2 ===\nPreparación/);
  });

  it('PDF demasiado grande: se envía el texto directamente; si es un escaneo, error claro', async () => {
    const { f, calls } = fakeFetch([claudeReply({ setup: [] })]);
    const x = await extractRulesFromRulebook(cfg('anthropic'), 'Skyjo', meta({ size: 20 * 1024 * 1024 }), [pdfBlob()], f);
    expect(x.sentAs).toBe('text');
    expect(typeof (calls[0].body.messages as { content: unknown }[])[0].content).toBe('string');
    await expect(
      extractRulesFromRulebook(cfg('anthropic'), 'Skyjo', meta({ size: 20 * 1024 * 1024, text: ['', '', ''] }), [pdfBlob()], f),
    ).rejects.toThrow(/escaneo/);
  });

  it('respuesta sin JSON: error claro', async () => {
    const { f } = fakeFetch([{ status: 200, body: { content: [{ type: 'text', text: 'Lo siento, no puedo.' }] } }]);
    await expect(extractRulesFromRulebook(cfg('anthropic'), 'Skyjo', meta(), [pdfBlob()], f)).rejects.toThrow(/formato esperado/);
  });
});
