import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';

const fixtures = path.resolve(__dirname, '../../server/test/fixtures');
const xml = (f: string) => fs.readFileSync(path.join(fixtures, f), 'utf8');
const ORIGIN = 'https://fsanperdev.github.io';
const env = { ALLOWED_ORIGINS: `${ORIGIN},http://localhost:5173` };

let bggCalls: { url: string; auth: string | null }[];
beforeEach(() => {
  bggCalls = [];
  vi.stubGlobal('fetch', async (input: RequestInfo, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get('authorization');
    bggCalls.push({ url, auth });
    if (auth !== 'Bearer token-bueno') return new Response('Unauthorized', { status: 401 });
    if (url.includes('/search?')) return new Response(xml('bgg-search.xml'));
    if (url.includes('/thing?id=63268')) return new Response(xml('bgg-thing.xml'));
    return new Response('<items></items>');
  });
});
afterEach(() => vi.unstubAllGlobals());

const call = (p: string, headers: Record<string, string> = {}, e: Record<string, string> = env, method = 'GET') =>
  worker.fetch(new Request(`https://fun-party-bgg.example.workers.dev${p}`, { method, headers: { origin: ORIGIN, ...headers } }), e);

describe('bgg-proxy (Cloudflare Worker)', () => {
  it('preflight CORS para el origen permitido', async () => {
    const r = await call('/search?q=dob', {}, env, 'OPTIONS');
    expect(r.status).toBe(204);
    expect(r.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(r.headers.get('access-control-allow-headers')).toContain('x-bgg-token');
  });

  it('rechaza orígenes no permitidos', async () => {
    const r = await call('/search?q=dob', { origin: 'https://otra-web.com', 'x-bgg-token': 'token-bueno' });
    expect(r.status).toBe(403);
    expect(bggCalls).toHaveLength(0);
  });

  it('sin token → 401 con mensaje claro', async () => {
    const r = await call('/search?q=dob');
    expect(r.status).toBe(401);
    expect((await r.json()).error).toContain('Falta el token');
  });

  it('búsqueda con el token del dispositivo (cabecera X-BGG-Token)', async () => {
    const r = await call('/search?q=dobble', { 'x-bgg-token': 'token-bueno' });
    expect(r.status).toBe(200);
    expect(r.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect((await r.json())[0]).toEqual({ id: 63268, name: 'Spot it!', year: 2009 });
    expect(bggCalls[0].url).toBe('https://boardgamegeek.com/xmlapi2/search?query=dobble&type=boardgame');
    expect(bggCalls[0].url).not.toContain('token');
  });

  it('ficha con el token guardado en el Worker (tiene prioridad)', async () => {
    const r = await call('/thing?id=63268', { 'x-bgg-token': 'otro' }, { ...env, BGG_API_TOKEN: 'token-bueno' });
    expect(r.status).toBe(200);
    expect((await r.json()).publisher).toBe('Asmodee');
    expect(bggCalls[0].auth).toBe('Bearer token-bueno');
  });

  it('token rechazado por BGG → 401', async () => {
    const r = await call('/search?q=dobble', { 'x-bgg-token': 'malo' });
    expect(r.status).toBe(401);
    expect((await r.json()).error).toContain('rechazó el token');
  });

  it('validación de parámetros y juego inexistente', async () => {
    expect((await call('/search?q=d', { 'x-bgg-token': 'token-bueno' })).status).toBe(400);
    expect((await call('/thing?id=abc', { 'x-bgg-token': 'token-bueno' })).status).toBe(400);
    expect((await call('/thing?id=5', { 'x-bgg-token': 'token-bueno' })).status).toBe(404);
    expect((await call('/otra', { 'x-bgg-token': 'token-bueno' })).status).toBe(404);
  });

  it('/health indica si el Worker tiene token propio', async () => {
    expect(await (await call('/health')).json()).toEqual({ ok: true, serverToken: false });
    expect(await (await call('/health', {}, { ...env, BGG_API_TOKEN: 'x' })).json()).toEqual({ ok: true, serverToken: true });
  });
});
