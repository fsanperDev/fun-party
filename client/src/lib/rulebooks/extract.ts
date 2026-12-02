/**
 * Parte 4: «Cómo se juega» extraído del reglamento oficial, sin interpretar.
 *
 * 1. Se envía el reglamento (PDF, fotos o, si no se puede, su texto) al proveedor de IA del usuario
 *    con instrucciones estrictas: solo lo que dice el reglamento, con página y cita literal.
 * 2. La respuesta se valida en el navegador: se descartan los elementos sin página o sin cita
 *    y se comprueba que cada cita aparece en el texto del PDF (si no, queda «sin verificar»).
 */
import { parseJsonObject } from '../../../../server/src/core/ai-prompt';
import type { AiConfig } from '../ai/config';
import { AiError, callAi, type AiAttachment } from '../ai/providers';
import type { RuleRef } from '../types';
import type { RulebookMeta } from './store';

export type SectionKey = RuleRef['section'];
export const SECTIONS: { key: SectionKey; title: string }[] = [
  { key: 'objective', title: 'Objetivo' },
  { key: 'setup', title: 'Preparación' },
  { key: 'rules', title: 'Cómo se juega' },
  { key: 'scoring_notes', title: 'Puntuación' },
];

export interface ExtractedItem {
  text: string;
  page: number;
  quote: string;
  verified: boolean;
  /** La IA citó otra página; se ha corregido a la página donde aparece la cita. */
  pageCorrected?: boolean;
}

export interface Extraction {
  sections: Record<SectionKey, ExtractedItem[]>;
  /** Elementos que se han descartado por no tener página o cita válidas. */
  discarded: number;
  /** El reglamento tiene texto con el que comprobar las citas (no es un escaneo ni fotos). */
  verifiable: boolean;
  /** Cómo se envió el reglamento a la IA. */
  sentAs: 'pdf' | 'images' | 'text';
  /** Motivo por el que se envió como texto en lugar de PDF. */
  fallbackReason?: string;
  language?: string;
}

export const NOT_IN_RULEBOOK = 'No aparece en el reglamento';

// ---------------------------------------------------------------------------
// Instrucciones para la IA
// ---------------------------------------------------------------------------

export const EXTRACTION_SYSTEM = `Eres un extractor literal de reglamentos de juegos de mesa. NO eres un experto en el juego: solo copias lo que dice el reglamento adjunto.

Reglas obligatorias:
1. Usa ÚNICAMENTE información que aparezca en el reglamento adjunto. Está prohibido completar, deducir, resumir con conocimiento propio, añadir variantes o reglas de otras ediciones.
2. Cada elemento lleva:
   - "text": el contenido en español de España. Si el reglamento está en otro idioma, haz una traducción fiel, sin añadir ni quitar nada.
   - "page": número de página del ARCHIVO, empezando en 1 (no el número impreso en la página). Con fotos, la página es el número de foto en el orden recibido. Con texto, usa el número de los marcadores «=== Página N ===».
   - "quote": fragmento copiado LITERALMENTE del reglamento, en su idioma original, de 5 a 40 palabras, sin cambiar ni una letra ni la puntuación. Un único fragmento continuo: no uses «...» ni unas frases distintas.
3. Si una sección no aparece en el reglamento, devuélvela vacía ([] o null). No inventes nada para rellenarla.
4. Sigue el orden del reglamento. Un paso por regla; máximo 25 elementos por sección.

Responde SOLO con un objeto JSON válido (sin markdown) con esta forma:
{"language": "código ISO del idioma del reglamento",
 "objective": {"text": "...", "page": 1, "quote": "..."} o null,
 "setup": [{"text": "...", "page": 2, "quote": "..."}],
 "rules": [{"text": "...", "page": 3, "quote": "..."}],
 "scoring_notes": [{"text": "...", "page": 4, "quote": "..."}]}

Secciones: objective = objetivo o cómo se gana; setup = preparación de la partida; rules = cómo se juega, paso a paso (turnos, acciones, fin de la partida); scoring_notes = cómo se puntúa y se cuentan los puntos.`;

export const extractionPrompt = (gameName: string) =>
  `Extrae del reglamento adjunto del juego «${gameName}» el objetivo, la preparación, cómo se juega y la puntuación, siguiendo estrictamente las reglas indicadas.`;

// ---------------------------------------------------------------------------
// Validación de citas
// ---------------------------------------------------------------------------

/** Normaliza para comparar citas con el texto del PDF: sin acentos, mayúsculas, signos ni guiones de corte. */
export function normalizeForQuote(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[­]/g, '') // guion blando
    .replace(/(\p{L})-\s*\n\s*(\p{L})/gu, '$1$2') // palabra cortada al final de línea
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const compact = (s: string) => s.replace(/ /g, '');

