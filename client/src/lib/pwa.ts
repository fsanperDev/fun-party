/**
 * PWA: registro del service worker, aviso de nueva versión e instalación.
 *
 * - Las actualizaciones no se aplican solas (podrían recargar la app a mitad de partida):
 *   se muestra «Nueva versión disponible» con el botón «Actualizar».
 * - El evento `beforeinstallprompt` (Chrome/Edge/Android) llega muy pronto, así que se
 *   captura aquí, al cargar, y la tarjeta de Ajustes lo usa cuando el usuario quiera.
 */
import { toast } from 'sonner';
import { registerSW } from 'virtual:pwa-register';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface InstallState {
  /** Ya se está usando como app instalada. */
  standalone: boolean;
  /** El navegador permite instalarla con un botón (Chrome, Edge, Android). */
  canPrompt: boolean;
  /** iPhone/iPad: solo se instala desde Compartir › Añadir a pantalla de inicio. */
  ios: boolean;
  /** Se acaba de instalar en esta sesión. */
  installed: boolean;
}

let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);

const isIos = () =>
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

let snapshot: InstallState = { standalone: false, canPrompt: false, ios: false, installed: false };
function refresh() {
  snapshot = { standalone: isStandalone(), canPrompt: deferred !== null, ios: isIos(), installed };
  notify();
}

export const installState = () => snapshot;
export function subscribeInstall(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Abre el diálogo de instalación del navegador. Devuelve true si el usuario la instala. */
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const ev = deferred;
  deferred = null;
  await ev.prompt();
  const { outcome } = await ev.userChoice;
  refresh();
  return outcome === 'accepted';
}

let started = false;
/** Se llama una vez al arrancar la app. */
export function startPwa() {
  if (started || typeof window === 'undefined') return;
  started = true;
  refresh();
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // la instalación se ofrece desde Ajustes, no con el banner del navegador
    deferred = e as BeforeInstallPromptEvent;
    refresh();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    deferred = null;
    refresh();
    toast.success('Fun Party instalada. Ya puedes abrirla desde la pantalla de inicio.');
  });
  window.matchMedia?.('(display-mode: standalone)').addEventListener?.('change', refresh);

  // Dentro de la app Android no hay service worker: la app ya va instalada y sin conexión.
  if (!('serviceWorker' in navigator) || import.meta.env.DEV || import.meta.env.VITE_PLATFORM === 'android') return;
  const updateSW = registerSW({
    onNeedRefresh() {
      toast('Nueva versión de Fun Party disponible', {
        id: 'pwa-update',
        position: 'top-center',
        duration: Infinity,
        description: 'Tus partidas y datos se conservan.',
        action: { label: 'Actualizar', onClick: () => void updateSW(true) },
      });
    },
    onOfflineReady() {
      toast.success('Lista para usarse sin conexión', { id: 'pwa-offline' });
    },
    onRegisteredSW(_url, reg) {
      // Si la app se queda abierta mucho tiempo (p. ej. instalada), busca versiones nuevas cada hora.
      if (reg) setInterval(() => void reg.update().catch(() => undefined), 60 * 60 * 1000);
    },
  });
}
