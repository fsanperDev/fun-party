/**
 * E2E de la Parte 5 (preguntar dudas durante la partida) en la versión GitHub Pages.
 * La IA (Claude) y la voz del navegador se simulan: no se gasta nada.
 *
 * Uso: PAGES_URL=http://localhost:8090/fun-party/ node e2e/ask.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { chromium } = await import('playwright');
const B = process.env.PAGES_URL ?? 'http://localhost:8090/fun-party/';
const SHOTS = process.env.SHOTS_DIR;
const W = { waitUntil: 'domcontentloaded' };
const KEY = 'sk-ant-api03-PRUEBA-NO-REAL-ask-0123456789';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-ask-'));
const ok = (c, m) => {
  if (!c) throw new Error(`✗ ${m}`);
  console.log(`✓ ${m}`);
};

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
const maker = await browser.newPage();
await maker.setContent(`<style>section{page-break-after:always;font:22px sans-serif;padding:40px}</style>
  <section><h1>Reglamento de prueba</h1><p>Objetivo del juego: tener la menor puntuación posible al final de la partida.</p></section>
  <section><h2>Preparación</h2><p>Cada jugador recibe doce cartas boca abajo, colocadas en tres filas de cuatro.</p></section>
  <section><h2>Desarrollo</h2><p>En su turno, el jugador roba una carta del mazo o de la pila de descartes.</p>
  <p>La partida termina cuando un jugador alcanza o supera los 100 puntos.</p></section>`);
const PDF = path.join(TMP, 'reglamento.pdf');
await maker.pdf({ path: PDF, format: 'A5' });
await maker.close();

const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, locale: 'es-ES', acceptDownloads: true });
await ctx.addInitScript((k) => {
  if (!localStorage.getItem('funparty.ai.v1'))
    localStorage.setItem('funparty.ai.v1', JSON.stringify({ provider: 'anthropic', model: 'claude-sonnet-5-5', apiKey: k }));
  // Voz simulada: registra lo que se lee.
  window.__spoken = [];
  window.SpeechSynthesisUtterance = class {
    constructor(t) {
      this.text = t;
    }
  };
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    value: { speak: (u) => window.__spoken.push(u.text), cancel() {}, getVoices: () => [], addEventListener() {}, removeEventListener() {} },
  });
}, KEY);

// IA simulada: contesta según la duda.
const calls = [];
await ctx.route('https://api.anthropic.com/**', async (route) => {
  const req = route.request();
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
  const body = req.postDataJSON();
  calls.push(body);
  const prompt = JSON.stringify(body.messages);
  const duda = (prompt.match(/Duda: ([^\\]*)/) ?? [, ''])[1];
  const reply = /descart/i.test(duda)
    ? { found: true, answer: 'Sí. En tu turno robas una carta del mazo o de la pila de descartes.', citations: [{ page: 1, quote: 'En su turno, el jugador roba una carta del mazo o de la pila de descartes' }] }
    : /empat/i.test(duda)
      ? { found: false, answer: 'No lo dice, pero lo normal es repartir la victoria.', citations: [], related: { section: 'Desarrollo', page: 3 } }
      : { found: true, answer: 'Se juega con las normas de la ficha.', citations: [] };
  await new Promise((r) => setTimeout(r, 300));
  return route.fulfill({
    status: 200,
    headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
    body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(reply) }] }),
  });
});
const page = await ctx.newPage();
const errors = [];
const keyLeaks = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errors.push(m.text()));
page.on('request', (r) => {
  const carries = Object.values(r.headers()).some((v) => v.includes(KEY)) || (r.postData() ?? '').includes(KEY);
  if (carries && !r.url().startsWith('https://api.anthropic.com/')) keyLeaks.push(r.url());
});
const shot = async (n) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${n}.png`) });

// Preparación: reglamento de Skyjo, jugadores y partida.
await page.goto(`${B}juegos/skyjo`, W);
await page.getByLabel('Archivo del reglamento').setInputFiles(PDF);
await page.getByText('Reglamento guardado (3 páginas)').waitFor();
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
await page.waitForURL(/partida\/([^/?]+)/);
const matchUrl = page.url();

// 1. Preguntar desde la cabecera de la partida
await page.getByRole('button', { name: 'Preguntar' }).click();
const panel = page.getByRole('dialog').filter({ hasText: 'Preguntar · Skyjo' });
await panel.waitFor();
ok(await panel.getByText(/Respondo solo con el reglamento oficial/).isVisible(), 'Con reglamento: avisa de que responde solo con él');
await panel.getByLabel('Tu pregunta').fill('¿Se puede robar del descarte?');
await panel.getByRole('button', { name: 'Enviar pregunta' }).click();
const answer1 = panel.getByRole('article', { name: 'Respuesta' }).first();
await answer1.getByText('Sí. En tu turno robas una carta').waitFor();
ok(await answer1.getByRole('button', { name: 'Ver página 3 del reglamento' }).isVisible(), 'Respuesta con la página (corregida a la 3, donde está la frase)');
ok(!(await answer1.getByText('sin verificar').count()), 'La cita está en el PDF: verificada');
await answer1.getByRole('button', { name: 'Ver cita' }).click();
ok(await answer1.getByText('roba una carta del mazo o de la pila de descartes').isVisible(), 'Muestra la frase original');
const body = calls[0];
ok(/ÚNICAMENTE el reglamento adjunto/.test(body.system) && body.system.includes('El reglamento no lo aclara.'), 'Instrucciones: solo el reglamento y «El reglamento no lo aclara»');
ok(JSON.stringify(body.messages).includes('=== Página 3 ===') && JSON.stringify(body.messages).includes('Puntuaciones: Ana: 0, Luis: 0'), 'Envía el reglamento por páginas y el estado de la partida');
await answer1.getByRole('button', { name: 'Ver página 3 del reglamento' }).click();
const viewer = page.getByRole('dialog', { name: /Reglamento:/ });
await viewer.getByText('de 3').waitFor();
ok((await viewer.getByLabel('Ir a la página').inputValue()) === '3', '«pág. 3» abre el reglamento en esa página');
await viewer.getByRole('button', { name: 'Cerrar reglamento' }).click();

// 2. Algo que el reglamento no dice
await panel.getByLabel('Tu pregunta').fill('¿Qué pasa si empatamos?');
await panel.getByLabel('Tu pregunta').press('Enter');
await panel.getByText('El reglamento no lo aclara. Lo más relacionado está en «Desarrollo», página 3.').waitFor();
ok(!(await panel.getByText('lo normal es repartir').count()), 'No está en el reglamento: «El reglamento no lo aclara» y nada inventado');
await shot('preguntar-partida');

// 3. El historial se guarda con la partida
await page.reload(W);
await page.getByRole('button', { name: 'Preguntar' }).click();
await panel.getByText('¿Qué pasa si empatamos?').waitFor();
ok((await panel.getByRole('article', { name: 'Respuesta' }).count()) === 2, 'El historial de la partida se conserva al recargar');
await page.keyboard.press('Escape');

// 4. Por voz desde otra pantalla: abre la partida, pregunta y lee la respuesta
await page.goto(B, W);
await page.getByRole('button', { name: 'Comando de voz' }).first().click();
await page.getByLabel('Escribe un comando').fill('Una duda, ¿se puede coger del descarte?');
await page.getByRole('button', { name: 'Enviar' }).click();
await page.waitForURL((u) => u.href.startsWith(matchUrl.split('?')[0]));
await panel.waitFor();
await panel.getByText('¿se puede coger del descarte?').waitFor();
await page.waitForFunction(() => window.__spoken.some((t) => t.includes('robas una carta')));
const spoken = await page.evaluate(() => window.__spoken.at(-1));
ok(spoken.includes('Página 3 del reglamento'), `Por voz: abre la partida, pregunta y lee la respuesta («${spoken.slice(0, 50)}…»)`);

// 5. Juego sin reglamento: responde con la ficha y lo avisa
await page.goto(`${B}juegos/uno`, W);
await page.getByRole('button', { name: 'Preguntar' }).click();
const panelUno = page.getByRole('dialog').filter({ hasText: 'Preguntar · UNO' });
ok(await panelUno.getByText(/No hay reglamento guardado/).isVisible(), 'Sin reglamento: ofrece subirlo');
await panelUno.getByLabel('Tu pregunta').fill('¿Cuántas cartas se reparten?');
await panelUno.getByRole('button', { name: 'Enviar pregunta' }).click();
await panelUno.getByText('Según la ficha del juego, no el reglamento oficial.').waitFor();
ok(JSON.stringify(calls.at(-1).messages).includes('Normas de la ficha del juego «UNO»'), 'Sin reglamento: responde con las normas de la ficha, indicándolo');
await shot('preguntar-sin-reglamento');

// 6. Seguridad
ok(keyLeaks.length === 0, 'La clave solo se ha enviado a api.anthropic.com');
await page.goto(`${B}ajustes?tab=partidas`, W);
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar' }).click()]);
const exported = fs.readFileSync(await dl.path(), 'utf8');
ok(!exported.includes(KEY) && !JSON.parse(exported).rulebooks, 'La copia exportada no lleva la clave ni (sin casilla) el reglamento');

console.log(errors.length ? `Errores de consola:\n${errors.join('\n')}` : 'Sin errores de JavaScript');
await browser.close();
if (errors.length) process.exit(1);
console.log('E2E preguntar OK');
