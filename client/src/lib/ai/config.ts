/**
 * Configuración de IA del usuario (proveedor, modelo y clave).
 * Se guarda SOLO en este navegador (localStorage): nunca en el repositorio, en la web
 * compilada ni en la copia de seguridad que se exporta.
 */

export type AiProvider = 'anthropic' | 'gemini' | 'openai';

export interface AiConfig {
  provider: AiProvider;
  model: string;
  apiKey: string;
}

export const AI_PROVIDERS: Record<
  AiProvider,
  { label: string; company: string; defaultModel: string; keyUrl: string; modelsUrl: string; keyPlaceholder: string }
> = {
  anthropic: {
    label: 'Claude',
    company: 'Anthropic',
    defaultModel: 'claude-sonnet-5-5',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    modelsUrl: 'https://docs.claude.com/en/docs/about-claude/models/overview',
    keyPlaceholder: 'sk-ant-…',
  },
  gemini: {
    label: 'Gemini',
    company: 'Google',
    defaultModel: 'gemini-3.8-flash',
    keyUrl: 'https://aistudio.google.com/apikey',
    modelsUrl: 'https://ai.google.dev/gemini-api/docs/models',
    keyPlaceholder: 'AIza…',
  },
  openai: {
    label: 'ChatGPT',
    company: 'OpenAI',
    defaultModel: 'gpt-6.1-terra',
    keyUrl: 'https://platform.openai.com/api-keys',
    modelsUrl: 'https://developers.openai.com/api/docs/models',
    keyPlaceholder: 'sk-…',
  },
};

const STORAGE_KEY = 'funparty.ai.v1';
export const AI_CONFIG_EVENT = 'funparty:ai-config';

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const store = (): KV | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

const isProvider = (p: unknown): p is AiProvider => p === 'anthropic' || p === 'gemini' || p === 'openai';

export function loadAiConfig(storage: KV | null = store()): AiConfig | null {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Partial<AiConfig>;
    if (!isProvider(c.provider) || typeof c.apiKey !== 'string' || !c.apiKey.trim()) return null;
    return { provider: c.provider, apiKey: c.apiKey.trim(), model: c.model?.trim() || AI_PROVIDERS[c.provider].defaultModel };
  } catch {
    return null;
  }
}

export function saveAiConfig(config: AiConfig, storage: KV | null = store()) {
  const clean: AiConfig = {
    provider: config.provider,
    apiKey: config.apiKey.trim(),
    model: config.model.trim() || AI_PROVIDERS[config.provider].defaultModel,
  };
  storage?.setItem(STORAGE_KEY, JSON.stringify(clean));
  globalThis.dispatchEvent?.(new Event(AI_CONFIG_EVENT));
}

export function clearAiConfig(storage: KV | null = store()) {
  storage?.removeItem(STORAGE_KEY);
  globalThis.dispatchEvent?.(new Event(AI_CONFIG_EVENT));
}
