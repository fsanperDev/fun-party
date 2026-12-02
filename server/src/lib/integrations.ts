/**
 * Integraciones externas opcionales.
 *
 * La app original permite (1) crear la ficha de un juego con IA y (2) importar
 * imágenes desde BoardGameGeek. Su implementación interna no es observable desde
 * el navegador, así que aquí se reconstruyen de forma explícita y OPCIONAL:
 *  - IA: API de Anthropic, solo si existe ANTHROPIC_API_KEY.
 *  - BGG: XML API2, que exige un token de aplicación (BGG_API_TOKEN).
 * Sin las variables de entorno, los endpoints responden con un mensaje claro.
 */
import { AI_PROMPT, parseJsonObject, type AiGameSheet } from '../core/ai-prompt.js';
import { BGG_API, bggIdFromUrl, parseSearch, parseThing, type BggSearchResult, type BggThing } from '../core/bgg.js';
import { HttpError } from './http.js';

export const integrations = {
  aiEnabled: () => Boolean(process.env.ANTHROPIC_API_KEY),
  bggEnabled: () => Boolean(process.env.BGG_API_TOKEN),
};

export { bggIdFromUrl };

async function bggGet(path: string): Promise<string> {
  if (!integrations.bggEnabled())
    throw new HttpError(503, 'BoardGameGeek requiere configurar BGG_API_TOKEN en el servidor.');
  const res = await fetch(`${BGG_API}/${path}`, { headers: { Authorization: `Bearer ${process.env.BGG_API_TOKEN}` } });
  if (res.status === 401 || res.status === 403) throw new HttpError(502, 'BoardGameGeek rechazó el token (BGG_API_TOKEN).');
  if (!res.ok) throw new HttpError(502, `BoardGameGeek respondió ${res.status}`);
  return res.text();
}

export async function bggThing(id: number): Promise<BggThing> {
  const thing = parseThing(await bggGet(`thing?id=${id}`));
  if (!thing) throw new HttpError(404, 'Ese juego no existe en BoardGameGeek');
  return thing;
}

export async function bggSearch(query: string, exact = false): Promise<BggSearchResult[]> {
  const q = encodeURIComponent(query);
  return parseSearch(await bggGet(`search?query=${q}&type=boardgame${exact ? '&exact=1' : ''}`));
}

/** Id del juego con ese nombre exacto (para completar fichas creadas con IA). */
export async function bggSearchFirstId(name: string): Promise<number | null> {
  if (!integrations.bggEnabled()) return null;
  return (await bggSearch(name, true))[0]?.id ?? null;
}

export async function generateGameSheet(name: string, context?: string): Promise<AiGameSheet> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new HttpError(503, 'La creación con IA requiere configurar ANTHROPIC_API_KEY en el servidor.');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: process.env.AI_MODEL || 'claude-sonnet-5-5',
      max_tokens: 4000,
      messages: [{ role: 'user', content: AI_PROMPT(name, context) }],
    }),
  });
  if (!res.ok) throw new Error(`La IA respondió ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { content?: { type: string; text?: string }[] };
  const text = data.content?.find((c) => c.type === 'text')?.text ?? '';
  return parseJsonObject(text) as unknown as AiGameSheet;
}
