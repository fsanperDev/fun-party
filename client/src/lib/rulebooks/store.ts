/**
 * Reglamentos oficiales de cada juego, guardados SOLO en este dispositivo (IndexedDB).
 * El texto de los reglamentos pertenece a las editoriales: nunca se sube al repositorio
 * ni al catálogo oficial. Funciona igual en la versión con servidor y en GitHub Pages.
 */

export const MAX_RULEBOOK_BYTES = 30 * 1024 * 1024;
export const MAX_RULEBOOK_IMAGES = 60;

export interface RulebookMeta {
  game_id: string;
  kind: 'pdf' | 'images';
  file_name: string;
  size: number;
  pages: number;
  source: 'upload' | 'url';
  url: string | null;
  added_at: string;
  /** Texto de cada página (solo PDF con texto seleccionable; vacío en escaneos y fotos). */
  text: string[];
}

export interface SerializedRulebook extends RulebookMeta {
  files: { mime: string; name: string; base64: string }[];
}

export class RulebookError extends Error {}

/** Valida lo que el usuario quiere guardar: un PDF, o una o varias fotos de las páginas. */
export function validateRulebookFiles(files: { name: string; type: string; size: number }[]): 'pdf' | 'images' {
  if (!files.length) throw new RulebookError('Elige un PDF o fotos de las páginas del reglamento.');
  const isPdf = (f: { name: string; type: string }) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  const isImage = (f: { name: string; type: string }) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic)$/i.test(f.name);
  const total = files.reduce((s, f) => s + f.size, 0);
  if (total > MAX_RULEBOOK_BYTES)
    throw new RulebookError(`El reglamento ocupa ${(total / 1048576).toFixed(1)} MB; el máximo es ${MAX_RULEBOOK_BYTES / 1048576} MB.`);
  if (files.some(isPdf)) {
    if (files.length > 1) throw new RulebookError('Sube un solo PDF (o solo fotos de las páginas, no ambos).');
    return 'pdf';
  }
  if (files.every(isImage)) {
    if (files.length > MAX_RULEBOOK_IMAGES) throw new RulebookError(`Como máximo ${MAX_RULEBOOK_IMAGES} fotos.`);
    return 'images';
  }
  throw new RulebookError('Formato no admitido: sube un PDF o fotos (JPG, PNG o WebP).');
}

/** ¿Parece un PDF? (cabecera %PDF-) */
export async function looksLikePdf(blob: Blob) {
  const head = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
  return String.fromCharCode(...head) === '%PDF-';
}

// --- IndexedDB -----------------------------------------------------------------

const DB_NAME = 'fun-party-rulebooks';
let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('meta');
      req.result.createObjectStore('files');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(new RulebookError('Este navegador no permite guardar reglamentos (almacenamiento desactivado).'));
    };
  });
  return dbPromise;
}

function tx<T>(stores: ('meta' | 'files')[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest | void) {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(stores, mode);
        const r = fn(t);
        t.oncomplete = () => resolve((r ? r.result : undefined) as T);
        t.onerror = () => reject(new RulebookError(t.error?.name === 'QuotaExceededError' ? 'No queda espacio en el dispositivo para guardar el reglamento.' : 'No se pudo guardar el reglamento.'));
        t.onabort = t.onerror;
      }),
  );
}

export const getRulebook = (gameId: string) =>
  tx<RulebookMeta | undefined>(['meta'], 'readonly', (t) => t.objectStore('meta').get(gameId)).then((m) => m ?? null);

export const getRulebookFiles = (gameId: string) =>
  tx<Blob[] | undefined>(['files'], 'readonly', (t) => t.objectStore('files').get(gameId)).then((f) => f ?? []);

export const listRulebooks = () => tx<RulebookMeta[]>(['meta'], 'readonly', (t) => t.objectStore('meta').getAll());

export const deleteRulebook = (gameId: string) =>
  tx<void>(['meta', 'files'], 'readwrite', (t) => {
    t.objectStore('meta').delete(gameId);
    t.objectStore('files').delete(gameId);
  });

async function put(meta: RulebookMeta, files: Blob[]) {
  await tx<void>(['meta', 'files'], 'readwrite', (t) => {
    t.objectStore('meta').put(meta, meta.game_id);
    t.objectStore('files').put(files, meta.game_id);
  });
  return meta;
}

/** Extrae el texto de un PDF (se puede sustituir en los tests). */
export type PdfExtractor = (data: ArrayBuffer) => Promise<{ pages: number; text: string[] }>;
const defaultExtractor: PdfExtractor = async (data) => (await import('./pdf')).extractPdfText(data);

