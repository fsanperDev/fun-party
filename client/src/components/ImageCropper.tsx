import { Loader2, Minus, Plus, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/** Tamaño de la imagen resultante (cuadrada). */
export const CROP_OUTPUT = 640;
const VIEW = 280;

export interface CropState {
  zoom: number;
  /** Desplazamiento del centro de la imagen respecto al centro del recuadro, en px de pantalla. */
  x: number;
  y: number;
  /** Giro en cuartos de vuelta (0–3). */
  turns: number;
}

/** Medidas de la imagen girada y escala mínima para cubrir el recuadro. */
export function cropGeometry(w: number, h: number, turns: number, zoom: number, view = VIEW) {
  const [rw, rh] = turns % 2 ? [h, w] : [w, h];
  const scale = Math.max(view / rw, view / rh) * zoom;
  return { rw, rh, scale, maxX: Math.max(0, (rw * scale - view) / 2), maxY: Math.max(0, (rh * scale - view) / 2) };
}

/** Mantiene la imagen cubriendo todo el recuadro. */
export function clampCrop(s: CropState, w: number, h: number, view = VIEW): CropState {
  const g = cropGeometry(w, h, s.turns, s.zoom, view);
  return { ...s, x: Math.min(g.maxX, Math.max(-g.maxX, s.x)), y: Math.min(g.maxY, Math.max(-g.maxY, s.y)) };
}

function draw(ctx: CanvasRenderingContext2D, img: HTMLImageElement, s: CropState, size: number) {
  const g = cropGeometry(img.naturalWidth, img.naturalHeight, s.turns, s.zoom);
  const f = size / VIEW;
  ctx.save();
  ctx.fillStyle = '#11131d';
  ctx.fillRect(0, 0, size, size);
  ctx.translate(size / 2 + s.x * f, size / 2 + s.y * f);
  ctx.rotate((s.turns * Math.PI) / 2);
  ctx.scale(g.scale * f, g.scale * f);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  ctx.restore();
}

/** Carga una imagen que se pueda leer desde un lienzo (las de otras webs solo si lo permiten). */
export function loadEditableImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 1;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0, 1, 1);
        ctx.getImageData(0, 0, 1, 1); // falla si la web no permite usarla
        resolve(img);
      } catch {
        reject(new Error('blocked'));
      }
    };
    img.onerror = () => reject(new Error('blocked'));
    img.src = src;
  });
}

/** Recorte cuadrado: arrastrar para encuadrar, zoom y giro. */
export function ImageCropper({ src, onCancel, onSave }: { src: string; onCancel: () => void; onSave: (dataUrl: string) => Promise<void> | void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [error, setError] = useState(false);
  const [s, setS] = useState<CropState>({ zoom: 1, x: 0, y: 0, turns: 0 });
  const [saving, setSaving] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; sx: number; sy: number } | null>(null);

  useEffect(() => {
    let alive = true;
    setImg(null);
    setError(false);
    setS({ zoom: 1, x: 0, y: 0, turns: 0 });
    loadEditableImage(src).then(
      (i) => alive && setImg(i),
      () => alive && setError(true),
    );
    return () => {
      alive = false;
    };
  }, [src]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !img) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = c.height = VIEW * dpr;
    draw(c.getContext('2d')!, img, s, VIEW * dpr);
  }, [img, s]);

  const update = (patch: Partial<CropState>) => img && setS((prev) => clampCrop({ ...prev, ...patch }, img.naturalWidth, img.naturalHeight));

  async function save() {
    if (!img) return;
    setSaving(true);
    try {
      const out = document.createElement('canvas');
      out.width = out.height = CROP_OUTPUT;
      draw(out.getContext('2d')!, img, s, CROP_OUTPUT);
      await onSave(out.toDataURL('image/jpeg', 0.88));
    } finally {
      setSaving(false);
    }
  }

  if (error)
    return (
      <div className="space-y-3">
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
          Esta imagen está en otra web que no permite editarla desde la app. Guárdala en tu móvil y súbela con «Subir foto» para poder
          recortarla.
        </p>
        <button onClick={onCancel} className="h-11 w-full rounded-xl border border-line text-sm hover:bg-surface-2">
          Volver
        </button>
      </div>
    );

  return (
    <div className="space-y-3">
      <div className="relative mx-auto overflow-hidden rounded-2xl" style={{ width: VIEW, height: VIEW }}>
        {!img && (
          <div className="absolute inset-0 flex items-center justify-center bg-surface">
            <Loader2 className="size-5 animate-spin text-zinc-400" />
          </div>
        )}
        <canvas
          ref={canvas}
          role="img"
          aria-label="Vista previa del recorte. Arrastra para encuadrar."
          style={{ width: VIEW, height: VIEW, touchAction: 'none' }}
          className="cursor-grab active:cursor-grabbing"
          onPointerDown={(e) => {
            (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
            drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: s.x, sy: s.y };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || d.id !== e.pointerId) return;
            update({ x: d.sx + e.clientX - d.x, y: d.sy + e.clientY - d.y });
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onWheel={(e) => update({ zoom: Math.min(4, Math.max(1, s.zoom - e.deltaY / 500)) })}
        />
        <div className="pointer-events-none absolute inset-0 rounded-2xl ring-2 ring-white/30 ring-inset" />
      </div>
      <div className="flex items-center gap-2">
        <button aria-label="Alejar" onClick={() => update({ zoom: Math.max(1, s.zoom - 0.25) })} className="rounded-lg p-2 hover:bg-surface-2">
          <Minus className="size-4" />
        </button>
        <input
          type="range"
          min={1}
          max={4}
          step={0.01}
          value={s.zoom}
          aria-label="Zoom"
          onChange={(e) => update({ zoom: Number(e.target.value) })}
          className="flex-1 accent-violet-500"
        />
        <button aria-label="Acercar" onClick={() => update({ zoom: Math.min(4, s.zoom + 0.25) })} className="rounded-lg p-2 hover:bg-surface-2">
          <Plus className="size-4" />
        </button>
        <button aria-label="Girar" onClick={() => update({ turns: (s.turns + 1) % 4, x: 0, y: 0 })} className="rounded-lg p-2 hover:bg-surface-2">
          <RotateCw className="size-4" />
        </button>
      </div>
      <div className="flex gap-2">
        <button onClick={onCancel} className="h-11 flex-1 rounded-xl border border-line text-sm hover:bg-surface-2">
          Cancelar
        </button>
        <button
          onClick={save}
          disabled={!img || saving}
          className="h-11 flex-[2] rounded-xl bg-violet-600 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
        >
          Guardar imagen
        </button>
      </div>
    </div>
  );
}
