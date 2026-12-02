/** Funciones de IA de alto nivel que usa la interfaz. */
import { AI_PROMPT, parseJsonObject } from '../../../../server/src/core/ai-prompt';
import type { Game } from '../types';
import { AI_PROVIDERS, type AiConfig } from './config';
import { AiError, callAi } from './providers';

export { AI_PROVIDERS, clearAiConfig, loadAiConfig, saveAiConfig, AI_CONFIG_EVENT } from './config';
export type { AiConfig, AiProvider } from './config';
export { AiError } from './providers';

/** Petición mínima para comprobar que la clave y el modelo funcionan. */
export async function testAiKey(cfg: AiConfig, fetchImpl?: typeof fetch): Promise<void> {
  await callAi(cfg, { prompt: 'Responde únicamente con la palabra OK.', maxTokens: 20, timeoutMs: 30_000 }, fetchImpl);
}

/** Campos de la ficha que puede rellenar la IA (el resto los gestiona la app). */
export type AiSheet = Partial<
  Pick<
    Game,
    | 'name'
    | 'emoji'
    | 'category'
    | 'description'
    | 'manufacturer'
    | 'objective'
    | 'setup'
    | 'rules'
    | 'scoring_notes'
    | 'mode'
    | 'win_condition'
    | 'end_type'
    | 'target_score'
    | 'rounds_count'
    | 'start_score_default'
    | 'entry_mode'
    | 'entry_label'
    | 'default_entry'
    | 'alert_margin'
    | 'min_players'
    | 'max_players'
    | 'teams'
    | 'aliases'
  >
>;

/** Pide a la IA la ficha completa del juego. `context` = datos ya conocidos (p. ej. lo escrito en el formulario). */
export async function generateGameSheet(
  cfg: AiConfig,
  name: string,
  context?: string,
  fetchImpl?: typeof fetch,
): Promise<AiSheet> {
  const text = await callAi(cfg, { prompt: AI_PROMPT(name, context), json: true, maxTokens: 4000 }, fetchImpl);
  try {
    return parseJsonObject(text) as AiSheet;
  } catch (e) {
    throw new AiError('other', (e as Error).message);
  }
}

export const providerLabel = (cfg: AiConfig | null) =>
  cfg ? `${AI_PROVIDERS[cfg.provider].label} (${cfg.model})` : 'sin configurar';
