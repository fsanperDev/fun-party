import { describe, expect, it } from 'vitest';
import { clearAiConfig, loadAiConfig, saveAiConfig, type AiConfig } from './config';
import { generateGameSheet, testAiKey } from './index';
import { AiError, callAi } from './providers';

type Call = { url: string; init: RequestInit & { headers: Record<string, string> } };

/** fetch simulado: guarda la petición y devuelve la respuesta indicada. */
function fakeFetch(status: number, body: unknown, calls: Call[] = []) {
  const f = (async (url: string, init: Call['init']) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const cfg = (provider: AiConfig['provider'], model = 'modelo-x'): AiConfig => ({ provider, model, apiKey: 'clave-secreta' });
const body = (c: Call) => JSON.parse(String(c.init.body));

describe('adaptadores de IA', () => {
  it('Claude: URL, cabeceras de navegador y lectura del texto', async () => {
    const { f, calls } = fakeFetch(200, { content: [{ type: 'text', text: 'hola' }] });
    expect(await callAi(cfg('anthropic'), { prompt: 'p', system: 's', maxTokens: 50 }, f)).toBe('hola');
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[0].init.headers).toMatchObject({
      'x-api-key': 'clave-secreta',
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    });
    expect(body(calls[0])).toMatchObject({ model: 'modelo-x', max_tokens: 50, system: 's', messages: [{ role: 'user', content: 'p' }] });
  });

  it('ChatGPT: Bearer, modo JSON y lectura del mensaje', async () => {
    const { f, calls } = fakeFetch(200, { choices: [{ message: { content: '{"a":1}' } }] });
    expect(await callAi(cfg('openai'), { prompt: 'p', json: true }, f)).toBe('{"a":1}');
    expect(calls[0].url).toBe('https://api.openai.com/v1/chat/completions');
    expect(calls[0].init.headers.authorization).toBe('Bearer clave-secreta');
    expect(body(calls[0])).toMatchObject({ model: 'modelo-x', response_format: { type: 'json_object' } });
  });

  it('Gemini: modelo en la URL, x-goog-api-key y JSON', async () => {
    const { f, calls } = fakeFetch(200, { candidates: [{ content: { parts: [{ text: 'uno ' }, { text: 'dos' }] } }] });
    expect(await callAi(cfg('gemini', 'gemini-3.8-flash'), { prompt: 'p', json: true }, f)).toBe('uno dos');
    expect(calls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
    expect(calls[0].init.headers['x-goog-api-key']).toBe('clave-secreta');
    expect(body(calls[0]).generationConfig.responseMimeType).toBe('application/json');
  });

  it('la clave nunca va en la URL', async () => {
    for (const p of ['anthropic', 'openai', 'gemini'] as const) {
      const { f, calls } = fakeFetch(200, { content: [{ type: 'text', text: 'x' }], choices: [{ message: { content: 'x' } }], candidates: [{ content: { parts: [{ text: 'x' }] } }] });
      await callAi(cfg(p), { prompt: 'p' }, f);
      expect(calls[0].url).not.toContain('clave-secreta');
    }
  });
});

describe('errores traducidos', () => {
  it.each([
    ['anthropic', 401, { error: { message: 'invalid x-api-key' } }, 'auth', 'no es válida'],
    ['gemini', 400, { error: { message: 'API key not valid. Please pass a valid API key.' } }, 'auth', 'no es válida'],
    ['openai', 429, { error: { message: 'You exceeded your current quota' } }, 'quota', 'saldo'],
    ['anthropic', 400, { error: { message: 'Your credit balance is too low' } }, 'quota', 'saldo'],
    ['openai', 404, { error: { message: 'The model `x` does not exist' } }, 'model', 'modelo'],
    ['anthropic', 500, { error: { message: 'Internal server error' } }, 'other', 'Internal server error'],
  ] as const)('%s %i → %s', async (provider, status, data, kind, text) => {
    const { f } = fakeFetch(status, data);
    const err = await callAi(cfg(provider), { prompt: 'p' }, f).catch((e) => e);
    expect(err).toBeInstanceOf(AiError);
    expect(err.kind).toBe(kind);
    expect(err.message).toContain(text);
  });

  it('servidor saturado: mensaje claro y reintento automático', async () => {
    const calls: Call[] = [];
    const busy = { error: { message: 'This model is currently experiencing high demand. Please try again later.' } };
    const err = await callAi(cfg('gemini'), { prompt: 'p' }, fakeFetch(503, busy, calls).f, [1, 1]).catch((e) => e);
    expect(err.kind).toBe('busy');
    expect(err.message).toContain('saturados');
    expect(calls).toHaveLength(3);
  });

  it('servidor saturado que se recupera al reintentar', async () => {
    let n = 0;
    const f = (async () =>
      ++n < 2
        ? new Response(JSON.stringify({ error: { message: 'Overloaded' } }), { status: 529 })
        : new Response(JSON.stringify({ content: [{ type: 'text', text: 'OK' }] }), { status: 200 })) as unknown as typeof fetch;
    expect(await callAi(cfg('anthropic'), { prompt: 'p' }, f, [1])).toBe('OK');
  });

  it('sin conexión', async () => {
    const f = (async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const err = await callAi(cfg('openai'), { prompt: 'p' }, f).catch((e) => e);
    expect(err.kind).toBe('network');
  });

  it('tiempo de espera agotado', async () => {
    const f = ((_u: string, init: RequestInit) =>
      new Promise((_r, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('x'), { name: 'AbortError' }))))) as unknown as typeof fetch;
    const err = await callAi(cfg('gemini'), { prompt: 'p', timeoutMs: 20 }, f).catch((e) => e);
    expect(err.kind).toBe('timeout');
  });

  it('respuesta vacía', async () => {
    const { f } = fakeFetch(200, { content: [] });
    await expect(callAi(cfg('anthropic'), { prompt: 'p' }, f)).rejects.toThrow('vacía');
  });
});

describe('funciones de alto nivel', () => {
  it('generateGameSheet extrae el JSON aunque venga entre ```', async () => {
    const sheet = { name: 'Dobble', mode: 'points', rules: ['Encuentra el símbolo'] };
    const { f, calls } = fakeFetch(200, { content: [{ type: 'text', text: 'Aquí tienes:\n```json\n' + JSON.stringify(sheet) + '\n```' }] });
    expect(await generateGameSheet(cfg('anthropic'), 'Dobble', 'Editorial: Asmodee', f)).toEqual(sheet);
    const prompt = body(calls[0]).messages[0].content as string;
    expect(prompt).toContain('"Dobble"');
    expect(prompt).toContain('Editorial: Asmodee');
  });

  it('generateGameSheet falla con un mensaje claro si no hay JSON', async () => {
    const { f } = fakeFetch(200, { content: [{ type: 'text', text: 'No conozco ese juego' }] });
    await expect(generateGameSheet(cfg('anthropic'), 'X', undefined, f)).rejects.toThrow('JSON');
  });

  it('testAiKey hace una petición mínima', async () => {
    const { f, calls } = fakeFetch(200, { choices: [{ message: { content: 'OK' } }] });
    await testAiKey(cfg('openai'), f);
    expect(body(calls[0]).max_completion_tokens).toBe(20);
  });
});

describe('configuración guardada en el dispositivo', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
  };

  it('guarda, carga y borra; modelo por defecto si se deja vacío', () => {
    const s = mem();
    expect(loadAiConfig(s)).toBeNull();
    saveAiConfig({ provider: 'gemini', apiKey: '  AIzaXYZ  ', model: '' }, s);
    expect(loadAiConfig(s)).toEqual({ provider: 'gemini', apiKey: 'AIzaXYZ', model: 'gemini-3.8-flash' });
    clearAiConfig(s);
    expect(loadAiConfig(s)).toBeNull();
  });

  it('ignora datos corruptos o de otro proveedor', () => {
    const s = mem();
    s.setItem('funparty.ai.v1', '{no json');
    expect(loadAiConfig(s)).toBeNull();
    s.setItem('funparty.ai.v1', JSON.stringify({ provider: 'otro', apiKey: 'x' }));
    expect(loadAiConfig(s)).toBeNull();
  });
});
