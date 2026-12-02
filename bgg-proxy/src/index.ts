/**
 * Intermediario de Fun Party para BoardGameGeek (Cloudflare Worker).
 *
 * Por qué existe: la XML API de BGG no permite peticiones desde una página web
 * (no envía cabeceras CORS) y exige un token. Este Worker hace la petición desde
 * el servidor de Cloudflare y devuelve JSON a la web.
 *
 * Token, por orden de preferencia:
 *   1. Secreto del Worker `BGG_API_TOKEN` (lo usa cualquiera de las webs permitidas).
 *   2. Cabecera `X-BGG-Token` enviada por la app (token guardado en el dispositivo).
 * El Worker no guarda ni registra el token recibido.
 *
 * Endpoints (GET): /search?q=texto  ·  /thing?id=123  ·  /health
 */
import { BGG_API, parseSearch, parseThing } from '../../server/src/core/bgg';

export interface Env {
  BGG_API_TOKEN?: string;
  /** Orígenes permitidos separados por comas (p. ej. https://usuario.github.io). */
  ALLOWED_ORIGINS?: string;
}

const CACHE_SECONDS = 24 * 60 * 60;
const RATE_LIMIT = 60; // peticiones por minuto e IP (por instancia, aproximado)
const hits = new Map<string, { n: number; reset: number }>();

function allowedOrigin(req: Request, env: Env): string | null {
  const origin = req.headers.get('origin');
  if (!origin) return null;
  const list = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
  return list.includes(origin) ? origin : null;
}

function corsHeaders(origin: string): Record<string, string> {
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, OPTIONS',
    'access-control-allow-headers': 'x-bgg-token, content-type',
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
}

const json = (data: unknown, status: number, origin: string | null, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...(origin ? corsHeaders(origin) : {}), ...extra },
  });

function rateLimited(req: Request): boolean {
  const ip = req.headers.get('cf-connecting-ip') ?? 'local';
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || h.reset < now) {
    hits.set(ip, { n: 1, reset: now + 60_000 });
    return false;
  }
  h.n++;
  return h.n > RATE_LIMIT;
}

type CacheLike = { match(k: Request): Promise<Response | undefined>; put(k: Request, r: Response): Promise<void> };
const edgeCache = (): CacheLike | null => (globalThis as { caches?: { default?: CacheLike } }).caches?.default ?? null;

/** Pide a BGG (con caché de 24 h por URL, sin incluir el token en la clave). */
async function fetchBgg(path: string, token: string): Promise<{ status: number; xml: string }> {
  const url = `${BGG_API}/${path}`;
  const cache = edgeCache();
  const key = new Request(url);
  const cached = await cache?.match(key);
  if (cached) return { status: 200, xml: await cached.text() };
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}`, 'user-agent': 'FunParty-BGG-Proxy/1.0' } });
  const xml = await res.text();
  if (res.ok && cache)
    await cache.put(key, new Response(xml, { headers: { 'content-type': 'text/xml', 'cache-control': `public, max-age=${CACHE_SECONDS}` } }));
  return { status: res.status, xml };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const origin = allowedOrigin(req, env);

    if (req.method === 'OPTIONS') {
      return origin ? new Response(null, { status: 204, headers: corsHeaders(origin) }) : new Response(null, { status: 403 });
    }
    if (url.pathname === '/health') return json({ ok: true, serverToken: Boolean(env.BGG_API_TOKEN) }, 200, origin);
    if (req.headers.get('origin') && !origin) return json({ error: 'Origen no permitido. Añádelo a ALLOWED_ORIGINS.' }, 403, null);
    if (req.method !== 'GET') return json({ error: 'Método no permitido' }, 405, origin);
    if (rateLimited(req)) return json({ error: 'Demasiadas peticiones. Espera un minuto.' }, 429, origin);

    const token = env.BGG_API_TOKEN || req.headers.get('x-bgg-token')?.trim();
    if (!token) return json({ error: 'Falta el token de BoardGameGeek. Añádelo en Ajustes › IA y BGG.' }, 401, origin);

    try {
      if (url.pathname === '/search') {
        const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
        if (q.length < 2) return json({ error: 'Escribe al menos 2 letras' }, 400, origin);
        const r = await fetchBgg(`search?query=${encodeURIComponent(q)}&type=boardgame`, token);
        if (r.status === 401 || r.status === 403) return json({ error: 'BoardGameGeek rechazó el token.' }, 401, origin);
        if (r.status !== 200) return json({ error: `BoardGameGeek respondió ${r.status}` }, 502, origin);
        return json(parseSearch(r.xml), 200, origin);
      }
      if (url.pathname === '/thing') {
        const id = Number(url.searchParams.get('id'));
        if (!Number.isInteger(id) || id <= 0) return json({ error: 'Id de BoardGameGeek no válido' }, 400, origin);
        const r = await fetchBgg(`thing?id=${id}`, token);
        if (r.status === 401 || r.status === 403) return json({ error: 'BoardGameGeek rechazó el token.' }, 401, origin);
        if (r.status !== 200) return json({ error: `BoardGameGeek respondió ${r.status}` }, 502, origin);
        const thing = parseThing(r.xml);
        return thing ? json(thing, 200, origin) : json({ error: 'Ese juego no existe en BoardGameGeek' }, 404, origin);
      }
      return json({ error: 'Ruta no encontrada' }, 404, origin);
    } catch {
      return json({ error: 'No se pudo contactar con BoardGameGeek' }, 502, origin);
    }
  },
};