/** ¿Aparece la cita (normalizada) en el texto? Tolera espacios que pdf.js añade o quita. */
export function quoteInText(quote: string, text: string): boolean {
  const q = normalizeForQuote(quote);
  if (q.length < 4) return false;
  const t = normalizeForQuote(text);
  if (t.includes(q)) return true;
  // Si la IA ha puesto «...» a pesar de las instrucciones, cada trozo debe aparecer en orden.
  const parts = quote
    .split(/\.{3}|…/)
    .map((p) => compact(normalizeForQuote(p)))
    .filter((p) => p.length >= 4);
  const tc = compact(t);
  if (parts.length > 1) {
    let from = 0;
    for (const p of parts) {
      const at = tc.indexOf(p, from);
      if (at < 0) return false;
      from = at + p.length;
    }
    return true;
  }
  return tc.includes(compact(q));
}

/** Busca la cita en la página indicada y, si no está, en el resto. Devuelve la página donde aparece. */
export function locateQuote(quote: string, pages: string[], cited: number): number | null {
  if (pages[cited - 1] && quoteInText(quote, pages[cited - 1])) return cited;
  // Citas que cruzan el salto de página.
  if (pages[cited] !== undefined && quoteInText(quote, `${pages[cited - 1] ?? ''}\n${pages[cited]}`)) return cited;
  for (let i = 0; i < pages.length; i++) if (i !== cited - 1 && quoteInText(quote, pages[i])) return i + 1;
  return null;
}

const isNotInRulebook = (t: string) => normalizeForQuote(t).startsWith(normalizeForQuote(NOT_IN_RULEBOOK));

function cleanItem(raw: unknown, totalPages: number): Omit<ExtractedItem, 'verified'> | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const text = typeof o.text === 'string' ? o.text.trim().slice(0, 1000) : '';
  const quote = typeof o.quote === 'string' ? o.quote.trim().replace(/^["«“']+|["»”']+$/g, '').slice(0, 1000) : '';
  const page = typeof o.page === 'number' ? o.page : typeof o.page === 'string' ? Number(o.page) : NaN;
  if (!text || isNotInRulebook(text) || !quote || !Number.isInteger(page) || page < 1 || page > totalPages) return null;
  return { text, page, quote };
}

/** Valida la respuesta de la IA contra el reglamento guardado. */
export function validateExtraction(raw: Record<string, unknown>, meta: Pick<RulebookMeta, 'pages' | 'text'>): Omit<Extraction, 'sentAs'> {
  const verifiable = meta.text.some((t) => t.trim().length > 0);
  let discarded = 0;
  const sections = { objective: [], setup: [], rules: [], scoring_notes: [] } as Record<SectionKey, ExtractedItem[]>;
  for (const { key } of SECTIONS) {
    const value = raw[key];
    const list = key === 'objective' ? (value ? (Array.isArray(value) ? value : [value]) : []) : Array.isArray(value) ? value : [];
    for (const r of list.slice(0, key === 'objective' ? 1 : 25)) {
      const item = cleanItem(r, meta.pages);
      if (!item) {
        // Un «No aparece en el reglamento» no es un error de la IA: no cuenta como descartado.
        const t = (r as { text?: unknown })?.text;
        if (!(typeof t === 'string' && isNotInRulebook(t))) discarded++;
        continue;
      }
      if (!verifiable) {
        sections[key].push({ ...item, verified: false });
        continue;
      }
      const found = locateQuote(item.quote, meta.text, item.page);
      sections[key].push(
        found === null ? { ...item, verified: false } : { ...item, page: found, verified: true, ...(found !== item.page ? { pageCorrected: true } : {}) },
      );
    }
  }
  const language = typeof raw.language === 'string' ? raw.language.slice(0, 12) : undefined;
  return { sections, discarded, verifiable, language };
}

// ---------------------------------------------------------------------------
// Envío del reglamento a la IA
// ---------------------------------------------------------------------------

/** Tamaño máximo del PDF que se envía tal cual (en base64 ocupa un 33 % más; Gemini admite ~20 MB por petición). */
export const MAX_PDF_SEND_BYTES = 12 * 1024 * 1024;
/** Claude admite PDFs de hasta 100 páginas. */
export const MAX_PDF_SEND_PAGES = 100;

export async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Reduce una foto a 1600 px como máximo (las fotos del móvil pesan demasiado para enviarlas tal cual). */
async function shrinkImage(file: Blob): Promise<{ mime: string; data: string }> {
  if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      if (scale < 1 || file.size > 1_500_000) {
        const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
        c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
        const out = await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
        return { mime: 'image/jpeg', data: await toBase64(out) };
      }
    } catch {
      /* se envía la original */
    }
  }
  return { mime: file.type || 'image/jpeg', data: await toBase64(file) };
}

