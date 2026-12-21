import { describe, expect, it } from 'vitest';
import { clampCrop, cropGeometry } from '../components/ImageCropper';
import { readSegments } from './readAloud';

const game = {
  name: 'Toma 6',
  objective: 'Acumular el menor número de bueyes 🐮.',
  setup: ['Reparte 10 cartas.', 'Pon 4 cartas: máximo 5 por fila.'],
  rules: ['Todos eligen a la vez.', 'Bueyes: acabadas en 5 → 2; 2–6 jugadores.'],
  scoring_notes: ['Con ×2 duplica; con ÷2 divide.'],
  mode: 'points' as const,
  win_condition: 'low' as const,
  end_type: 'target' as const,
  target_score: 66,
};

describe('leer en voz alta', () => {
  it('un fragmento por objetivo, paso y nota, en el orden de la pantalla', () => {
    const s = readSegments(game);
    expect(s.map((x) => x.key)).toEqual(['objective', 'setup-0', 'setup-1', 'rules-0', 'rules-1', 'scoring-0', 'app']);
    expect(s[0].text).toBe('Toma 6. Objetivo: Acumular el menor número de bueyes.');
    expect(s[1].text).toBe('Preparación. Paso 1: Reparte 10 cartas.');
    expect(s[2].text).toBe('Paso 2: Pon 4 cartas: máximo 5 por fila.');
    expect(s[3].text.startsWith('Cómo se juega. Paso 1:')).toBe(true);
  });

  it('lee bien los símbolos (→, ×2, ÷2, rangos) y quita emojis', () => {
    const s = readSegments(game);
    expect(s[4].text).toBe('Paso 2: Bueyes: acabadas en 5, 2; 2 a 6 jugadores.');
    expect(s[5].text).toBe('Puntuación. Con por dos duplica; con dividido entre dos divide.');
    expect(s.every((x) => !/🐮/u.test(x.text))).toBe(true);
  });

  it('sin normas no hay nada que leer', () => {
    expect(readSegments({ name: 'X', objective: '', setup: [], rules: [], scoring_notes: [] })).toEqual([]);
  });
});

describe('recorte de imagen', () => {
  it('la imagen siempre cubre el recuadro, también girada', () => {
    const g = cropGeometry(800, 400, 0, 1, 280);
    expect(g.scale).toBeCloseTo(0.7);
    expect(g.maxX).toBeCloseTo(140);
    expect(g.maxY).toBeCloseTo(0);
    const r = cropGeometry(800, 400, 1, 1, 280);
    expect([r.rw, r.rh]).toEqual([400, 800]);
    expect(r.maxX).toBeCloseTo(0);
    expect(r.maxY).toBeCloseTo(140);
  });

  it('no deja mover la imagen fuera del recuadro', () => {
    expect(clampCrop({ zoom: 1, x: 500, y: -500, turns: 0 }, 800, 400, 280)).toEqual({ zoom: 1, x: 140, y: -0, turns: 0 });
    expect(clampCrop({ zoom: 2, x: 0, y: -500, turns: 0 }, 800, 400, 280).y).toBeCloseTo(-140);
  });
});
