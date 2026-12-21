/**
 * Adaptadores de IA que se llaman directamente desde el navegador con la clave del usuario.
 * Cada uno devuelve el texto de la respuesta; los errores se traducen a mensajes claros.
 */
import { AI_PROVIDERS, type AiConfig } from './config';

export class AiError extends Error {
  kind: 'auth' | 'quota' | 'model' | 'busy' | 'network' | 'timeout' | 'other';
  constructor(kind: AiError['kind'], message: string) {
    super(message);
    this.kind = kind;
  }
}

/** Archivo adjunto en base64 (sin el prefijo data:). */
export type AiAttachment = { type: 'pdf'; name: string; data: string } | { type: 'image'; mime: string; data: string };

export interface AiRequest {
  system?: string;
  prompt: string;
  /** PDF o imágenes que acompañan al texto (se envían antes del texto). */
  attachments?: AiAttachment[];
  /**
   * Marcar los adjuntos para la caché de prompt del proveedor (Anthropic), de modo que
   * las preguntas siguientes sobre el mismo reglamento no lo vuelvan a procesar entero.
   */
  cacheAttachments?: boolean;
  /** Pedir al proveedor que devuelva JSON (cuando lo admite). */
  json?: boolean;
  maxTokens?: number;
  timeoutMs?: number;
}

type Fetch = typeof fetch;

interface Prepared {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  read: (data: unknown) => string;
}

function prepare(cfg: AiConfig, req: AiRequest): Prepared {
  const maxTokens = req.maxTokens ?? 4000;
  const files = req.attachments ?? [];
  switch (cfg.provider) {
    case 'anthropic':
      return {
        url: 'https://api.anthropic.com/v1/messages',
        headers: {
          'content-type': 'application/json',
          'x-api-key': cfg.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: {
          model: cfg.model,
          max_tokens: maxTokens,
          ...(req.system ? { system: req.system } : {}),
          messages: [
            {
              role: 'user',
              content: files.length
                ? [
                    ...files.map((f, i) => ({
                      ...(f.type === 'pdf'
                        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.data } }
                        : { type: 'image', source: { type: 'base64', media_type: f.mime, data: f.data } }),
                      // La caché se marca en el último adjunto: cubre todos los anteriores.
                      ...(req.cacheAttachments && i === files.length - 1 ? { cache_control: { type: 'ephemeral' } } : {}),
                    })),
                    { type: 'text', text: req.prompt },
                  ]
                : req.prompt,
            },
          ],
        },
        read: (d) =>
          ((d as { content?: { type: string; text?: string }[] }).content ?? [])
            .filter((c) => c.type === 'text')
            .map((c) => c.text ?? '')
            .join(''),
      };
    case 'openai':
      return {
        url: 'https://api.openai.com/v1/chat/completions',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
        body: {
          model: cfg.model,
          max_completion_tokens: maxTokens,
          messages: [
            ...(req.system ? [{ role: 'system', content: req.system }] : []),
            {
              role: 'user',
              content: files.length
                ? [
                    ...files.map((f) =>
                      f.type === 'pdf'
                        ? { type: 'file', file: { filename: f.name, file_data: `data:application/pdf;base64,${f.data}` } }
                        : { type: 'image_url', image_url: { url: `data:${f.mime};base64,${f.data}` } },
                    ),
                    { type: 'text', text: req.prompt },
                  ]
                : req.prompt,
            },
          ],
          ...(req.json ? { response_format: { type: 'json_object' } } : {}),
        },
        read: (d) => (d as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? '',
      };
    case 'gemini':
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.apiKey },
        body: {
          ...(req.system ? { systemInstruction: { parts: [{ text: req.system }] } } : {}),
          contents: [
            {
              role: 'user',
              parts: [
                ...files.map((f) => ({ inline_data: { mime_type: f.type === 'pdf' ? 'application/pdf' : f.mime, data: f.data } })),
                { text: req.prompt },
              ],
            },
          ],
          generationConfig: { maxOutputTokens: maxTokens, ...(req.json ? { responseMimeType: 'application/json' } : {}) },
        },
        read: (d) =>
          ((d as { candidates?: { content?: { parts?: { text?: string }[] } }[] }).candidates?.[0]?.content?.parts ?? [])
            .map((p) => p.text ?? '')
            .join(''),
      };
  }
}

/** Mensaje de error del proveedor, venga en el formato que venga. */
function providerMessage(data: unknown): string {
  const d = data as { error?: { message?: string } | string; message?: string };
  if (typeof d?.error === 'string') return d.error;
  return d?.error?.message ?? d?.message ?? '';
}

export function translateError(status: number, data: unknown, cfg: AiConfig): AiError {
  const name = AI_PROVIDERS[cfg.provider].label;
  const msg = providerMessage(data);
  const low = msg.toLowerCase();
  if (status === 401 || status === 403 || /api key not valid|invalid.*(api|x-api)[- ]?key|incorrect api key|authentication/.test(low))
    return new AiError('auth', `La clave de ${name} no es válida o no tiene permisos.`);
  if (status === 402 || /credit|billing|insufficient|quota/.test(low))
    return new AiError('quota', `Tu cuenta de ${name} no tiene saldo o ha superado su cuota.`);
  // Servidor del proveedor saturado (503 / 529 «overloaded»): no es culpa de la clave.
  if (status === 503 || status === 529 || /overloaded|high demand|unavailable/.test(low))
    return new AiError(
      'busy',
      `Los servidores de ${name} están saturados ahora mismo con el modelo «${cfg.model}». Prueba en unos minutos o cambia a otro modelo en Ajustes › IA.`,
    );
  if (status === 429) return new AiError('quota', `${name} ha limitado las peticiones (demasiadas o sin saldo). Prueba en un momento.`);
  if (status === 404 || /model.*(not found|does not exist|not supported|invalid)|unknown model/.test(low))
    return new AiError('model', `El modelo «${cfg.model}» no existe o tu cuenta no tiene acceso. Revisa el nombre del modelo.`);
  return new AiError('other', `${name} respondió con un error (${status})${msg ? `: ${msg}` : ''}.`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Envía una petición al proveedor configurado y devuelve el texto de la respuesta.
 * Si el proveedor está saturado (503/529) se reintenta automáticamente (2 veces, con espera creciente).
 */
export async function callAi(cfg: AiConfig, req: AiRequest, fetchImpl: Fetch = fetch, retryDelaysMs = [2000, 5000]): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await callOnce(cfg, req, fetchImpl);
    } catch (e) {
      if (!(e instanceof AiError) || e.kind !== 'busy' || attempt >= retryDelaysMs.length) throw e;
      await sleep(retryDelaysMs[attempt]);
    }
  }
}

async function callOnce(cfg: AiConfig, req: AiRequest, fetchImpl: Fetch): Promise<string> {
  const p = prepare(cfg, req);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), req.timeoutMs ?? 60_000);
  let res: Response;
  try {
    res = await fetchImpl(p.url, { method: 'POST', headers: p.headers, body: JSON.stringify(p.body), signal: ctrl.signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new AiError('timeout', 'La IA ha tardado demasiado en responder. Inténtalo de nuevo.');
    throw new AiError('network', 'No se pudo conectar con la IA. Comprueba tu conexión a internet.');
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw translateError(res.status, data, cfg);
  const text = p.read(data);
  if (!text.trim()) throw new AiError('other', 'La IA devolvió una respuesta vacía.');
  return text;
}
