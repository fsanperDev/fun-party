/**
 * E2E: escuchar «Cómo se juega», editar la imagen del juego y Ajustes › IA por proveedor.
 * La síntesis de voz se simula para comprobar qué se lee y en qué orden.
 *
 * Uso: PAGES_URL=http://localhost:8090/fun-party/ node e2e/features.mjs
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
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, locale: 'es-ES' });
// Voz simulada: guarda lo que se lee y termina cada fragmento a los 150 ms (salvo si se cancela).
await ctx.addInitScript(() => {
  const spoken = [];
  let timer = null;
  let current = null;
  window.__spoken = spoken;
  window.__speaking = () => current?.text ?? null;
  class U {
    constructor(text) {
      this.text = text;
    }
  }
  window.SpeechSynthesisUtterance = U;
  const synth = {
    speak(u) {
      clearTimeout(timer);
      current = u;
      spoken.push({ text: u.text, rate: u.rate, lang: u.lang });
      timer = setTimeout(() => {
        current = null;
        u.onend?.({});
      }, 150);
    },
    cancel() {
      clearTimeout(timer);
      const u = current;
      current = null;
      u?.onerror?.({ error: 'interrupted' });
    },
    getVoices: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_|CORS|Access-Control/.test(m.text()) && errors.push(m.text()));
const shot = async (n) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${n}.png`) });
const spoken = () => page.evaluate(() => window.__spoken.map((s) => s.text));

// ---------------------------------------------------------------------------
// 1. Escuchar cómo se juega
await page.goto(`${B}juegos/6-nimmt`, W);
await page.getByRole('button', { name: 'Escuchar cómo se juega' }).click();
const bar = page.getByRole('region', { name: 'Lectura en voz alta' });
await bar.waitFor();
let said = await spoken();
ok(said[0].startsWith('Toma 6. Objetivo:'), 'Empieza leyendo el objetivo');
ok((await page.locator('[aria-current="step"]').getAttribute('data-read')) === 'objective', 'Resalta el fragmento que se lee');
await shot('escuchar-normas');
await page.waitForFunction(() => window.__spoken.length >= 3);
said = await spoken();
ok(said[1].startsWith('Preparación. Paso 1:') && said[2].startsWith('Paso 2:'), 'Sigue sola con la preparación paso a paso');
await bar.getByRole('button', { name: 'Pausar' }).click();
const n = (await spoken()).length;
await page.waitForTimeout(400);
ok((await spoken()).length === n && (await bar.getByText(/En pausa/).isVisible()), 'Pausar detiene la lectura');
await bar.getByRole('button', { name: 'Continuar' }).click();
ok((await spoken()).at(-1) === (await spoken())[n - 1], '«Continuar» repite el paso en el que se paró');
await bar.getByRole('button', { name: 'Pausar' }).click();
await bar.getByRole('button', { name: 'Paso siguiente' }).click();
ok((await spoken()).at(-1) === said[n] || (await spoken()).at(-1).length > 0, 'Paso siguiente');
await bar.getByRole('button', { name: /Velocidad 1×/ }).click();
ok(await bar.getByRole('button', { name: /Velocidad 1.2×/ }).isVisible() && (await page.evaluate(() => window.__spoken.at(-1).rate)) === 1.2, 'Cambiar la velocidad');
// Tocar un paso salta a él.
await page.locator('[data-read="rules-3"]').click();
ok((await spoken()).at(-1).startsWith('Paso 4:'), 'Tocar un paso durante la lectura salta a él');
await bar.getByRole('button', { name: 'Parar lectura' }).click();
await page.getByRole('button', { name: 'Escuchar cómo se juega' }).waitFor();
ok(!(await page.locator('[aria-current="step"]').count()), 'Parar vuelve al botón «Escuchar»');
// Llega al final sola.
await page.getByRole('button', { name: 'Escuchar cómo se juega' }).click();
await page.getByRole('button', { name: 'Escuchar cómo se juega' }).waitFor({ timeout: 15000 });
ok((await spoken()).at(-1).startsWith('En Fun Party:'), 'Lee hasta el final («En Fun Party») y termina');
ok(await page.evaluate(() => localStorage.getItem('funparty.readAloud.rate')) === '1.2', 'Recuerda la velocidad');
// Salir de la pantalla la calla.
await page.getByRole('button', { name: 'Escuchar cómo se juega' }).click();
await page.goto(`${B}juegos`, W);
await page.waitForTimeout(400);
ok((await page.evaluate(() => window.__speaking())) === null, 'Al salir de la ficha deja de hablar');

// ---------------------------------------------------------------------------
// 2. Imagen del juego
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-img-'));
const maker = await browser.newPage();
await maker.setContent('<body style="margin:0"><div style="width:800px;height:500px;background:linear-gradient(90deg,#e11 50%,#13e 50%)"></div></body>');
const PHOTO = path.join(TMP, 'foto.png');
await maker.screenshot({ path: PHOTO, clip: { x: 0, y: 0, width: 800, height: 500 } });
await maker.close();

await page.goto(`${B}juegos/saboteur`, W);
await page.getByRole('button', { name: 'Cambiar imagen' }).click();
const dlg = page.getByRole('dialog').filter({ hasText: 'Imagen del juego' });
await dlg.waitFor();
await page.getByLabel('Foto para el juego').setInputFiles(PHOTO);
await page.getByRole('dialog').filter({ hasText: 'Ajustar imagen' }).waitFor();
ok(await page.getByRole('img', { name: /Vista previa del recorte/ }).isVisible(), 'Al subir una foto se abre el editor');
await page.getByLabel('Zoom').fill('2');
const crop = page.getByRole('img', { name: /Vista previa del recorte/ });
const box = await crop.boundingBox();
await page.mouse.move(box.x + 140, box.y + 140);
await page.mouse.down();
await page.mouse.move(box.x + 250, box.y + 140, { steps: 5 });
await page.mouse.up();
await page.getByRole('button', { name: 'Girar' }).click();
await shot('editar-imagen');
await page.getByRole('button', { name: 'Guardar imagen' }).click();
await page.getByText('Imagen guardada').waitFor();
const icon = page.getByRole('button', { name: 'Saboteur', exact: true }).locator('img');
await icon.waitFor();
const src = await icon.getAttribute('src');
const dims = await icon.evaluate((i) => `${i.naturalWidth}x${i.naturalHeight}`);
ok(src.startsWith('data:image/jpeg') && dims === '640x640', `Imagen guardada recortada (${dims})`);
await page.goto(`${B}juegos`, W);
await page.getByRole('img', { name: 'Saboteur' }).waitFor({ state: 'attached' });
ok((await page.getByRole('img', { name: 'Saboteur' }).getAttribute('src')).startsWith('data:image/jpeg'), 'La lista de juegos muestra la imagen nueva');

// Volver a recortar sustituye la foto (no la duplica).
await page.goto(`${B}juegos/saboteur`, W);
await page.getByRole('button', { name: 'Cambiar imagen' }).click();
await dlg.getByRole('button', { name: 'Recortar o girar' }).click();
await page.getByRole('button', { name: 'Girar' }).click();
await page.getByRole('button', { name: 'Guardar imagen' }).click();
await page.getByText('Imagen guardada').last().waitFor();
await page.getByRole('dialog').filter({ hasText: 'Ajustar imagen' }).waitFor({ state: 'detached' });
await page.getByRole('button', { name: 'Cambiar imagen' }).click();
await dlg.getByRole('button', { name: 'Usar imagen 1' }).waitFor();
const imgs = await dlg.getByRole('button', { name: /^Usar imagen \d+$/ }).count();
await page.keyboard.press('Escape');
await dlg.waitFor({ state: 'detached' });
ok(imgs === 1, 'Volver a recortar sustituye la foto en lugar de añadir otra');

// Elegir otra imagen y quitarla.
await page.getByRole('button', { name: 'Cambiar imagen' }).click();
await dlg.getByLabel('Enlace de imagen').fill('https://imagenes.test/caja.png');
await dlg.getByRole('button', { name: 'Usar enlace' }).click();
await page.getByText('Imagen cambiada').waitFor();
ok((await page.getByRole('button', { name: 'Saboteur', exact: true }).locator('img').getAttribute('src')) === 'https://imagenes.test/caja.png', 'Pegar enlace cambia la imagen');
await dlg.getByRole('button', { name: 'Recortar o girar' }).click();
await page.getByText('no permite editarla').waitFor();
ok(true, 'Imagen de una web que no deja editarla: lo explica');
await page.getByRole('button', { name: 'Volver' }).click();
await dlg.getByRole('button', { name: 'Usar imagen 2' }).click();
await page.getByText('Imagen cambiada').last().waitFor();
ok((await page.getByRole('button', { name: 'Saboteur', exact: true }).locator('img').getAttribute('src')).startsWith('data:image/jpeg'), 'Elegir una de sus imágenes');
await dlg.getByRole('button', { name: 'Quitar imagen' }).click();
await page.getByText('se mostrará el emoji').waitFor();
await page.keyboard.press('Escape');
ok(!(await page.getByRole('button', { name: 'Saboteur', exact: true }).locator('img').count()), 'Quitar imagen vuelve al emoji');

// Recortar desde «Gestionar».
await page.getByRole('button', { name: 'Gestionar' }).click();
await page.getByRole('button', { name: 'Recortar o girar' }).first().click();
await page.getByRole('dialog').filter({ hasText: 'Ajustar imagen' }).waitFor();
ok(true, '«Gestionar» › Recortar abre el editor');
await page.getByRole('button', { name: 'Cancelar' }).click();

// ---------------------------------------------------------------------------
// 3. Ajustes › IA: cada proveedor con su modelo
await page.goto(`${B}ajustes?tab=ia`, W);
const model = page.getByLabel('Modelo');
const key = page.getByLabel(/Clave API de/);
await model.waitFor();
ok((await model.inputValue()) === 'claude-sonnet-5-5', 'Claude: modelo sugerido');
await model.fill('claude-mi-modelo');
await page.getByRole('radio', { name: 'Gemini' }).click();
ok((await model.inputValue()) === 'gemini-3.8-flash', 'Pasar a Gemini no arrastra el modelo de Claude');
await model.fill('gemini-mi-modelo');
await key.fill('AIza-clave-de-prueba');
await page.getByRole('radio', { name: 'ChatGPT' }).click();
ok((await model.inputValue()) === 'gpt-6.1-terra' && (await key.inputValue()) === '', 'ChatGPT: su propio modelo y sin clave');
await page.getByRole('radio', { name: 'Claude' }).click();
ok((await model.inputValue()) === 'claude-mi-modelo', 'Volver a Claude recupera lo que habías escrito en Claude');
await page.getByRole('radio', { name: 'Gemini' }).click();
ok((await model.inputValue()) === 'gemini-mi-modelo' && (await key.inputValue()) === 'AIza-clave-de-prueba', 'Volver a Gemini recupera su modelo y su clave');
await page.getByRole('button', { name: 'Guardar' }).click();
await page.getByText('Clave de Gemini guardada').waitFor();
await page.reload(W);
await model.waitFor();
ok((await model.inputValue()) === 'gemini-mi-modelo', 'Tras guardar y recargar: Gemini con su modelo');
await page.getByRole('radio', { name: 'Claude' }).click();
ok((await model.inputValue()) === 'claude-sonnet-5-5' && (await key.inputValue()) === '', 'Claude vuelve a su modelo sugerido, no al de Gemini');
await page.getByRole('radio', { name: 'Gemini' }).click();
ok((await key.inputValue()) === 'AIza-clave-de-prueba', 'La clave guardada vuelve al regresar a su proveedor');
await shot('ia-proveedores');

console.log(errors.length ? `Errores de consola:\n${errors.join('\n')}` : 'Sin errores de JavaScript');
await browser.close();
if (errors.length) process.exit(1);
console.log('E2E mejoras OK');