/** Texto del PDF con marcadores de página, para enviarlo como texto. */
export const textWithPages = (pages: string[]) => pages.map((t, i) => `=== Página ${i + 1} ===\n${t.trim()}`).join('\n\n');

export interface RulebookPayload {
  sentAs: Extraction['sentAs'];
  attachments: AiAttachment[];
  /** Texto añadido al prompt (solo cuando se envía como texto). */
  text?: string;
  fallbackReason?: string;
}

/** Decide cómo enviar el reglamento: PDF (lo normal), fotos, o texto si el PDF es demasiado grande. */
export async function rulebookPayload(meta: RulebookMeta, files: Blob[], forceText?: string): Promise<RulebookPayload> {
  const hasText = meta.text.some((t) => t.trim());
  if (meta.kind === 'images') {
    const attachments: AiAttachment[] = [];
    for (const f of files) attachments.push({ type: 'image', ...(await shrinkImage(f)) });
    return { sentAs: 'images', attachments };
  }
  const tooBig =
    meta.size > MAX_PDF_SEND_BYTES
      ? 'el PDF es demasiado grande para enviarlo entero'
      : meta.pages > MAX_PDF_SEND_PAGES
        ? `el PDF tiene más de ${MAX_PDF_SEND_PAGES} páginas`
        : undefined;
  const reason = forceText ?? tooBig;
  if (reason) {
    if (!hasText)
      throw new AiError('other', `No se puede enviar este reglamento a la IA: ${reason} y no tiene texto seleccionable (es un escaneo).`);
    return { sentAs: 'text', attachments: [], text: textWithPages(meta.text), fallbackReason: reason };
  }
  return { sentAs: 'pdf', attachments: [{ type: 'pdf', name: meta.file_name, data: await toBase64(files[0]) }] };
}

/** ¿El error indica que el proveedor no acepta el PDF (y conviene reintentar con el texto)? */
const pdfRejected = (e: unknown) =>
  e instanceof AiError && e.kind === 'other' && /\(4(00|13|15|22)\)|pdf|document|file|mime|too large|payload/i.test(e.message);

/** Envía el reglamento a la IA y devuelve la extracción validada. */
export async function extractRulesFromRulebook(
  cfg: AiConfig,
  gameName: string,
  meta: RulebookMeta,
  files: Blob[],
  fetchImpl?: typeof fetch,
): Promise<Extraction> {
  const run = async (payload: RulebookPayload) => {
    const prompt = payload.text
      ? `${extractionPrompt(gameName)}\n\nTexto del reglamento, página a página:\n\n${payload.text}`
      : extractionPrompt(gameName);
    const text = await callAi(
      cfg,
      { system: EXTRACTION_SYSTEM, prompt, attachments: payload.attachments, json: true, maxTokens: 8000, timeoutMs: 150_000 },
      fetchImpl,
    );
    let raw: Record<string, unknown>;
    try {
      raw = parseJsonObject(text);
    } catch {
      throw new AiError('other', 'La IA no devolvió el resultado en el formato esperado. Inténtalo de nuevo.');
    }
    return { ...validateExtraction(raw, meta), sentAs: payload.sentAs, fallbackReason: payload.fallbackReason };
  };

  const first = await rulebookPayload(meta, files);
  try {
    return await run(first);
  } catch (e) {
    if (first.sentAs !== 'pdf' || !pdfRejected(e) || !meta.text.some((t) => t.trim())) throw e;
    return run(await rulebookPayload(meta, files, 'el proveedor no aceptó el PDF'));
  }
}

/** Cuántos elementos hay en total y cuántos sin verificar. */
export function extractionCounts(x: Pick<Extraction, 'sections'>) {
  const all = Object.values(x.sections).flat();
  return { total: all.length, unverified: all.filter((i) => !i.verified).length };
}

/** Referencias a guardar en la ficha para las secciones aceptadas (se conservan las del resto). */
export function mergeRefs(previous: RuleRef[] | undefined, accepted: Partial<Record<SectionKey, ExtractedItem[]>>): RuleRef[] {
  const replaced = new Set(Object.keys(accepted));
  const kept = (previous ?? []).filter((r) => !replaced.has(r.section));
  const added = Object.entries(accepted).flatMap(([section, items]) =>
    (items ?? []).map((i) => ({ section: section as SectionKey, text: i.text, page: i.page, quote: i.quote, verified: i.verified })),
  );
  return [...kept, ...added];
}

/** Referencia de un paso concreto de la ficha (por sección y texto). */
export const findRef = (refs: RuleRef[] | undefined, section: SectionKey, text: string) =>
  refs?.find((r) => r.section === section && r.text === text);
