import { ChevronRight, Tv } from 'lucide-react';
import { useState } from 'react';
import { Dialog } from './ui/Dialog';

/** Repositorio de GitHub (lo pone el workflow de Pages) para el enlace de descarga de la app. */
const REPO = import.meta.env.VITE_GITHUB_REPO as string | undefined;
export const APK_URL = REPO ? `https://github.com/${REPO}/releases/download/app/fun-party.apk` : null;

/** Ajustes › «Fun Party en la tele»: cómo instalar la app en Android TV / Google TV / Fire TV o usarla en otras teles. */
export function TvAppCard() {
  const [open, setOpen] = useState(false);
  if (import.meta.env.VITE_PLATFORM === 'android') return null;
  const webUrl = typeof location !== 'undefined' ? `${location.origin}${import.meta.env.BASE_URL}` : '';
  return (
    <>
      <button onClick={() => setOpen(true)} className="card mb-4 flex w-full items-center gap-3 p-3.5 text-left hover:bg-surface-2">
        <span className="flex size-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300">
          <Tv className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Fun Party en la tele</span>
          <span className="block text-xs text-zinc-400">App para Android TV, Google TV y Fire TV, manejable con el mando</span>
        </span>
        <ChevronRight className="size-4 text-zinc-500" />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Fun Party en la tele" className="max-w-lg">
        <div className="space-y-4 pt-2 text-sm text-zinc-300">
          <section>
            <h3 className="font-semibold text-zinc-100">Android TV, Google TV, Fire TV y Chromecast con Google TV</h3>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5">
              <li>
                En la tele, instala la app <b>Downloader</b> (de AFTVnews) desde la tienda de aplicaciones.
              </li>
              <li>
                Permite instalar apps desde Downloader: <i>Ajustes › Sistema/Privacidad › Seguridad › Fuentes desconocidas</i> (en Fire TV:{' '}
                <i>Mi Fire TV › Opciones para desarrolladores › Instalar apps desconocidas</i>).
              </li>
              <li>
                Abre Downloader y escribe el enlace de la app:
                {APK_URL ? (
                  <code className="mt-1 block rounded-lg bg-black/40 px-2 py-1.5 font-mono text-xs break-all text-cyan-300">{APK_URL}</code>
                ) : (
                  <span> el del archivo <b>fun-party.apk</b> en la sección <b>Releases</b> de tu repositorio de GitHub.</span>
                )}
              </li>
              <li>Pulsa <b>Instalar</b>. Fun Party aparecerá entre tus apps, con su banner.</li>
            </ol>
            <p className="mt-2 text-xs text-zinc-400">
              Se maneja con las flechas del mando (OK para pulsar y «Atrás» para cerrar o volver). Lee las normas en voz alta y, si el mando tiene
              micrófono, también puedes preguntar y dictar puntos. El mismo archivo sirve para móviles y tablets Android.
            </p>
          </section>
          <section>
            <h3 className="font-semibold text-zinc-100">Samsung, LG y otras teles</h3>
            <p className="mt-1">
              No admiten apps Android, pero puedes abrir la web en su navegador y manejarla con las flechas del mando:
            </p>
            <code className="mt-1 block rounded-lg bg-black/40 px-2 py-1.5 font-mono text-xs break-all text-cyan-300">{webUrl}</code>
          </section>
          <section className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
            Los datos de cada dispositivo son independientes: la tele empieza vacía. Para llevar tus jugadores y partidas, usa{' '}
            <b>Ajustes › Partidas › Copia de seguridad</b> (exportar aquí e importar en la tele).
          </section>
        </div>
      </Dialog>
    </>
  );
}