/** Guarda (o sustituye) el reglamento de un juego. */
export async function saveRulebook(
  gameId: string,
  files: File[] | Blob[],
  opts: { source: 'upload' | 'url'; url?: string | null; fileName?: string; extract?: PdfExtractor } = { source: 'upload' },
): Promise<RulebookMeta> {
  const described = files.map((f, i) => ({
    name: (f as File).name ?? opts.fileName ?? `pagina-${i + 1}`,
    type: f.type,
    size: f.size,
  }));
  const kind = validateRulebookFiles(described);
  let pages = files.length;
  let text: string[] = files.map(() => '');
  if (kind === 'pdf') {
    if (!(await looksLikePdf(files[0]))) throw new RulebookError('El archivo no es un PDF válido.');
    try {
      ({ pages, text } = await (opts.extract ?? defaultExtractor)(await files[0].arrayBuffer()));
    } catch (e) {
      if ((e as Error).name === 'PasswordException') throw new RulebookError('El PDF está protegido con contraseña.');
      throw new RulebookError('No se pudo leer el PDF. Puede estar dañado.');
    }
  }
  const meta: RulebookMeta = {
    game_id: gameId,
    kind,
    file_name: opts.fileName ?? (kind === 'pdf' ? described[0].name : `${files.length} foto${files.length > 1 ? 's' : ''}`),
    size: described.reduce((s, f) => s + f.size, 0),
    pages,
    source: opts.source,
    url: opts.url ?? null,
    added_at: new Date().toISOString(),
    text,
  };
  return put(meta, files.map((f) => (f instanceof Blob ? f : new Blob([f]))));
}

// --- Descarga desde el enlace oficial ---------------------------------------------

/** Error especial: la web de la editorial no deja descargar el PDF desde otra web (CORS). */
export class RulebookBlockedError extends RulebookError {}

/**
 * Descarga el PDF del enlace oficial. Si existe un intermediario (VITE_BGG_PROXY_URL, Parte 2)
 * se usa; si no, se intenta directamente y, si la web lo impide, se lanza RulebookBlockedError
 * para que la interfaz ofrezca abrir el enlace y subir el archivo a mano.
 */
export async function fetchRulebookPdf(url: string, fetchImpl: typeof fetch = fetch): Promise<Blob> {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    throw new RulebookError('El enlace no es válido.');
  }
  if (parsed.protocol !== 'https:') throw new RulebookError('El enlace debe empezar por https://');
  const proxy = (import.meta.env?.VITE_BGG_PROXY_URL as string | undefined)?.replace(/\/$/, '');
  const target = proxy ? `${proxy}/fetch-pdf?url=${encodeURIComponent(parsed.href)}` : parsed.href;
  let res: Response;
  try {
    res = await fetchImpl(target, { mode: 'cors', credentials: 'omit' });
  } catch {
    throw new RulebookBlockedError('La web de la editorial no permite descargar el PDF desde la app.');
  }
  if (!res.ok) throw new RulebookError(`No se pudo descargar el reglamento (error ${res.status}).`);
  const blob = await res.blob();
  if (blob.size > MAX_RULEBOOK_BYTES) throw new RulebookError(`El PDF supera los ${MAX_RULEBOOK_BYTES / 1048576} MB.`);
  if (!(await looksLikePdf(blob))) throw new RulebookError('El enlace no lleva a un PDF. Abre la web y busca el archivo del reglamento.');
  return blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
}

// --- Copia de seguridad ------------------------------------------------------------

const toBase64 = async (b: Blob) => {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromBase64 = (b64: string, mime: string) => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
};

export async function exportRulebooks(): Promise<SerializedRulebook[]> {
  const out: SerializedRulebook[] = [];
  for (const meta of await listRulebooks()) {
    const files = await getRulebookFiles(meta.game_id);
    out.push({
      ...meta,
      files: await Promise.all(files.map(async (f, i) => ({ mime: f.type || 'application/octet-stream', name: `${i + 1}`, base64: await toBase64(f) }))),
    });
  }
  return out;
}

export async function importRulebooks(list: unknown): Promise<number> {
  if (!Array.isArray(list)) return 0;
  let n = 0;
  for (const r of list as SerializedRulebook[]) {
    if (!r?.game_id || !Array.isArray(r.files) || !r.files.length) continue;
    const { files, ...meta } = r;
    await put(
      { ...meta, text: Array.isArray(meta.text) ? meta.text : [] },
      files.map((f) => fromBase64(f.base64, f.mime)),
    );
    n++;
  }
  return n;
}
