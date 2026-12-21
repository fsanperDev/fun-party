/**
 * E2E de la Parte 3 (reglamento oficial) en la versión GitHub Pages.
 * Genera en Chrome un PDF de 3 páginas y fotos de prueba, y recorre: subir, extraer texto,
 * ver por páginas, persistencia, reglamento en la partida, reemplazar por fotos, eliminar,
 * descarga por enlace (permitida y bloqueada por CORS) y copia de seguridad.
 *
 * Uso: PAGES_URL=http://localhost:8090/fun-party/ node e2e/rulebook.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { chromium } = await import('playwright');
const B = process.env.PAGES_URL ?? 'http://localhost:8090/fun-party/';
const SHOTS = process.env.SHOTS_DIR;
const W = { waitUntil: 'domcontentloaded' };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-rules-'));

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
const ok = (c, m) => {
  if (!c) throw new Error(`✗ ${m}`);
  console.log(`✓ ${m}`);
};

// --- Archivos de prueba ----------------------------------------------------------
const maker = await browser.newPage();
await maker.setContent(`<style>section{page-break-after:always;font:22px sans-serif;padding:40px}</style>
  <section><h1>Reglamento de prueba</h1><p>Página 1. Objetivo: tener la menor puntuación al final.</p></section>
  <section><h2>Preparación</h2><p>Página 2. Reparte doce cartas boca abajo a cada jugador.</p></section>
  <section><h2>Puntuación</h2><p>Página 3. La partida termina cuando alguien llega a 100 puntos.</p></section>`);
const PDF = path.join(TMP, 'reglamento-prueba.pdf');
await maker.pdf({ path: PDF, format: 'A5' });
const IMGS = [];
for (const n of [1, 2]) {
  await maker.setContent(`<body style="margin:0;background:#fff;font:40px sans-serif;padding:40px">Foto página ${n}</body>`);
  const p = path.join(TMP, `pagina-${n}.png`);
  await maker.screenshot({ path: p, clip: { x: 0, y: 0, width: 400, height: 560 } });
  IMGS.push(p);
}
await maker.close();
const pdfBytes = fs.readFileSync(PDF);

const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, acceptDownloads: true, locale: 'es-ES' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_|CORS|Access-Control/.test(m.text()) && errors.push(m.text()));
const shot = async (n) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${n}.png`) });
const idbMeta = (id) =>
  page.evaluate(
    (gid) =>
      new Promise((res) => {
        const r = indexedDB.open('fun-party-rulebooks');
        r.onsuccess = () => {
          const g = r.result.transaction('meta').objectStore('meta').get(gid);
          g.onsuccess = () => res(g.result ?? null);
        };
      }),
    id,
  );

// Webs de editoriales simuladas: una permite la descarga (CORS) y otra no.
await ctx.route('https://editorial-abierta.test/**', (r) =>
  r.fulfill({ status: 200, headers: { 'content-type': 'application/pdf', 'access-control-allow-origin': '*' }, body: pdfBytes }),
);
// Playwright no aplica CORS a respuestas simuladas: el bloqueo se imita cortando la petición,
// que en el navegador produce el mismo TypeError que un rechazo por CORS.
await ctx.route('https://editorial-cerrada.test/**', (r) => r.abort('failed'));

// 1. Subir PDF
await page.goto(`${B}juegos/skyjo`, W);
const section = page.getByRole('region', { name: 'Reglamento' });
await section.getByRole('button', { name: 'Subir PDF o fotos' }).waitFor();
ok(await section.getByText('reglamento oficial de la editorial', { exact: true }).isVisible(), 'Ficha: sección Reglamento vacía con explicación');
await page.getByLabel('Archivo del reglamento').setInputFiles(PDF);
await page.getByText('Reglamento guardado (3 páginas)').waitFor();
ok(await section.getByText('reglamento-prueba.pdf').isVisible(), 'PDF subido: nombre visible');
ok(await section.getByText(/^3 páginas · .* · subido el /).isVisible(), 'Resumen: páginas, tamaño y fecha');
const meta = await idbMeta('skyjo');
ok(meta.text[0].includes('menor puntuación') && meta.text[1].includes('doce cartas') && meta.text[2].includes('100 puntos'), 'Texto extraído página a página con pdf.js');
await shot('reglamento-ficha');

// 2. Visor
await section.getByRole('button', { name: 'Ver' }).click();
const viewer = page.getByRole('dialog', { name: /Reglamento: reglamento-prueba.pdf/ });
await viewer.getByText('de 3').waitFor();
const painted = async () =>
  page.locator('canvas[aria-label^="Página"]').evaluate((c) => {
    if (!c.width || !c.height) return false;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let dark = 0;
    for (let i = 0; i < d.length; i += 16) if (d[i] < 128) dark++;
    return dark > 50;
  });
await page.waitForFunction(() => {
  const c = document.querySelector('canvas[aria-label^="Página"]');
  return c && c.width > 0;
});
await page.waitForTimeout(400);
ok(await painted(), 'Visor: la página 1 se dibuja');
await shot('reglamento-visor');
await viewer.getByRole('button', { name: 'Página siguiente' }).click();
ok((await viewer.getByLabel('Ir a la página').inputValue()) === '2', 'Visor: página siguiente');
await viewer.getByLabel('Ir a la página').fill('3');
await viewer.getByLabel('Ir a la página').press('Enter');
ok(await viewer.getByRole('button', { name: 'Página siguiente' }).isDisabled(), 'Visor: ir a la página 3 (última)');
await page.keyboard.press('ArrowLeft');
ok((await viewer.getByLabel('Ir a la página').inputValue()) === '2', 'Visor: flechas del teclado');
await viewer.getByRole('button', { name: 'Cerrar reglamento' }).click();

// 3. Persiste al recargar
await page.reload(W);
await section.getByText('reglamento-prueba.pdf').waitFor();
ok(true, 'El reglamento sigue guardado tras recargar');

// 4. Reglamento desde la partida (Normas)
await page.goto(`${B}ajustes`, W);
for (const n of ['Ana', 'Luis']) {
  await page.getByRole('button', { name: 'Nuevo jugador' }).click();
  await page.getByLabel('Nombre').fill(n);
  await page.getByRole('button', { name: 'Jugador habitual' }).click();
  await page.getByRole('button', { name: 'Crear jugador' }).click();
  await page.getByText(n, { exact: true }).first().waitFor();
}
await page.goto(`${B}nueva?juego=skyjo`, W);
await page.getByRole('button', { name: 'Habituales' }).click();
await page.getByRole('button', { name: 'Empezar partida' }).click();
await page.waitForURL(/partida/);
await page.getByRole('button', { name: 'Normas' }).click();
await page.getByRole('button', { name: 'Ver reglamento oficial (3 págs.)' }).click();
await page.getByRole('dialog', { name: /Reglamento:/ }).getByText('de 3').waitFor();
ok(true, 'Partida › Normas: «Ver reglamento oficial» abre el visor');
await page.keyboard.press('Escape');

// 5. Reemplazar por fotos
await page.goto(`${B}juegos/skyjo`, W);
await page.getByLabel('Archivo del reglamento').setInputFiles(IMGS);
await page.getByText('Reglamento guardado (2 páginas)').waitFor();
ok(await section.getByText('2 fotos').isVisible() && (await section.getByText('Fotos de las páginas').isVisible()), 'Reemplazar por fotos de las páginas');
await section.getByRole('button', { name: 'Ver' }).click();
await page.getByRole('img', { name: 'Página 1' }).waitFor();
ok(true, 'Visor de fotos');
await page.keyboard.press('Escape');

// 6. Eliminar
await section.getByRole('button', { name: 'Eliminar' }).click();
await page.getByRole('button', { name: 'Eliminar', exact: true }).last().click();
await section.getByRole('button', { name: 'Subir PDF o fotos' }).waitFor();
ok((await idbMeta('skyjo')) === null, 'Eliminar borra el reglamento del dispositivo');

// 7. Enlace oficial: web que lo permite y web que lo bloquea
await section.getByLabel('Enlace al PDF oficial').fill('https://editorial-cerrada.test/reglas.pdf');
await section.getByRole('button', { name: 'Usar enlace' }).click();
await section.getByText('no permite descargar el PDF desde la app').waitFor();
ok(await section.getByRole('link', { name: 'Abrir el enlace' }).getAttribute('href') === 'https://editorial-cerrada.test/reglas.pdf', 'Web que bloquea la descarga: ofrece abrir el enlace');
await shot('reglamento-enlace-bloqueado');
await section.getByLabel('Enlace al PDF oficial').fill('https://editorial-abierta.test/docs/skyjo-rules.pdf');
await section.getByRole('button', { name: 'Usar enlace' }).click();
await page.getByText('Reglamento descargado (3 páginas)').waitFor();
ok(await section.getByText(/descargado el/).isVisible() && (await section.getByRole('link', { name: 'Enlace original' }).isVisible()), 'Web que lo permite: descargado y guardado');

// 8. Copia de seguridad
await page.goto(`${B}ajustes?tab=partidas`, W);
await page.getByText('Copia de seguridad').waitFor();
const exportJson = async () => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar' }).click()]);
  const p = await dl.path();
  return { path: p, data: JSON.parse(fs.readFileSync(p, 'utf8')) };
};
ok(!('rulebooks' in (await exportJson()).data), 'Exportar sin marcar la casilla: sin reglamentos');
await page.getByLabel('Incluir reglamentos (1)').check();
const withRules = await exportJson();
ok(withRules.data.rulebooks?.length === 1 && withRules.data.rulebooks[0].files[0].base64.length > 1000, 'Exportar con la casilla: incluye el reglamento');
const ctx2 = await browser.newContext({ viewport: { width: 430, height: 900 } });
const p2 = await ctx2.newPage();
await p2.goto(`${B}ajustes?tab=partidas`, W);
await p2.getByText('Copia de seguridad').waitFor();
await p2.locator('input[type=file]').setInputFiles(withRules.path);
await p2.getByRole('button', { name: 'Importar' }).last().click();
await p2.getByText('Copia importada (con 1 reglamento)').waitFor();
await p2.goto(`${B}juegos/skyjo`, W);
await p2.getByRole('region', { name: 'Reglamento' }).getByText('skyjo-rules.pdf').waitFor();
ok(true, 'Importar en otro dispositivo restaura el reglamento');

console.log(errors.length ? `Errores de consola:\n${errors.join('\n')}` : 'Sin errores de JavaScript');
await browser.close();
if (errors.length) process.exit(1);
console.log('E2E reglamento OK');
