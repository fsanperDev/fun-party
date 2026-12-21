/**
 * Navegación con mando (D-pad) o flechas del teclado: Android TV, Google TV, Fire TV y los
 * navegadores de las teles (Samsung, LG). Las flechas mueven el foco al elemento más cercano en
 * esa dirección; Intro/OK lo pulsa. En cuanto se usa una flecha, se muestra un foco bien visible
 * (clase `kbd-nav`); al tocar la pantalla o usar el ratón, desaparece.
 */

type Dir = 'up' | 'down' | 'left' | 'right';
const KEYS: Record<string, Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
/** Teclas «Atrás» de los mandos de Samsung (Tizen) y LG (webOS). */
const BACK_KEYCODES = new Set([10009, 461]);

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Puntuación de un candidato desde `from` en una dirección (menor = mejor); null si no está en
 * esa dirección. Pesa la distancia en la dirección y, el doble, el desvío lateral.
 */
export function directionScore(from: Rect, to: Rect, dir: Dir): number | null {
  const fcx = (from.left + from.right) / 2;
  const fcy = (from.top + from.bottom) / 2;
  const tcx = (to.left + to.right) / 2;
  const tcy = (to.top + to.bottom) / 2;
  let main: number;
  let cross: number;
  if (dir === 'right' || dir === 'left') {
    main = dir === 'right' ? to.left - from.right : from.left - to.right;
    if ((dir === 'right' ? tcx - fcx : fcx - tcx) <= 1) return null;
    const overlap = Math.min(from.bottom, to.bottom) - Math.max(from.top, to.top);
    cross = overlap > 0 ? 0 : Math.abs(tcy - fcy);
  } else {
    main = dir === 'down' ? to.top - from.bottom : from.top - to.bottom;
    if ((dir === 'down' ? tcy - fcy : fcy - tcy) <= 1) return null;
    const overlap = Math.min(from.right, to.right) - Math.max(from.left, to.left);
    cross = overlap > 0 ? 0 : Math.abs(tcx - fcx);
  }
  return Math.max(0, main) + cross * 2;
}

/** De una lista de rectángulos, el índice del mejor en esa dirección (o -1). */
export function pickNext(from: Rect, candidates: Rect[], dir: Dir): number {
  let best = -1;
  let bestScore = Infinity;
  candidates.forEach((r, i) => {
    const s = directionScore(from, r, dir);
    if (s !== null && s < bestScore) {
      bestScore = s;
      best = i;
    }
  });
  return best;
}

const visible = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const st = getComputedStyle(el);
  // Los avisos emergentes desaparecen solos: no se navega a ellos (el foco se perdería).
  return st.visibility !== 'hidden' && st.display !== 'none' && !el.closest('[aria-hidden="true"], [inert], [data-sonner-toaster]');
};

/** Último sitio con foco: si el elemento desaparece, se sigue desde ahí y no desde el principio. */
let lastRect: Rect | null = null;

/** Zona activa: el último diálogo modal abierto o, si no hay, toda la página. */
function scope(): ParentNode {
  const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
  return dialogs[dialogs.length - 1] ?? document;
}

/** ¿La flecha la necesita el propio campo (mover el cursor, cambiar un valor)? */
function fieldUsesKey(el: Element | null, dir: Dir) {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLSelectElement) return dir === 'up' || dir === 'down';
  if (el instanceof HTMLInputElement) {
    if (el.type === 'range') return dir === 'left' || dir === 'right';
    if (['text', 'search', 'email', 'url', 'tel', 'password', 'number'].includes(el.type)) {
      if (dir === 'up' || dir === 'down') return false;
      const len = el.value.length;
      const at = el.selectionStart ?? 0;
      // Se sale del campo solo con el cursor en el borde.
      return dir === 'left' ? at > 0 : at < len;
    }
  }
  return (el as HTMLElement).isContentEditable;
}

