import { beforeEach, describe, expect, it } from 'vitest';
import { bggSearch, bggThing, clearBggConfig, loadBggConfig, saveBggConfig, testBggConnection, thingToGameFields, validProxyUrl, type BggThing } from './bgg';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    window: { dispatchEvent: () => true },
  });
});

type Call = { url: string; headers: Record<string, string> };
const mockFetch = (calls: Call[], respond: (url: string) => [number, unknown]) =>
  (async (input: RequestInfo, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    const [status, body] = respond(url);
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;

const PROXY = 'https://fun-party-bgg.demo.workers.dev';

describe('BGG en el cliente', () => {
  it('guarda la configuración solo en este dispositivo y limpia la barra final', () => {
    saveBggConfig({ proxyUrl: `${PROXY}///`, token: '  tok  ' });
    expect(loadBggConfig()).toEqual({ proxyUrl: PROXY, token: 'tok' });
    clearBggConfig();
    expect(loadBggConfig().token).toBe('');
  });

  it('valida la dirección del intermediario', () => {
    expect(validProxyUrl(PROXY)).toBe(true);
    expect(validProxyUrl('http://localhost:8787')).toBe(true);
    expect(validProxyUrl('http://inseguro.com')).toBe(false);
    expect(validProxyUrl('')).toBe(false);
  });

  it('intermediario: el token va en X-BGG-Token y nunca en la URL', async () => {
    const calls: Call[] = [];
    const f = mockFetch(calls, () => [200, [{ id: 1, name: 'Dobble', year: 2009 }]]);
    const r = await bggSearch({ kind: 'proxy', cfg: { proxyUrl: PROXY, token: 'secreto' } }, 'dob ble', f);
    expect(r[0].name).toBe('Dobble');
    expect(calls[0].url).toBe(`${PROXY}/search?q=dob%20ble`);
    expect(calls[0].headers['x-bgg-token']).toBe('secreto');
  });

  it('intermediario sin token del dispositivo: no envía la cabecera', async () => {
    const calls: Call[] = [];
    await bggThing({ kind: 'proxy', cfg: { proxyUrl: PROXY, token: '' } }, 13, mockFetch(calls, () => [200, { id: 13 }]));
    expect(calls[0].headers['x-bgg-token']).toBeUndefined();
  });

  it('servidor propio: usa /api/bgg sin token', async () => {
    const calls: Call[] = [];
    await bggSearch({ kind: 'server', apiBase: '' }, 'catan', mockFetch(calls, () => [200, []]));
    expect(calls[0].url).toBe('/api/bgg/search?q=catan');
    expect(calls[0].headers['x-bgg-token']).toBeUndefined();
  });

  it('errores con el mensaje del intermediario', async () => {
    const f = mockFetch([], () => [401, { error: 'BoardGameGeek rechazó el token.' }]);
    await expect(bggSearch({ kind: 'proxy', cfg: { proxyUrl: PROXY, token: 'x' } }, 'abc', f)).rejects.toThrow('rechazó el token');
    const down = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    await expect(bggSearch({ kind: 'proxy', cfg: { proxyUrl: PROXY, token: '' } }, 'abc', down)).rejects.toThrow('No se pudo conectar con el intermediario');
  });

  it('«Probar conexión»: pide token si el intermediario no tiene uno', async () => {
    const f = mockFetch([], (u) => (u.endsWith('/health') ? [200, { ok: true, serverToken: false }] : [200, []]));
    await expect(testBggConnection({ proxyUrl: PROXY, token: '' }, f)).rejects.toThrow('pega tu token');
    await expect(testBggConnection({ proxyUrl: PROXY, token: 't' }, f)).resolves.toBe('Conectado con tu token');
    const g = mockFetch([], (u) => (u.endsWith('/health') ? [200, { ok: true, serverToken: true }] : [200, []]));
    await expect(testBggConnection({ proxyUrl: PROXY, token: '' }, g)).resolves.toContain('su propio token');
  });

  it('convierte la ficha de BGG en campos de Fun Party', () => {
    const t: BggThing = {
      id: 63268, name: 'Spot it!', year: 2009, publisher: 'Asmodee', publishers: ['Asmodee'], minPlayers: 2, maxPlayers: 8,
      playingTime: 15, categories: ['Party Game'], image: 'https://img/x.jpg', thumbnail: null, description: 'English text', alternateNames: ['Dobble', 'spot it!'],
    };
    expect(thingToGameFields(t)).toEqual({
      name: 'Spot it!', manufacturer: 'Asmodee', min_players: 2, max_players: 8, category: 'Party Game', bgg_id: 63268, image: 'https://img/x.jpg', aliases: ['Dobble'],
    });
  });
});
