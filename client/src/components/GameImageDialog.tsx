import { Crop, ImagePlus, Images, Link2, Loader2, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { keys, useInvalidate } from '../hooks/queries';
import { api } from '../lib/api';
import type { Game } from '../lib/types';
import { cn, imageFileToDataUrl } from '../lib/utils';
import { GameIcon } from './GameIcon';
import { ImageCropper } from './ImageCropper';
import { Dialog } from './ui/Dialog';

/**
 * «Imagen del juego»: cambiar la imagen principal (la que se ve en la ficha, en la lista
 * de juegos y en las partidas). Subir una foto, pegar un enlace, elegir una de las imágenes
 * del juego, recortarla/girarla o quitarla para volver al emoji.
 */
export function GameImageDialog({
  game,
  open,
  onClose,
  editSrc,
}: {
  game: Game;
  open: boolean;
  onClose: () => void;
  /** Abrir directamente el editor con esta imagen. */
  editSrc?: string | null;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const invalidate = useInvalidate();

  useEffect(() => {
    if (open) setEditing(editSrc ?? null);
    else setUrl('');
  }, [open, editSrc]);

  async function save(image_url: string | null, images = game.images) {
    await api.games.update(game.id, { image_url, images });
    await invalidate(keys.games, keys.game(game.id));
  }

  /** Imagen editada: sustituye a la original si era una foto subida; si no, se añade. */
  async function saveEdited(dataUrl: string) {
    const original = editing;
    const images = original?.startsWith('data:') && game.images.includes(original)
      ? game.images.map((i) => (i === original ? dataUrl : i))
      : [dataUrl, ...game.images];
    await save(dataUrl, images);
    toast.success('Imagen guardada');
    setEditing(null);
    onClose();
  }

  async function onFile(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    setBusy(true);
    try {
      // Se reduce primero (las fotos del móvil son enormes) y se abre el editor para encuadrarla.
      setEditing(await imageFileToDataUrl(f, 1600));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function applyUrl() {
    const u = url.trim();
    if (!/^https?:\/\//i.test(u)) return toast.error('Pega un enlace que empiece por https://');
    await save(u, game.images.includes(u) ? game.images : [u, ...game.images]);
    setUrl('');
    toast.success('Imagen cambiada');
  }

  async function choose(src: string) {
    await save(src);
    toast.success('Imagen cambiada');
  }

  async function removeImage() {
    await save(null);
    toast('Imagen quitada: se mostrará el emoji');
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? 'Ajustar imagen' : 'Imagen del juego'}
      description={editing ? 'Arrastra para encuadrar, usa el zoom o gira la imagen.' : 'Es la que se ve en la ficha, en tus juegos y en las partidas.'}
    >
      {editing ? (
        <div className="pt-2">
          <ImageCropper src={editing} onCancel={() => (editSrc ? onClose() : setEditing(null))} onSave={saveEdited} />
        </div>
      ) : (
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-3">
            <GameIcon game={game} className="size-24 rounded-2xl text-4xl" alt="Imagen actual" />
            <div className="flex flex-1 flex-col gap-2">
              {game.image_url && (
                <button
                  onClick={() => setEditing(game.image_url)}
                  className="flex h-10 items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface text-sm hover:bg-surface-2"
                >
                  <Crop className="size-4" /> Recortar o girar
                </button>
              )}
              {game.image_url && (
                <button
                  onClick={removeImage}
                  className="flex h-10 items-center justify-center gap-2 rounded-xl border border-line text-sm text-rose-300 hover:bg-surface-2"
                >
                  <Trash2 className="size-4" /> Quitar imagen
                </button>
              )}
            </div>
          </div>

          <input ref={fileRef} type="file" accept="image/*" aria-label="Foto para el juego" className="hidden" onChange={(e) => onFile(e.target.files)} />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-60"
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />} Subir foto
          </button>
          <div className="flex gap-2">
            <input
              className="field h-11 flex-1"
              aria-label="Enlace de imagen"
              placeholder="Pegar enlace de imagen (https://...)"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && applyUrl()}
            />
            <button onClick={applyUrl} aria-label="Usar enlace" className="flex size-11 items-center justify-center rounded-xl border border-line-strong hover:bg-surface-2">
              <Link2 className="size-4" />
            </button>
          </div>

          {game.images.length > 0 && (
            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-xs text-zinc-400">
                <Images className="size-3.5" /> O elige una de sus imágenes
              </p>
              <div className="grid grid-cols-4 gap-2">
                {game.images.map((src, i) => (
                  <button
                    key={src.slice(0, 100) + src.length}
                    onClick={() => choose(src)}
                    aria-label={`Usar imagen ${i + 1}`}
                    aria-pressed={game.image_url === src}
                    className={cn(
                      'aspect-square overflow-hidden rounded-xl border-2',
                      game.image_url === src ? 'border-violet-500' : 'border-transparent hover:border-line-strong',
                    )}
                  >
                    <img src={src} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
