/**
 * Prompt y formato de la ficha que genera la IA.
 * Compartido por el servidor (ANTHROPIC_API_KEY) y por el navegador (clave del usuario).
 */

export interface AiGameSheet {
  name: string;
  emoji: string;
  category: string;
  description: string;
  manufacturer: string;
  objective: string;
  setup: string[];
  rules: string[];
  scoring_notes: string[];
  mode: 'points' | 'countdown';
  win_condition: 'high' | 'low';
  end_type: 'target' | 'rounds' | 'manual' | 'zero';
  target_score: number | null;
  rounds_count: number | null;
  start_score_default: number;
  entry_mode: 'round' | 'free';
  entry_label: string;
  default_entry: number | null;
  alert_margin: number;
  min_players: number;
  max_players: number;
  teams: boolean;
  aliases: string[];
}

export const AI_PROMPT = (name: string, context?: string) => `Eres un experto en juegos de mesa y de cartas. Prepara la ficha del juego "${name}" para una app de marcador en español de España.
Responde SOLO con un objeto JSON válido (sin markdown) con estas claves:
name (nombre oficial), emoji (1 emoji), category (2-3 palabras, p. ej. "Descarte / Memoria"), description (1 frase),
manufacturer (editorial), objective (1 frase), setup (array de pasos), rules (array de pasos de cómo se juega),
scoring_notes (array de notas de puntuación),
mode ("points" si se suman puntos, "countdown" si cada jugador gasta un presupuesto),
win_condition ("high" si gana quien tiene más, "low" si gana quien tiene menos),
end_type ("target" si termina al llegar a una puntuación, "rounds" si se juega un nº fijo de rondas, "zero" si termina cuando alguien llega a 0, "manual" si no hay fin claro),
target_score (número o null), rounds_count (número o null), start_score_default (número, 0 salvo presupuestos),
entry_mode ("round" si todos puntúan cada ronda, "free" si cada anotación es de un solo jugador),
entry_label (unidad: "puntos", "victorias", "fichas"...), default_entry (1 si se cuentan victorias de ronda, si no null),
alert_margin (número para avisar cuando alguien esté cerca del final), min_players, max_players,
teams (true si se juega por parejas), aliases (array de formas en que alguien podría pronunciar el nombre en español).
Si el juego no tiene puntuación propia (gana el último superviviente), usa victorias: entry_label "victorias", default_entry 1, end_type "target", target_score 3, entry_mode "free".${
  context ? `\n\nDatos ya conocidos del juego (respétalos y úsalos como referencia):\n${context}` : ''
}`;

/** Extrae el primer objeto JSON de una respuesta, aunque venga con texto o ```json alrededor. */
export function parseJsonObject(text: string): Record<string, unknown> {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('La IA no devolvió una ficha en formato JSON');
  const value = JSON.parse(text.slice(start, end + 1)) as unknown;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('La IA no devolvió una ficha válida');
  return value as Record<string, unknown>;
}
