/**
 * Lectura de la XML API2 de BoardGameGeek, sin dependencias (funciona en Node,
 * en el navegador y en Cloudflare Workers, que no tienen DOMParser).
 * La usan el servidor (BGG_API_TOKEN) y el intermediario bgg-proxy/.
 */

export const BGG_API = 'https://boardgamegeek.com/xmlapi2';

export interface BggSearchResult {
  id: number;
  name: string;
  year: number | null;
}

export interface BggThing {
  id: number;
  name: string;
  year: number | null;
  publisher: string | null;
  publishers: string[];
  minPlayers: number | null;
  maxPlayers: number | null;
  playingTime: number | null;
  categories: string[];
  image: string | null;
  thumbnail: string | null;
  description: string;
  /** Otros nombres en alfabeto latino (útiles como alias para la voz). */
  alternateNames: string[];
}

/** Decodifica entidades HTML/XML (incluidas las dobles como &amp;quot;). */
export function decodeEntities(s: string): string {
  let out = s;
  for (let i = 0; i < 2; i++) {
    out = out
      .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
      .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)))
      .replace(/&quot;/g, '"')
      .replace(/&apos;|&#039;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&ndash;/g, '–')
      .replace(/&mdash;/g, '—')
      .replace(/&hellip;/g, '…')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&');
  }
  return out;
}

const attr = (tag: string, name: string): string | null => {
  const m = tag.match(new RegExp(`\\b${name}="([^"]*)"`));
  return m ? decodeEntities(m[1]) : null;
};
const num = (v: string | null) => {
  const n = Number(v);
  return v !== null && v !== '' && Number.isFinite(n) && n > 0 ? n : null;
};
const valueOf = (xml: string, tag: string) => {
  const m = xml.match(new RegExp(`<${tag}\\b[^>]*\\bvalue="([^"]*)"`));
  return m ? decodeEntities(m[1]) : null;
};
const textOf = (xml: string, tag: string) => {
  const m = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return m ? decodeEntities(m[1]).trim() : null;
};
const isLatin = (s: string) => /^[\p{Script=Latin}\d\s:'’!¡?¿&.,()-]+$/u.test(s);

/** `<items><item type="boardgame" id="…"><name type="primary" value="…"/>…` → resultados */
export function parseSearch(xml: string, limit = 10): BggSearchResult[] {
  const out: BggSearchResult[] = [];
  const seen = new Set<number>();
  for (const m of xml.matchAll(/<item\b([^>]*)>([\s\S]*?)<\/item>/g)) {
    const id = num(attr(m[1], 'id'));
    if (!id || seen.has(id)) continue;
    const name = valueOf(m[2], 'name');
    if (!name) continue;
    seen.add(id);
    out.push({ id, name, year: num(valueOf(m[2], 'yearpublished')) });
    if (out.length >= limit) break;
  }
  return out;
}

/** Ficha de un juego (`thing?id=…`). Devuelve null si el XML no contiene el juego. */
export function parseThing(xml: string): BggThing | null {
  const item = xml.match(/<item\b([^>]*)>([\s\S]*?)<\/item>/);
  if (!item) return null;
  const id = num(attr(item[1], 'id'));
  const body = item[2];
  const primary = body.match(/<name\b[^>]*type="primary"[^>]*\/?>/);
  const name = primary ? attr(primary[0], 'value') : valueOf(body, 'name');
  if (!id || !name) return null;
  const links = (type: string) =>
    [...body.matchAll(new RegExp(`<link\\b[^>]*type="${type}"[^>]*\\/?>`, 'g'))].map((l) => attr(l[0], 'value')).filter((v): v is string => Boolean(v));
  const alternates = [...body.matchAll(/<name\b[^>]*type="alternate"[^>]*\/?>/g)]
    .map((n) => attr(n[0], 'value'))
    .filter((v): v is string => Boolean(v) && v !== name && isLatin(v!))
    .slice(0, 5);
  const description = (textOf(body, 'description') ?? '')
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const publishers = links('boardgamepublisher').filter((p) => p !== '(Uncredited)' && p !== '(Public Domain)');
  return {
    id,
    name,
    year: num(valueOf(body, 'yearpublished')),
    publisher: publishers[0] ?? null,
    publishers,
    minPlayers: num(valueOf(body, 'minplayers')),
    maxPlayers: num(valueOf(body, 'maxplayers')),
    playingTime: num(valueOf(body, 'playingtime')),
    categories: links('boardgamecategory'),
    image: textOf(body, 'image'),
    thumbnail: textOf(body, 'thumbnail'),
    description,
    alternateNames: alternates,
  };
}

/** Saca el id de un enlace de BGG (o acepta el número directamente). */
export function bggIdFromUrl(url: string): number | null {
  const m = url.match(/boardgame(?:expansion)?\/(\d+)/i) ?? url.trim().match(/^(\d+)$/);
  return m ? Number(m[1]) : null;
}
