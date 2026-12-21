/**
 * App Android (móvil, tablet y TV) hecha con Capacitor.
 *
 * El navegador interno de Android (WebView) no trae la voz del navegador, así que aquí se
 * sustituye por la del sistema con dos plugins:
 *  - lectura en voz alta → `window.speechSynthesis` sobre @capacitor-community/text-to-speech;
 *  - micrófono → `getRecognition()` sobre @capacitor-community/speech-recognition.
 * Así el resto de la app (Escuchar cómo se juega, Preguntar, comandos de voz) funciona igual.
 * Además, el botón «Atrás» del mando o del móvil cierra paneles y vuelve atrás.
 */
import { goBack } from './tvNav';

export const IS_NATIVE_BUILD = import.meta.env.VITE_PLATFORM === 'android';

export interface TtsPlugin {
  speak(o: { text: string; lang?: string; rate?: number; pitch?: number; volume?: number; category?: string }): Promise<void>;
  stop(): Promise<void>;
}

/** `speechSynthesis` del navegador hecho con el plugin de voz del sistema. */
export function createSpeechSynthesisShim(tts: TtsPlugin) {
  let current: { onend?: ((e: unknown) => void) | null; onerror?: ((e: unknown) => void) | null } | null = null;
  let token = 0;
  class Utterance {
    text: string;
    lang = 'es-ES';
    rate = 1;
    pitch = 1;
    volume = 1;
    voice: unknown = null;
    onend: ((e: unknown) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    constructor(text = '') {
      this.text = text;
    }
  }
  const synth = {
    speaking: false,
    speak(u: Utterance) {
      const id = ++token;
      current = u;
      synth.speaking = true;
      tts
        .speak({ text: u.text, lang: u.lang || 'es-ES', rate: u.rate || 1, pitch: u.pitch || 1, volume: u.volume ?? 1, category: 'playback' })
        .then(
          () => {
            if (id !== token) return;
            synth.speaking = false;
            current = null;
            u.onend?.({});
          },
          (e: unknown) => {
            if (id !== token) return;
            synth.speaking = false;
            current = null;
            u.onerror?.({ error: String((e as Error)?.message ?? e) });
          },
        );
    },
    cancel() {
      token++;
      const u = current;
      current = null;
      synth.speaking = false;
      void tts.stop().catch(() => undefined);
      u?.onerror?.({ error: 'interrupted' });
    },
    pause() {},
    resume() {},
    getVoices: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  return { synth, Utterance };
}

export interface RecognitionPlugin {
  start(o: { language: string; maxResults?: number; prompt?: string; partialResults?: boolean; popup?: boolean }): Promise<{ matches?: string[] } | void>;
  stop(): Promise<void>;
  requestPermissions(): Promise<{ speechRecognition: string }>;
}

/** Objeto con la forma de `SpeechRecognition` sobre el reconocimiento del sistema. */
export function createRecognitionClass(plugin: RecognitionPlugin) {
  return class NativeRecognition {
    lang = 'es-ES';
    interimResults = false;
    continuous = false;
    maxAlternatives = 1;
    onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null = null;
    onerror: ((e: { error: string }) => void) | null = null;
    onend: (() => void) | null = null;
    start() {
      void (async () => {
        try {
          const perm = await plugin.requestPermissions();
          if (perm.speechRecognition !== 'granted') throw new Error('not-allowed');
          const r = await plugin.start({ language: this.lang, maxResults: 1, partialResults: false, popup: true, prompt: 'Habla ahora' });
          const text = (r && 'matches' in r && r.matches?.[0]) || '';
          if (text) this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal: true })] });
        } catch (e) {
          this.onerror?.({ error: (e as Error)?.message ?? 'error' });
        } finally {
          this.onend?.();
        }
      })();
    }
    stop() {
      void plugin.stop().catch(() => undefined);
    }
    abort() {
      this.stop();
    }
  };
}

let started = false;
/** Se llama al arrancar; solo hace algo dentro de la app Android. */
export async function startNative() {
  if (started || !IS_NATIVE_BUILD) return;
  started = true;
  const { Capacitor } = await import('@capacitor/core');
  if (!Capacitor.isNativePlatform()) return;
  document.documentElement.classList.add('native');

  const [{ TextToSpeech }, { SpeechRecognition }, { App }] = await Promise.all([
    import('@capacitor-community/text-to-speech'),
    import('@capacitor-community/speech-recognition'),
    import('@capacitor/app'),
  ]);

  const { synth, Utterance } = createSpeechSynthesisShim(TextToSpeech as unknown as TtsPlugin);
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Utterance, configurable: true });

  try {
    const { available } = await SpeechRecognition.available();
    if (available) (window as unknown as { __nativeRecognition?: unknown }).__nativeRecognition = createRecognitionClass(SpeechRecognition as unknown as RecognitionPlugin);
  } catch {
    /* sin reconocimiento de voz: queda la entrada escrita */
  }

  await App.addListener('backButton', () => {
    if (!goBack()) void App.minimizeApp();
  });
}
