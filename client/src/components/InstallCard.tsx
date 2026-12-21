import { Download, Share, SquarePlus, X } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { installState, promptInstall, subscribeInstall } from '../lib/pwa';

const DISMISS_KEY = 'funparty.install.dismissed';

/** Tarjeta para instalar la app (solo se muestra si aún no está instalada). */
export function InstallCard() {
  const s = useSyncExternalStore(subscribeInstall, installState);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  if (s.standalone || s.installed || hidden || import.meta.env.VITE_PLATFORM === 'android') return null;
  // Navegadores sin instalación (p. ej. Firefox de escritorio): no se muestra nada.
  if (!s.canPrompt && !s.ios) return null;

  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* sin almacenamiento: se oculta solo en esta visita */
    }
  };

  return (
    <section aria-label="Instalar la app" className="card mb-4 flex items-start gap-3 p-3.5">
      <img src={`${import.meta.env.BASE_URL}pwa-192x192.png`} alt="" className="size-11 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Instala Fun Party</p>
        {s.canPrompt ? (
          <>
            <p className="mt-0.5 text-xs text-zinc-400">Se abre a pantalla completa desde tu pantalla de inicio y funciona sin conexión.</p>
            <button
              onClick={() => void promptInstall()}
              className="mt-2.5 flex h-9 items-center gap-1.5 rounded-lg bg-violet-600 px-3 text-sm font-semibold text-white hover:bg-violet-500"
            >
              <Download className="size-4" /> Instalar
            </button>
          </>
        ) : (
          <p className="mt-0.5 text-xs leading-relaxed text-zinc-400">
            En Safari, pulsa <Share className="inline size-3.5 align-[-2px]" aria-label="Compartir" /> <b>Compartir</b> y luego{' '}
            <SquarePlus className="inline size-3.5 align-[-2px]" aria-hidden /> <b>Añadir a pantalla de inicio</b>. Funciona sin conexión.
          </p>
        )}
      </div>
      <button onClick={dismiss} aria-label="Ocultar" className="rounded-lg p-1.5 text-zinc-500 hover:bg-surface-2">
        <X className="size-4" />
      </button>
    </section>
  );
}