function scrollableParent(el: Element | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const st = getComputedStyle(p);
    if (/(auto|scroll)/.test(st.overflowY) && p.scrollHeight > p.clientHeight + 4) return p;
  }
  return null;
}

export function moveFocus(dir: Dir): boolean {
  const root = scope();
  const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible);
  if (!items.length) return false;
  const active = document.activeElement as HTMLElement | null;
  const inScope = active && active !== document.body && (root === document || (root as HTMLElement).contains(active));
  if (!inScope && lastRect && root === document) {
    const i = pickNext(lastRect, items.map((el) => el.getBoundingClientRect()), dir);
    const next = items[i] ?? items.find((el) => el.getBoundingClientRect().top >= 0) ?? items[0];
    next.focus({ preventScroll: true });
    next.scrollIntoView?.({ block: 'nearest' });
    return true;
  }
  if (!inScope) {
    // Primer elemento visible en pantalla.
    const first = items.find((el) => el.getBoundingClientRect().top >= 0) ?? items[0];
    first.focus();
    first.scrollIntoView?.({ block: 'nearest' });
    return true;
  }
  const others = items.filter((el) => el !== active);
  const i = pickNext(active.getBoundingClientRect(), others.map((el) => el.getBoundingClientRect()), dir);
  if (i >= 0) {
    const next = others[i];
    next.focus({ preventScroll: true });
    next.scrollIntoView?.({ block: dir === 'up' || dir === 'down' ? 'center' : 'nearest', inline: 'nearest', behavior: 'smooth' });
    return true;
  }
  // Nada más en esa dirección: desplaza el contenido para poder leer lo que no se puede enfocar.
  if (dir === 'up' || dir === 'down') {
    const box = scrollableParent(active) ?? document.scrollingElement;
    if (box) box.scrollBy({ top: (dir === 'down' ? 1 : -1) * box.clientHeight * 0.4, behavior: 'smooth' });
    return true;
  }
  return false;
}

/** «Atrás»: cierra el panel abierto o vuelve a la pantalla anterior. Devuelve false si no hay adónde. */
export function goBack(): boolean {
  if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return true;
  }
  const base = (import.meta.env.BASE_URL ?? '/').replace(/\/$/, '');
  if (location.pathname !== `${base}/` && location.pathname !== base && history.length > 1) {
    history.back();
    return true;
  }
  return false;
}

let started = false;
export function startTvNavigation() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const root = document.documentElement;
  window.addEventListener(
    'keydown',
    (e) => {
      if (BACK_KEYCODES.has(e.keyCode)) {
        if (goBack()) e.preventDefault();
        return;
      }
      const dir = KEYS[e.key];
      if (!dir || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (fieldUsesKey(document.activeElement, dir)) return;
      // Los paneles que usan ← → (p. ej. el visor del reglamento para pasar página) las gestionan ellos.
      const top = scope();
      if ((dir === 'left' || dir === 'right') && top instanceof HTMLElement && top.dataset.arrows === 'own') return;
      root.classList.add('kbd-nav');
      if (moveFocus(dir)) e.preventDefault();
    },
    { capture: false },
  );
  // Intro también «pulsa» elementos que solo tienen onClick (p. ej. pasos durante la lectura).
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && root.classList.contains('kbd-nav')) {
      const el = document.activeElement as HTMLElement | null;
      if (el && el.getAttribute('role') === 'button' && !(el instanceof HTMLButtonElement)) el.click();
    }
  });
  document.addEventListener('focusin', (e) => {
    const el = e.target as HTMLElement;
    if (el && el !== document.body && !el.closest('[data-sonner-toaster]')) {
      const r = el.getBoundingClientRect();
      lastRect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
  });
  const pointer = () => root.classList.remove('kbd-nav');
  window.addEventListener('pointerdown', pointer, { passive: true });
  window.addEventListener('mousemove', pointer, { passive: true });
}
