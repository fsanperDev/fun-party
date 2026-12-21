/**
 * Actualizaciones del catálogo de juegos para datos que ya existen.
 *
 * El catálogo (`seed-games.json`) solo se inserta cuando la base de datos está vacía, así que
 * los cambios posteriores no llegarían a quien ya usa la app. Cada actualización indica qué
 * juego del catálogo hay que aplicar; se aplica una sola vez por dispositivo o servidor
 * (se guarda la revisión en los ajustes).
 *
 * Solo se sustituyen el contenido de las normas y la configuración de puntuación. Se conservan
 * las imágenes, el emoji, el color, el orden y, en juegos creados por el usuario, su nombre.
 * Las partidas ya empezadas no cambian: guardan su propia configuración.
 */
import type { GameDoc } from '../engine/types.js';

export interface CatalogUpdate {
  /** Revisión en la que se añadió (creciente). */
  rev: number;
  /** Id del juego en `seed-games.json`. */
  id: string;
  /** Otros nombres con los que el usuario puede tenerlo creado (p. ej. con «Crear ficha con IA»). */
  names?: string[];
  /** Hacer visible el juego si estaba oculto. */
  show?: boolean;
}

/**
 * Revisión 2: las mismas normas resumidas (se aplica también a quien ya tenga la revisión 1).
 * Revisión 1 (diciembre de 2026): normas reescritas a partir de los manuales oficiales.
 * Toma 6 (antes «6 Nimmt!», oculto), Flip 7, Flip 7: With a Vengeance y La Cuenta;
 * nuevos: Jungo y Saboteur.
 */
const REV1: CatalogUpdate[] = [
  { rev: 1, id: '6-nimmt', names: ['6 Nimmt!', '6 Nimmt', 'Toma 6', 'Toma seis'], show: true },
  { rev: 1, id: 'flip7', names: ['Flip 7', 'Flip Seven'] },
  {
    rev: 1,
    id: '701a548b-d5f1-40dd-ab56-a1274d097d75',
    names: ['Flip 7: With a Vengeance', 'Flip 7 With a Vengeance', 'Flip 7 Vengeance', 'Flip 7: Vengeance', 'Flip 7 venganza'],
  },
  { rev: 1, id: 'la-cuenta', names: ['La Cuenta'] },
  { rev: 1, id: 'jungo', names: ['Jungo'], show: true },
  { rev: 1, id: 'saboteur', names: ['Saboteur', 'Saboteador'], show: true },
];

export const CATALOG_UPDATES: CatalogUpdate[] = [
  ...REV1,
  // Revisión 2: las mismas normas, resumidas en pocos pasos (sin volver a mostrar juegos ocultos).
  ...REV1.map(({ id, names }) => ({ rev: 2, id, names })),
];

export const CATALOG_REV = Math.max(0, ...CATALOG_UPDATES.map((u) => u.rev));

/** Campos que se toman del catálogo al actualizar un juego existente. */
const CONTENT_FIELDS = [
  'description',
  'objective',
  'setup',
  'rules',
  'scoring_notes',
  'mode',
  'win_condition',
  'end_type',
  'target_score',
  'target_by_players',
  'rounds_count',
  'start_scores',
  'start_score_default',
  'entry_mode',
  'entry_label',
  'default_entry',
  'alert_margin',
  'min_players',
  'max_players',
  'manufacturer',
] as const satisfies readonly (keyof GameDoc)[];

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Juego actualizado con el contenido del catálogo (conserva lo personal del usuario). */
export function mergeCatalogGame(current: GameDoc, official: GameDoc, update: CatalogUpdate): GameDoc {
  const next: GameDoc = { ...current };
  for (const f of CONTENT_FIELDS) (next as unknown as Record<string, unknown>)[f] = structuredClone(official[f]);
  if (current.id === official.id) next.name = official.name;
  next.aliases = [...new Set([...official.aliases, ...current.aliases])];
  if (update.show) next.hidden = false;
  return next;
}

/** Busca el juego al que se aplica una actualización: por id y, si no, por nombre. */
export function findCatalogTarget(games: GameDoc[], official: GameDoc, update: CatalogUpdate) {
  const byId = games.find((g) => g.id === official.id);
  if (byId) return byId;
  const names = new Set([official.name, ...(update.names ?? [])].map(norm));
  return games.find((g) => names.has(norm(g.name)));
}
