/**
 * E2E de la TV: la app manejada solo con el mando (flechas, OK y «Atrás») en una pantalla de tele
 * (960×540, como el navegador interno de Android TV a 1080p).
 *
 * Uso: PAGES_URL=http://localhost:8090/fun-party/ node e2e/tv.mjs
 *      ANDROID_URL=http://localhost:8091/ (opcional: la web compilada para la app Android)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { chromium } = await import('playwright');
const B = process.env.PAGES_URL ?? 'http://localhost:8090/fun-party/';
const SHOTS = process.env.SHOTS_DIR;
const W = { waitUntil: 'domcontentloaded' };
const ok = (c, m) => {
  if (!c) throw new Error(`✗ ${m}`);
  console.log(`✓ ${m}`);
};

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, locale: 'es-ES' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errors.push(m.text()));
const shot = async (n) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${n}.png`) });
const focused = () => page.evaluate(() => {
  const el = document.activeElement;
  return el ? (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 60) : '';
});
const press = async (key, times = 1) => {
  for (let i = 0; i < times; i++) {
    await page.keyboard.press(key);
    await page.waitForTimeout(120);
  }
};
/** Pulsa una flecha hasta que el foco esté en el elemento con ese texto. */
async function focusOn(text, key, max = 25) {
  for (let i = 0; i < max; i++) {
    if ((await focused()).includes(text)) return true;
    await press(key);
  }
  return (await focused()).includes(text);
}

// 1. Inicio: las flechas activan el modo mando
await page.goto(B, W);
await page.getByRole('navigation').waitFor();
await press('ArrowDown');
ok(await page.evaluate(() => document.documentElement.classList.contains('kbd-nav')), 'Con la primera flecha aparece el foco del mando');
ok((await focused()).length > 0, `Hay un elemento enfocado («${await focused()}»)`);
await shot('tv-inicio');

// 2. Ir a Juegos con la barra de abajo
ok(await focusOn('Inicio', 'ArrowDown'), 'Flecha abajo llega a la barra de navegación');
ok(await focusOn('Juegos', 'ArrowRight'), 'Flecha derecha recorre la barra');
await press('Enter');
await page.waitForURL(/\/juegos$/);
ok(true, 'OK abre «Juegos»');

// 3. Recorrer las tarjetas y abrir un juego
await press('ArrowUp', 8); // hasta el buscador, arriba del todo
const ficha = await focusOn('Skyjo', 'ArrowDown', 6);
ok(ficha, 'Se llega a la tarjeta de Skyjo con las flechas');
await press('Enter');
await page.waitForURL(/\/juegos\/skyjo$/);
ok(true, 'OK abre la ficha del juego');
await shot('tv-ficha');

// 4. Un panel retiene el foco y «Atrás» lo cierra
await press('ArrowUp', 6);
ok((await focusOn('Jugar', 'ArrowDown', 8)) && (await focusOn('Preguntar', 'ArrowRight', 3)), 'Se llega a «Jugar» y, a su derecha, a «Preguntar»');
await press('Enter');
const panel = page.getByRole('dialog').filter({ hasText: 'Preguntar · Skyjo' });
await panel.waitFor();
await press('ArrowDown', 3);
ok(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), 'Dentro del panel, el foco no se escapa a la página de detrás');
// Escribir con el teclado en pantalla: las flechas mueven el cursor, no el foco.
await panel.getByLabel('Tu pregunta').focus();
await page.keyboard.type('hola');
await press('ArrowLeft');
ok((await focused()) === 'Tu pregunta', 'En un campo de texto, ← mueve el cursor y no el foco');
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 10009, bubbles: true })));
await panel.waitFor({ state: 'detached' });
ok(true, '«Atrás» del mando (Samsung/LG) cierra el panel');
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 461, bubbles: true })));
await page.waitForURL(/\/juegos$/);
ok(true, '«Atrás» del mando vuelve a la pantalla anterior');

// 5. Visor del reglamento: ← → pasan página
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-tv-'));
const maker = await browser.newPage();
await maker.setContent('<style>section{page-break-after:always;font:40px sans-serif;padding:40px}</style><section>Uno</section><section>Dos</section><section>Tres</section>');
const PDF = path.join(TMP, 'r.pdf');
await maker.pdf({ path: PDF, format: 'A5' });
await maker.close();
await page.goto(`${B}juegos/skyjo`, W);
await page.getByLabel('Archivo del reglamento').setInputFiles(PDF);
await page.getByText('Reglamento guardado (3 páginas)').waitFor();
await page.getByRole('region', { name: 'Reglamento' }).getByRole('button', { name: 'Ver' }).focus();
await press('Enter');
const viewer = page.getByRole('dialog', { name: /Reglamento:/ });
await viewer.getByText('de 3').waitFor();
await press('ArrowRight');
ok((await viewer.getByLabel('Ir a la página').inputValue()) === '2', 'En el visor, → pasa de página');
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 10009, bubbles: true })));
await viewer.waitFor({ state: 'detached' });
ok(true, '«Atrás» cierra el visor');

// 6. Ajustes › «Fun Party en la tele»
await page.goto(`${B}ajustes`, W);
await page.getByRole('button', { name: /Fun Party en la tele/ }).click();
const tv = page.getByRole('dialog').filter({ hasText: 'Downloader' });
await tv.waitFor();
ok(await tv.getByText('Samsung, LG y otras teles').isVisible(), 'Ajustes explica cómo instalarla en la tele');
await shot('tv-ajustes');

// 7. La web compilada para la app Android
if (process.env.ANDROID_URL) {
  const p2 = await ctx.newPage();
  const errs2 = [];
  p2.on('pageerror', (e) => errs2.push(e.message));
  await p2.goto(`${process.env.ANDROID_URL}ajustes`, W);
  await p2.getByRole('heading', { name: 'Ajustes' }).waitFor();
  ok(!(await p2.getByRole('button', { name: /Fun Party en la tele/ }).count()) && !(await p2.getByRole('region', { name: 'Instalar la app' }).count()), 'App Android: sin tarjetas de instalar');
  await p2.waitForTimeout(800);
  ok(!(await p2.evaluate(() => navigator.serviceWorker?.controller)), 'App Android: sin service worker');
  await p2.goto(`${process.env.ANDROID_URL}juegos/skyjo`, W);
  await p2.getByText('Preparación').first().waitFor();
  ok(errs2.length === 0, 'App Android: carga sin errores fuera de Capacitor');
}

console.log(errors.length ? `Errores de consola:\n${errors.join('\n')}` : 'Sin errores de JavaScript');
await browser.close();
if (errors.length) process.exit(1);
console.log('E2E TV OK');
