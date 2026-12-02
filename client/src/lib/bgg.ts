/**
 * BoardGameGeek desde la app.
 *
 * Dos caminos, por orden de preferencia:
 *   1. El servidor propio de Fun Party (si tiene BGG_API_TOKEN): /api/bgg/…
 *   2. El intermediario bgg-proxy (Cloudflare Worker) configurado en Ajustes.
 *      El token, si se pone en Ajustes, viaja SOLO a ese intermediario
 *      (cabecera X-BGG-Token) y se guarda solo en este dispositivo.
 */
import type { BggSearchResult, BggThing } from '../../../server/src/core/bgg';
import { bggIdFromUrl } from '../../../server/src/core/bgg';

export type { BggSearchResult, BggThing };
export { bggIdFromUrl };

export interface BggConfig {
  /** URL del intermediario, p. ej. https://fun-party-bgg.usuario.workers.dev */
  proxyUrl: string;
  /** Token de BGG (opcional si el intermediario ya tiene el suyo). */
  token: string;
}

const STORAGE_KEY = 'funparty.bgg.v1';
export const BGG_CONFIG_EVENT = 'funparty:bgg-config';

/** URL del intermediario incluida al compilar la web (variable BGG_PROXY_URL del repositorio). */
export const DEFAULT_PROXY_URL = ((import.meta.env.VITE_BGG_PROXY_URL as string | undefined) ?? '').trim().replace(/\/$/, '');

const cleanUrl = (u: string) => u.trim().replace(/\/+$/, '');

export function loadBggConfig(): BggConfig {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<BggConfig> | null;
    return { proxyUrl: cleanUrl(raw?.proxyUrl || DEFAULT_PROXY_URL), token: (raw?.token ?? '').trim() };
  } catch {
    return { proxyUrl: DEFAULT_PROXY_URL, token: '' };
  }
}

export function saveBggConfig(cfg: BggConfig) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ proxyUrl: cleanUrl(cfg.proxyUrl), token: cfg.token.trim() }));
  window.dispatchEvent(new Event(BGG_CONFIG_EVENT));
}

export function clearBggConfig() {
  localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new Event(BGG_CONFIG_EVENT));
}

export function validProxyUrl(u: string): boolean {
  try {
    const url = new URL(cleanUrl(u));
    return url.protocol === 'https:' || url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

/** Origen de las consultas: servidor propio o intermediario. */
export type BggSource = { kind: 'server'; apiBase: string } | { kind: 'proxy'; cfg: BggConfig };

export class BggError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message);
  }
}

async function getJson<T>(source: BggSource, path: string, fetchImpl: typeof fetch): Promise<T> {
  let res: Response;
  try {
    if (source.kind === 'server') {
      res = await fetchImpl(`${source.apiBase}/api/bgg${path}`);
    } else {
      const headers: Record<string, string> = {};
      if (source.cfg.token) headers['X-BGG-Token'] = source.cfg.token;
      res = await fetchImpl(`${source.cfg.proxyUrl}${path}`, { headers });
    }
  } catch {
    throw new BggError(
      source.kind === 'proxy'
        ? 'No se pudo conectar con el intermediario de BoardGameGeek. Revisa la dirección en Ajustes › IA y BGG.'
        : 'No se pudo conectar con el servidor.',
    );
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
  if (!res.ok) throw new BggError(data.error ?? data.detail ?? `BoardGameGeek: error ${res.status}`, res.status);
  return data as T;
}

export const bggSearch = (source: BggSource, q: string, fetchImpl: typeof fetch = fetch) =>
  getJson<BggSearchResult[]>(source, `/search?q=${encodeURIComponent(q.trim())}`, fetchImpl);

export const bggThing = (source: BggSource, id: number, fetchImpl: typeof fetch = fetch) =>
  getJson<BggThing>(source, `/thing?id=${id}`, fetchImpl);

/** «Probar conexión»: comprueba el intermediario y que el token funciona con una búsqueda real. */
export async function testBggConnection(cfg: BggConfig, fetchImpl: typeof fetch = fetch): Promise<string> {
  if (!validProxyUrl(cfg.proxyUrl)) throw new BggError('La dirección del intermediario debe empezar por https://');
  let health: { ok?: boolean; serverToken?: boolean };
  try {
    health = await (await fetchImpl(`${cleanUrl(cfg.proxyUrl)}/health`)).json();
  } catch {
    throw new BggError('No se pudo conectar con el intermediario. Revisa la dirección.');
  }
  if (!health?.ok) throw new BggError('Esa dirección no parece un intermediario de Fun Party.');
  if (!health.serverToken && !cfg.token.trim()) throw new BggError('El intermediario no tiene token propio: pega tu token de BGG.');
  await bggSearch({ kind: 'proxy', cfg: { ...cfg, proxyUrl: cleanUrl(cfg.proxyUrl) } }, 'Catan', fetchImpl);
  return health.serverToken ? 'Conectado (el intermediario usa su propio token)' : 'Conectado con tu token';
}

/** Datos de BGG convertidos a campos de la ficha de Fun Party (sin descripción: viene en inglés). */
export function thingToGameFields(t: BggThing) {
  return {
    name: t.name,
    manufacturer: t.publisher ?? '',
    min_players: t.minPlayers ?? undefined,
    max_players: t.maxPlayers ?? undefined,
    category: t.categories[0] ?? '',
    bgg_id: t.id,
    image: t.image ?? t.thumbnail ?? null,
    aliases: t.alternateNames.filter((n) => n.toLowerCase() !== t.name.toLowerCase()),
  };
}
