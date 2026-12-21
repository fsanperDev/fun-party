/**
 * «Escuchar cómo se juega»: lee en voz alta las normas de un juego con la síntesis de voz
 * del navegador (sin conexión y sin coste).
 *
 * Se lee un fragmento cada vez (objetivo, cada paso, cada nota de puntuación): así se puede
 * resaltar el que suena, saltar adelante o atrás, y se evita el corte de los textos largos
 * que tienen algunos navegadores. Pausar detiene el fragmento y «Continuar» lo repite desde
 * el principio, que funciona igual en todos los navegadores (la pausa nativa falla en Android).
 */
import type { Game } from './types';
import { gameRule } from './utils';

export type ReadSection = 'objective' | 'setup' | 'rules' | 'scoring' | 'app';

export interface ReadSegment {
  /** Identificador estable del fragmento en pantalla (p. ej. `rules-2`). */
  key: string;
  section: ReadSection;
  /** Texto que se lee. */
  text: string;
}

const clean = (s: string) =>
  s
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/→/g, ', ')
    .replace(/×\s?2/g, 'por dos')
    .replace(/÷\s?2/g, 'dividido entre dos')
    .replace(/(\d)–(\d)/g, '$1 a $2')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:])/g, '$1')
    .trim();

/** Fragmentos a leer, en el orden en que aparecen en pantalla. */
export function readSegments(game: Pick<Game, 'name' | 'objective' | 'setup' | 'rules' | 'scoring_notes'> & Partial<Game>): ReadSegment[] {
  const out: ReadSegment[] = [];
  if (game.objective) out.push({ key: 'objective', section: 'objective', text: clean(`${game.name}. Objetivo: ${game.objective}`) });
  game.setup.forEach((s, i) =>
    out.push({ key: `setup-${i}`, section: 'setup', text: clean(`${i === 0 ? 'Preparación. ' : ''}Paso ${i + 1}: ${s}`) }),
  );
  game.rules.forEach((s, i) =>
    out.push({ key: `rules-${i}`, section: 'rules', text: clean(`${i === 0 ? 'Cómo se juega. ' : ''}Paso ${i + 1}: ${s}`) }),
  );
  game.scoring_notes.forEach((s, i) => out.push({ key: `scoring-${i}`, section: 'scoring', text: clean(`${i === 0 ? 'Puntuación. ' : ''}${s}`) }));
  if (game.scoring_notes.length && game.mode) out.push({ key: 'app', section: 'app', text: clean(`En Fun Party: ${gameRule(game as Game)}`) });
  return out;
}

export const canReadAloud = () => typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

/** Voz en español: la de España si la hay; si no, cualquier español; si no, la del sistema. */
export function spanishVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  return (
    voices.find((v) => v.lang === 'es-ES' && v.localService) ??
    voices.find((v) => v.lang === 'es-ES') ??
    voices.find((v) => v.lang?.toLowerCase().startsWith('es'))
  );
}

export const READ_RATES = [0.8, 1, 1.2, 1.4] as const;
export const RATE_KEY = 'funparty.readAloud.rate';
