import { describe, expect, it, vi } from 'vitest';
import { createRecognitionClass, createSpeechSynthesisShim } from './native';
import { directionScore, pickNext, type Rect } from './tvNav';

const r = (left: number, top: number, w = 100, h = 40): Rect => ({ left, top, right: left + w, bottom: top + h });

describe('mando de la tele: elegir el siguiente elemento', () => {
  // Una fila de tres botones y, debajo, un botón ancho.
  const a = r(0, 0);
  const b = r(120, 0);
  const c = r(240, 0);
  const wide = r(0, 80, 340);
  const far = r(600, 400);

  it('derecha e izquierda en la misma fila', () => {
    expect(pickNext(a, [b, c, wide], 'right')).toBe(0);
    expect(pickNext(c, [a, b, wide], 'left')).toBe(1);
    expect(pickNext(c, [a, b], 'right')).toBe(-1);
  });

  it('abajo va al que está debajo, aunque esté más a la izquierda', () => {
    expect(pickNext(b, [a, c, wide, far], 'down')).toBe(2);
    expect(pickNext(wide, [a, b, c], 'up')).toBe(0);
  });

  it('prefiere lo alineado a lo lejano en diagonal', () => {
    const below = r(240, 200);
    const diagonal = r(0, 90);
    expect(directionScore(c, below, 'down')!).toBeLessThan(directionScore(c, diagonal, 'down')! + 1000);
    expect(pickNext(c, [diagonal, below], 'down')).toBe(1);
  });

  it('ignora lo que no está en esa dirección', () => {
    expect(directionScore(b, a, 'right')).toBeNull();
    expect(directionScore(a, wide, 'up')).toBeNull();
  });
});

describe('app Android: voz del sistema', () => {
  it('lectura en voz alta con la forma de speechSynthesis (fin, cancelación)', async () => {
    let finish!: () => void;
    const tts = { speak: vi.fn(() => new Promise<void>((res) => (finish = res))), stop: vi.fn(async () => undefined) };
    const { synth, Utterance } = createSpeechSynthesisShim(tts);
    const u = new Utterance('Paso 1: reparte diez cartas.');
    u.rate = 1.2;
    const ended = vi.fn();
    u.onend = ended;
    synth.speak(u);
    expect(tts.speak).toHaveBeenCalledWith(expect.objectContaining({ text: 'Paso 1: reparte diez cartas.', lang: 'es-ES', rate: 1.2 }));
    finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(ended).toHaveBeenCalled();

    // Cancelar: avisa «interrupted» y el final del fragmento cancelado ya no cuenta.
    const u2 = new Utterance('Paso 2');
    const err = vi.fn();
    const end2 = vi.fn();
    u2.onerror = err;
    u2.onend = end2;
    synth.speak(u2);
    synth.cancel();
    expect(err).toHaveBeenCalledWith({ error: 'interrupted' });
    expect(tts.stop).toHaveBeenCalled();
    finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(end2).not.toHaveBeenCalled();
  });

  it('micrófono con la forma de SpeechRecognition', async () => {
    const plugin = {
      requestPermissions: vi.fn(async () => ({ speechRecognition: 'granted' })),
      start: vi.fn(async () => ({ matches: ['una duda se puede robar del descarte'] })),
      stop: vi.fn(async () => undefined),
    };
    const Rec = createRecognitionClass(plugin);
    const rec = new Rec();
    const texts: string[] = [];
    await new Promise<void>((done) => {
      rec.onresult = (e) => texts.push(e.results[0][0].transcript);
      rec.onend = done;
      rec.start();
    });
    expect(plugin.start).toHaveBeenCalledWith(expect.objectContaining({ language: 'es-ES', popup: true }));
    expect(texts).toEqual(['una duda se puede robar del descarte']);
  });

  it('sin permiso de micrófono: error y fin', async () => {
    const plugin = { requestPermissions: async () => ({ speechRecognition: 'denied' }), start: vi.fn(), stop: async () => undefined };
    const rec = new (createRecognitionClass(plugin))();
    const errors: string[] = [];
    await new Promise<void>((done) => {
      rec.onerror = (e) => errors.push(e.error);
      rec.onend = done;
      rec.start();
    });
    expect(errors).toEqual(['not-allowed']);
    expect(plugin.start).not.toHaveBeenCalled();
  });
});
