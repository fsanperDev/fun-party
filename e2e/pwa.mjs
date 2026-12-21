/**
 * E2E de la PWA (versión GitHub Pages): manifiesto, iconos, service worker, uso sin conexión,
 * aviso de nueva versión e instalación.
 *
 * Uso: PAGES_URL=http://localhost:8090/fun-party/ node e2e/pwa.mjs
 * Para probar el aviso de actualización, REBUILD_CMD debe recompilar la web con otro contenido
 * (p. ej. `VITE_PWA_TEST_MARK=2 npm run build -w client` con las variables de Pages).
 */
import { execSync } from 'node:child_process';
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
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, locale: 'es-ES' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|ERR_/.test(m.text()) && errors.push(m.text()));
const shot = async (n) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${n}.png`) });

// 1. Manifiesto e iconos
await page.goto(B, W);
const href = await page.locator('link[rel="manifest"]').getAttribute('href');
const manifestUrl = new URL(href, B).href;
const manifest = await (await page.request.get(manifestUrl)).json();
ok(manifest.name && manifest.short_name === 'Fun Party' && manifest.display === 'standalone', 'Manifiesto: nombre y pantalla completa');
ok(new URL(manifest.start_url, manifestUrl).href === B && new URL(manifest.scope, manifestUrl).href === B, `Manifiesto: inicio y ámbito en ${new URL(B).pathname}`);
for (const [size, purpose] of [['192x192', 'any'], ['512x512', 'any'], ['512x512', 'maskable']]) {
  const icon = manifest.icons.find((i) => i.sizes === size && i.purpose === purpose);
  const res = icon && (await page.request.get(new URL(icon.src, manifestUrl).href));
  const dims = res && (await page.evaluate(async (u) => {
    const img = new Image();
    img.src = u;
    await img.decode();
    return `${img.naturalWidth}x${img.naturalHeight}`;
  }, new URL(icon.src, manifestUrl).href));
  ok(res?.ok() && dims === size, `Icono ${size} (${purpose}) correcto`);
}
const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
ok((await page.request.get(new URL(apple, B).href)).headers()['content-type']?.includes('png'), 'Icono de iPhone en PNG');
ok(manifest.shortcuts?.some((s) => s.name === 'Nueva partida'), 'Acceso directo «Nueva partida»');

// 2. Service worker
await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker.ready.then(() => true), null, { timeout: 15000 });
await page.evaluate(() => navigator.serviceWorker.ready);
await page.getByText('Lista para usarse sin conexión').waitFor({ timeout: 15000 });
ok(true, 'Service worker instalado: «Lista para usarse sin conexión»');
await page.reload(W);
ok(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), 'El service worker controla la página');

// 3. Datos y uso sin conexión
await page.goto(`${B}ajustes`, W);
await page.getByRole('button', { name: 'Nuevo jugador' }).click();
await page.getByLabel('Nombre').fill('Ana');
await page.getByRole('button', { name: 'Crear jugador' }).click();
await page.getByText('Ana', { exact: true }).first().waitFor();

await ctx.setOffline(true);
for (const route of ['', 'juegos', 'juegos/skyjo', 'dashboard', 'nueva']) {
  await page.goto(`${B}${route}`, W);
  await page.locator('main').waitFor({ timeout: 10000 });
}
ok(await page.getByText('Skyjo').first().isVisible(), 'Sin conexión: se abre cualquier pantalla (incluso entrando por un enlace directo)');
await page.goto(`${B}juegos/skyjo`, W);
await page.getByRole('heading', { name: 'Preparación' }).waitFor();
ok(true, 'Sin conexión: ficha y normas del juego');
await page.goto(`${B}ajustes`, W);
await page.getByRole('button', { name: 'Nuevo jugador' }).click();
await page.getByLabel('Nombre').fill('Luis');
await page.getByRole('button', { name: 'Crear jugador' }).click();
await page.getByText('Luis', { exact: true }).first().waitFor();
ok(await page.getByText('Ana', { exact: true }).first().isVisible(), 'Sin conexión: se leen y guardan datos');
await shot('pwa-sin-conexion');
await ctx.setOffline(false);

// 4. Aviso de nueva versión
if (process.env.REBUILD_CMD) {
  execSync(process.env.REBUILD_CMD, { stdio: 'ignore', shell: '/bin/bash' });
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()));
  const t = page.getByText('Nueva versión de Fun Party disponible');
  await t.waitFor({ timeout: 20000 });
  ok(true, 'Nueva versión: aviso con botón «Actualizar»');
  await page.waitForTimeout(600);
  await shot('pwa-actualizar');
  const before = await page.evaluate(() => performance.timeOrigin);
  await page.getByRole('button', { name: 'Actualizar' }).click();
  await page.waitForFunction((t0) => performance.timeOrigin !== t0, before, { timeout: 15000 }).catch(() => undefined);
  await page.waitForLoadState('domcontentloaded');
  await page.getByText('Luis', { exact: true }).first().waitFor();
  ok(true, '«Actualizar» recarga con la versión nueva y conserva los datos');
}

// 5. Instalación
await page.goto(`${B}ajustes`, W);
await page.evaluate(() => {
  const ev = new Event('beforeinstallprompt');
  window.__installPrompted = false;
  ev.prompt = async () => {
    window.__installPrompted = true;
  };
  ev.userChoice = Promise.resolve({ outcome: 'accepted' });
  window.dispatchEvent(ev);
});
const card = page.getByRole('region', { name: 'Instalar la app' });
await card.waitFor();
await shot('pwa-instalar');
await card.getByRole('button', { name: 'Instalar' }).click();
await page.waitForFunction(() => window.__installPrompted === true);
ok(true, 'Ajustes: «Instalar» abre el diálogo de instalación del navegador');
await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
await card.waitFor({ state: 'detached' });
ok(await page.getByText('Fun Party instalada').isVisible(), 'Tras instalar, la tarjeta desaparece');

const ios = await browser.newContext({
  viewport: { width: 390, height: 844 },
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
});
const pi = await ios.newPage();
await pi.goto(`${B}ajustes`, W);
const iosCard = pi.getByRole('region', { name: 'Instalar la app' });
await iosCard.getByText('Añadir a pantalla de inicio').waitFor();
ok(true, 'iPhone: explica Compartir › Añadir a pantalla de inicio');
await iosCard.getByRole('button', { name: 'Ocultar' }).click();
await pi.reload(W);
await pi.getByRole('heading', { name: 'Ajustes' }).waitFor();
ok(!(await pi.getByRole('region', { name: 'Instalar la app' }).count()), '«Ocultar» la quita para siempre');

console.log(errors.length ? `Errores de consola:\n${errors.join('\n')}` : 'Sin errores de JavaScript');
await browser.close();
if (errors.length) process.exit(1);
console.log('E2E PWA OK');
