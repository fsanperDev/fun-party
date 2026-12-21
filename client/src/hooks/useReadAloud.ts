import { useCallback, useEffect, useRef, useState } from 'react';
import { RATE_KEY, READ_RATES, spanishVoice, type ReadSegment } from '../lib/readAloud';

export type ReadStatus = 'idle' | 'playing' | 'paused';

const loadRate = () => {
  try {
    const r = Number(localStorage.getItem(RATE_KEY));
    return (READ_RATES as readonly number[]).includes(r) ? r : 1;
  } catch {
    return 1;
  }
};

/** Solo un lector a la vez en toda la app (p. ej. ficha y panel de normas). */
let stopOther: (() => void) | null = null;

/** Controla la lectura en voz alta de una lista de fragmentos. */
export function useReadAloud(segments: ReadSegment[]) {
  const [status, setStatus] = useState<ReadStatus>('idle');
  const [index, setIndex] = useState(0);
  const [rate, setRateState] = useState(loadRate);
  // Cada lectura lleva un número: así los eventos de un fragmento cancelado no afectan al siguiente.
  const run = useRef(0);
  const segs = useRef(segments);
  segs.current = segments;

  const stopSpeech = () => {
    run.current++;
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* sin síntesis */
    }
  };

  const speakFrom = useCallback(
    (i: number, r = rate) => {
      stopSpeech();
      const list = segs.current;
      if (i < 0 || i >= list.length) {
        setStatus('idle');
        setIndex(0);
        return;
      }
      if (stopOther && stopOther !== stopAll) stopOther();
      stopOther = stopAll;
      const id = run.current;
      setIndex(i);
      setStatus('playing');
      const u = new SpeechSynthesisUtterance(list[i].text);
      u.lang = 'es-ES';
      const voice = spanishVoice();
      if (voice) u.voice = voice;
      u.rate = r;
      u.onend = () => {
        if (run.current === id) speakFrom(i + 1, r);
      };
      u.onerror = (e) => {
        // «interrupted»/«canceled» llegan al pausar o saltar: no son errores.
        if (run.current === id && e.error !== 'interrupted' && e.error !== 'canceled') setStatus('idle');
      };
      window.speechSynthesis.speak(u);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rate],
  );

  function stopAll() {
    stopSpeech();
    setStatus('idle');
    setIndex(0);
  }

  const play = () => speakFrom(status === 'idle' ? 0 : index);
  const pause = () => {
    stopSpeech();
    setStatus('paused');
  };
  const next = () => (status === 'idle' ? speakFrom(1) : speakFrom(index + 1));
  const prev = () => speakFrom(Math.max(0, index - 1));
  const jump = (i: number) => speakFrom(i);
  const setRate = (r: number) => {
    setRateState(r);
    try {
      localStorage.setItem(RATE_KEY, String(r));
    } catch {
      /* sin almacenamiento */
    }
    if (status === 'playing') speakFrom(index, r);
  };

  // Al salir de la pantalla, se calla.
  useEffect(
    () => () => {
      if (stopOther === stopAll) stopOther = null;
      stopSpeech();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Algunos navegadores cargan las voces más tarde.
  useEffect(() => {
    const s = window.speechSynthesis;
    if (!s?.addEventListener) return;
    const noop = () => undefined;
    s.addEventListener('voiceschanged', noop);
    return () => s.removeEventListener('voiceschanged', noop);
  }, []);

  return { status, index, current: status === 'idle' ? null : segments[index]?.key ?? null, rate, play, pause, stop: stopAll, next, prev, jump, setRate };
}
