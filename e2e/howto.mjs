/**
 * E2E de la Parte 4 («Cómo se juega» extraído del reglamento) en la versión GitHub Pages.
 * El proveedor de IA (Claude) se simula con ctx.route: no se gasta nada.
 *
 * Uso: PAGES_URL=http://localhost:8090/fun-party/ node e2e/howto.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { chromium } = await import('playwright');
const B = process.env.PAGES_URL ?? 'http://localhost:8090/fun-party/';
const SHOTS = process.env.SHOTS_DIR;
const W = { waitUntil: 'domcontentloaded' };
const KEY = 'sk-ant-api03-PRUEBA-NO-REAL-0123456789';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-howto-'));

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
const ok = (c, m) => {
  if (!c) throw new Error(`✗ ${m}`);
  console.log(`✓ ${m}`);
};

// Reglamento de prueba de 3 páginas.
const maker = await browser.newPage();
await maker.setContent(`<style>section{page-break-after:always;font:22px sans-serif;padding:40px}</style>
  <section><h1>Reglamento de prueba</h1><p>Objetivo del juego: tener la menor puntuación posible al final de la partida.</p></section>
  <section><h2>Preparación</h2><p>Cada jugador recibe doce cartas boca abajo, colocadas en tres filas de cuatro.</p></section>
  <section><h2>Desarrollo</h2><p>En su turno, el jugador roba una carta del mazo o de la pila de descartes.</p>
  <p>La partida termina cuando un jugador alcanza o supera los 100 puntos.</p></section>`);
const PDF = path.join(TMP, 'reglamento-prueba.pdf');
await maker.pdf({ path: PDF, format: 'A5' });
await maker.close();

// Respuesta simulada de la IA: verificada, con página equivocada, inventada, sin página y sección vacía.
const EXTRACTION = {
  language: 'es',
  objective: { text: 'Tener la menor puntuación posible al final de la partida.', page: 1, quote: 'tener la menor puntuación posible al final de la partida' },
  setup: [{ text: 'Cada jugador recibe 12 cartas boca abajo en 3 filas de 4.', page: 2, quote: 'Cada jugador recibe doce cartas boca abajo, colocadas en tres filas de cuatro' }],
  rules: [
    { text: 'En tu turno, roba una carta del mazo o de los descartes.', page: 1, quote: 'En su turno, el jugador roba una carta del mazo o de la pila de descartes' },
    { text: 'Empieza el jugador más joven.', page: 3, quote: 'Comienza la partida el jugador más joven' },
    { text: 'Elemento sin página', quote: 'La partida termina cuando un jugador alcanza' },
  ],
  scoring_notes: [],
};
const calls = [];
const keyLeaks = [];

const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, locale: 'es-ES', acceptDownloads: true });
await ctx.addInitScript(
  (k) => localStorage.getItem('funparty.ai.v1') || localStorage.setItem('funparty.ai.v1', JSON.stringify({ provider: 'anthropic', model: 'claude-sonnet-5-5', apiKey: k })),
  KEY,
);
await ctx.route('https://api.anthropic.com/**', async (route) => {
  const req = route.request();
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
  calls.push({ headers: req.headers(), body: req.postDataJSON() });
  await new Promise((r) => setTimeout(r, 600));
  return route.fulfill({
    status: 200,
    headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
    body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(EXTRACTION) }] }),
  });
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errors.push(m.text()));
page.on('request', (r) => {
  const carries = Object.values(r.headers()).some((v) => v.includes(KEY)) || (r.postData() ?? '').includes(KEY);
  if (carries && !r.url().startsWith('https://api.anthropic.com/')) keyLeaks.push(r.url());
});
const shot = async (n) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${n}.png`) });

// 1. Subir el reglamento y generar
await page.goto(`${B}juegos/skyjo`, W);
const section = page.getByRole('region', { name: 'Reglamento' });
await page.getByLabel('Archivo del reglamento').setInputFiles(PDF);
await page.getByText('Reglamento guardado (3 páginas)').waitFor();
const setupBefore = await page.evaluate(() => document.body.innerText.includes('Preparación'));
await section.getByRole('button', { name: 'Generar desde el reglamento' }).click();
ok(await section.getByText('Leyendo el reglamento').isVisible(), 'Generar: muestra «Leyendo el reglamento…»');
const dialog = page.getByRole('dialog').filter({ hasText: 'Revisa lo extraído del reglamento' });
await dialog.waitFor();

const body = calls[0].body;
const doc = body.messages[0].content[0];
ok(doc.type === 'document' && doc.source.media_type === 'application/pdf' && Buffer.from(doc.source.data, 'base64').subarray(0, 5).toString() === '%PDF-', 'Se envía el PDF a Claude como documento');
ok(/ÚNICAMENTE información que aparezca en el reglamento/.test(body.system) && /LITERALMENTE/.test(body.system), 'Instrucciones: solo el reglamento, con cita literal');

// 2. Vista previa
const desc = await dialog.locator('p').first().innerText();
ok(/4 elementos con su página y cita · 1 sin verificar · 1 descartado/.test(desc), `Resumen de la vista previa (${desc})`);
const rulesSec = dialog.getByRole('region', { name: 'Cómo se juega' });
ok((await rulesSec.getByText('sin verificar').count()) === 1, 'La cita inventada queda «sin verificar»');
ok(await rulesSec.getByRole('button', { name: 'Ver página 3 del reglamento' }).first().isVisible(), 'Página corregida a la 3 (donde está la cita)');
ok(await dialog.getByRole('region', { name: 'Puntuación' }).getByText('No aparece en el reglamento').isVisible(), 'Sección vacía: «No aparece en el reglamento»');
await rulesSec.getByRole('button', { name: 'Ver cita' }).first().click();
ok(await rulesSec.getByText('el jugador roba una carta del mazo').isVisible(), 'Cita desplegable');
await shot('howto-vista-previa');

await dialog.getByRole('region', { name: 'Preparación' }).getByRole('button', { name: 'Ver página 2 del reglamento' }).click();
const viewer = page.getByRole('dialog', { name: /Reglamento:/ });
await viewer.getByText('de 3').waitFor();
ok((await viewer.getByLabel('Ir a la página').inputValue()) === '2', '«pág. 2» abre el visor en la página 2');
await viewer.getByRole('button', { name: 'Cerrar reglamento' }).click();

await dialog.getByRole('button', { name: 'Descartar Preparación' }).click();
await rulesSec.getByRole('button', { name: 'Editar' }).click();
await rulesSec.getByLabel('Cómo se juega, elemento 1').fill('En tu turno, roba una carta del mazo o de la pila de descartes.');
await rulesSec.getByRole('button', { name: 'Quitar cómo se juega 2' }).click();
await dialog.getByRole('button', { name: 'Guardar en la ficha (2)' }).click();
await page.getByText('«Cómo se juega» guardado desde el reglamento').waitFor();
await dialog.waitFor({ state: 'detached' });
ok(true, 'Descartar Preparación, editar y quitar un paso, guardar');

// 3. Ficha
await page.getByText('Extraído del reglamento oficial').waitFor();
ok(await page.getByText('En tu turno, roba una carta del mazo o de la pila de descartes.').isVisible(), 'La ficha muestra el paso editado');
ok(!(await page.getByText('Empieza el jugador más joven.').count()), 'El paso quitado no está');
ok(setupBefore && (await page.getByRole('heading', { name: 'Preparación' }).isVisible()), 'La preparación descartada conserva la de antes');
ok((await page.getByText('Cada jugador recibe 12 cartas').count()) === 0, 'La preparación extraída no se ha guardado');
await page.getByRole('button', { name: 'Ver página 3 del reglamento' }).click();
await page.getByRole('dialog', { name: /Reglamento:/ }).getByText('de 3').waitFor();
ok((await page.getByLabel('Ir a la página').inputValue()) === '3', 'En la ficha, «pág. 3» abre el visor en esa página');
await page.getByRole('button', { name: 'Cerrar reglamento' }).click();
await page.getByRole('button', { name: 'Ver cita' }).nth(1).click();
ok(await page.getByText('En su turno, el jugador roba una carta del mazo o de la pila de descartes').isVisible(), 'En la ficha, la cita al desplegar');
await shot('howto-ficha');

await page.reload(W);
await page.getByText('Extraído del reglamento oficial').waitFor();
ok((await page.getByRole('button', { name: /Ver página \d del reglamento/ }).count()) === 2, 'Persiste tras recargar (objetivo y paso con página)');

// 4. Partida › Normas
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
await page.getByRole('button', { name: 'Ver página 1 del reglamento' }).click();
await page.getByRole('dialog', { name: /Reglamento:/ }).getByText('de 3').waitFor();
ok(true, 'Partida › Normas: los pasos enlazan al reglamento');
await page.getByRole('button', { name: 'Cerrar reglamento' }).click();

// 5. Seguridad y copia
ok(keyLeaks.length === 0, 'La clave solo se ha enviado a api.anthropic.com');
await page.goto(`${B}ajustes?tab=partidas`, W);
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar' }).click()]);
const exported = fs.readFileSync(await dl.path(), 'utf8');
ok(!exported.includes(KEY) && !JSON.parse(exported).rulebooks, 'La copia exportada no lleva la clave ni (sin casilla) el reglamento');

// 6. Sin clave
const ctx2 = await browser.newContext({ viewport: { width: 430, height: 900 } });
const p2 = await ctx2.newPage();
await p2.goto(`${B}juegos/skyjo`, W);
await p2.getByLabel('Archivo del reglamento').setInputFiles(PDF);
await p2.getByText('Reglamento guardado (3 páginas)').waitFor();
ok(await p2.getByRole('link', { name: 'Ajustes › IA' }).isVisible(), 'Sin clave: indica configurarla en Ajustes › IA');

console.log(errors.length ? `Errores de consola:\n${errors.join('\n')}` : 'Sin errores de JavaScript');
await browser.close();
if (errors.length) process.exit(1);
console.log('E2E «Cómo se juega» OK');
