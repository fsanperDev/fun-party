import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOG_REV } from '../src/core/catalog-updates.js';
import { createService } from '../src/core/service.js';
import { loadSeedGames, Store } from '../src/db.js';
import type { GameDoc } from '../src/engine/types.js';

const tmpDb = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fp-catalog-')), 'db.sqlite');
const byId = (games: GameDoc[], id: string) => games.find((g) => g.id === id)!;

/** Catálogo tal y como lo tenía alguien antes de esta actualización. */
function oldCatalog(): GameDoc[] {
  return loadSeedGames()
    .filter((g) => g.id !== 'jungo' && g.id !== 'saboteur')
    .map((g) => {
      if (g.id === '6-nimmt') return { ...g, name: '6 Nimmt!', hidden: true, rules: ['Regla antigua'], entry_label: 'cabezas', image_url: 'mi-foto.jpg' };
      if (g.id === 'flip7') return { ...g, rules: ['Regla antigua'], emoji: '🎴', aliases: ['mi alias'] };
      return g;
    });
}

describe('catálogo: normas de los manuales oficiales', () => {
  it('instalación nueva: Toma 6 visible, Jungo y Saboteur incluidos', () => {
    const store = new Store(tmpDb());
    const svc = createService(store, loadSeedGames);
    expect(svc.seedIfEmpty()).toBe(true);
    const games = svc.games.list();
    expect(byId(games, '6-nimmt')).toMatchObject({ name: 'Toma 6', hidden: false, target_score: 66, win_condition: 'low', entry_label: 'bueyes' });
    expect(byId(games, 'jungo')).toMatchObject({ min_players: 2, max_players: 5, target_score: 2, hidden: false });
    expect(byId(games, 'saboteur')).toMatchObject({ end_type: 'rounds', rounds_count: 3, min_players: 3, max_players: 10, hidden: false });
    expect(store.getSetting('catalog_rev')).toBe(String(CATALOG_REV));
  });

  it('datos existentes: actualiza normas una sola vez y conserva lo personal', () => {
    const file = tmpDb();
    const store = new Store(file);
    const old = oldCatalog();
    // Un «Saboteur» creado por el usuario con «Crear ficha con IA».
    old.push({ ...byId(loadSeedGames(), 'saboteur'), id: 'mi-saboteur', name: 'Saboteur', is_custom: true, rules: ['Inventada'], image_url: 'saboteur.jpg', sort_order: 300 });
    old.forEach((g) => store.put('games', g));

    const svc = createService(store, loadSeedGames);
    expect(svc.seedIfEmpty()).toBe(false);
    const games = svc.games.list();
    const official = loadSeedGames();

    const toma6 = byId(games, '6-nimmt');
    expect(toma6.name).toBe('Toma 6');
    expect(toma6.hidden).toBe(false);
    expect(toma6.rules).toEqual(byId(official, '6-nimmt').rules);
    expect(toma6.entry_label).toBe('bueyes');
    expect(toma6.image_url).toBe('mi-foto.jpg');

    const flip = byId(games, 'flip7');
    expect(flip.rules).toEqual(byId(official, 'flip7').rules);
    expect(flip.emoji).toBe('🎴');
    expect(flip.aliases).toContain('mi alias');

    // El Saboteur del usuario se actualiza; no se añade otro.
    expect(games.filter((g) => g.name === 'Saboteur')).toHaveLength(1);
    expect(byId(games, 'mi-saboteur')).toMatchObject({ is_custom: true, image_url: 'saboteur.jpg', rules: byId(official, 'saboteur').rules });
    expect(games.find((g) => g.id === 'saboteur')).toBeUndefined();
    // Jungo no existía: se añade al final.
    expect(byId(games, 'jungo').sort_order).toBeGreaterThan(300);

    // Lo que el usuario cambie después no se pisa al volver a abrir la app.
    svc.games.update('6-nimmt', { rules: ['Mi regla de la casa'] });
    const again = createService(new Store(file), loadSeedGames);
    again.seedIfEmpty();
    expect(again.applyCatalogUpdates()).toBe(0);
    expect(again.games.get('6-nimmt').rules).toEqual(['Mi regla de la casa']);
  });

  it('quien ya tenía la revisión 1 recibe las normas resumidas sin volver a mostrar lo que ocultó', () => {
    const store = new Store(tmpDb());
    oldCatalog().forEach((g) => store.put('games', g.id === '6-nimmt' ? { ...g, hidden: true, rules: ['Versión larga'] } : g));
    store.setSetting('catalog_rev', '1');
    const svc = createService(store, loadSeedGames);
    svc.seedIfEmpty();
    const t = svc.games.get('6-nimmt');
    expect(t.rules).toEqual(byId(loadSeedGames(), '6-nimmt').rules);
    expect(t.hidden).toBe(true);
    expect(store.getSetting('catalog_rev')).toBe('2');
  });

  it('quita una sola vez las fotos que se guardaron cortadas', () => {
    const store = new Store(tmpDb());
    const cut = `data:image/jpeg;base64,${'A'.repeat(977)}`;
    expect(cut.length).toBe(1000);
    loadSeedGames().forEach((g) => store.put('games', g.id === 'skyjo' ? { ...g, images: [cut, 'https://x.test/a.png'], image_url: cut } : g));
    const svc = createService(store, loadSeedGames);
    svc.seedIfEmpty();
    expect(svc.games.get('skyjo')).toMatchObject({ images: ['https://x.test/a.png'], image_url: 'https://x.test/a.png' });
    expect(store.getSetting('images_repair')).toBe('1');
  });

  it('el contenido nuevo no contiene notas de la app, solo del manual', () => {
    for (const id of ['6-nimmt', 'flip7', 'la-cuenta', 'jungo', 'saboteur', '701a548b-d5f1-40dd-ab56-a1274d097d75']) {
      const g = byId(loadSeedGames(), id);
      const text = [g.objective, ...g.setup, ...g.rules, ...g.scoring_notes].join('\n');
      expect(text, id).not.toMatch(/Fun Party/);
      expect(g.rules.length, id).toBeGreaterThan(5);
      // Resumido: pocos pasos y cortos.
      expect(g.rules.length, id).toBeLessThanOrEqual(8);
      for (const line of [...g.setup, ...g.rules, ...g.scoring_notes]) expect(line.length, `${id}: ${line}`).toBeLessThanOrEqual(260);
    }
  });
});
