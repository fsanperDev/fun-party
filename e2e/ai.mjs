/**
 * E2E de la Parte 1 (IA con la clave del usuario) en la versión GitHub Pages.
 * Las APIs de Anthropic, OpenAI y Gemini se simulan con page.route: no se gasta nada.
 *
 * Uso: VITE_STORAGE=local VITE_BASE=/fun-party/ npm run build -w client
 *      (servir client/dist bajo /fun-party/ con 404.html por defecto)
 *      PAGES_URL=http://localhost:8090/fun-party/ node e2e/ai.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = await import('playwright');
const B = process.env.PAGES_URL ?? 'http://localhost:8090/fun-party/';
const SHOTS = process.env.SHOTS_DIR;
const W = { waitUntil: 'domcontentloaded' };
const KEY = 'sk-ant-api03-PRUEBA-NO-REAL-0123456789';

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, acceptDownloads: true, locale: 'es-ES' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errors.push(m.text()));
const ok = (c, m) => {
  if (!c) throw new Error(`✗ ${m}`);
  console.log(`✓ ${m}`);
};
const shot = async (n) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${n}.png`) });

// --- Proveedores simulados ---------------------------------------------------
const keyLeaks = []; // peticiones que llevan la clave a un host que no es el proveedor
page.on('request', (r) => {
  const h = r.headers();
  const carries = Object.values(h).some((v) => v.includes(KEY)) || (r.postData() ?? '').includes(KEY) || r.url().includes(KEY);
  if (carries && !r.url().startsWith('https://api.anthropic.com/')) keyLeaks.push(r.url());
});
const SHEETS = {
  Dobble: {
    name: 'Dobble', emoji: '🎯', category: 'Observación / Reflejos', description: 'Encuentra el símbolo común antes que nadie.',
    manufacturer: 'Asmodee', objective: 'Conseguir más cartas que nadie.', setup: ['Baraja las 55 cartas.'],
    rules: ['Busca el único símbolo que coincide entre dos cartas.', 'Nómbralo en voz alta y llévate la carta.'],
    scoring_notes: ['Cada carta ganada vale 1 punto.'], mode: 'points', win_condition: 'high', end_type: 'rounds',
    target_score: null, rounds_count: 5, start_score_default: 0, entry_mode: 'round', entry_label: 'cartas',
    default_entry: null, alert_margin: 0, min_players: 2, max_players: 8, teams: false, aliases: ['doble', 'dobel'],
  },
  'The Mind': {
    name: 'The Mind', emoji: '🧠', category: 'Cooperativo', description: 'Jugad las cartas en orden sin hablar.',
    manufacturer: 'Nürnberger-Spielkarten', objective: 'OBJETIVO DE LA IA', setup: ['Reparte tantas cartas como el nivel.'],
    rules: ['Jugad las cartas en orden ascendente sin comunicaros.'], scoring_notes: ['Se cuentan los niveles superados.'],
    mode: 'points', win_condition: 'high', end_type: 'manual', target_score: null, rounds_count: null, start_score_default: 0,
    entry_mode: 'free', entry_label: 'niveles', default_entry: 1, alert_margin: 0, min_players: 2, max_players: 4, teams: false,
    aliases: ['de maind', 'the main'],
  },
};
let anthropicMode = 'ok';
const anthropicCalls = [];
await ctx.route('https://api.anthropic.com/**', async (route) => {
  const req = route.request();
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
  anthropicCalls.push({ headers: req.headers(), body: req.postDataJSON() });
  const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
  if (anthropicMode === 'quota') return route.fulfill({ status: 429, headers: cors, body: JSON.stringify({ error: { message: 'Rate limited' } }) });
  const prompt = req.postDataJSON().messages[0].content;
  const name = Object.keys(SHEETS).find((n) => prompt.includes(`"${n}"`));
  await new Promise((r) => setTimeout(r, 600));
  const text = name ? 'Ficha:\n```json\n' + JSON.stringify(SHEETS[name]) + '\n```' : 'OK';
  return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ content: [{ type: 'text', text }] }) });
});
await ctx.route('https://generativelanguage.googleapis.com/**', (route) =>
  route.fulfill({
    status: 400,
    headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
    body: JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.' } }),
  }),
);

// 1. Ajustes › IA vacío
await page.goto(`${B}ajustes?tab=ia`, W);
await page.getByText('solo en este dispositivo').first().waitFor();
ok(!(await page.getByText('Guardada:').count()), 'Ajustes › IA: sin clave al empezar');

// 2. Gemini con clave mala → error claro
await page.getByRole('radio', { name: 'Gemini' }).click();
ok((await page.getByLabel('Modelo').inputValue()) === 'gemini-3.8-flash', 'Gemini sugiere su modelo');
await page.getByLabel(/Clave API de Gemini/).fill('AIza-clave-mala');
await page.getByRole('button', { name: 'Probar clave' }).click();
await page.getByText('La clave de Gemini no es válida').waitFor();
ok(true, 'Probar clave: error traducido («La clave de Gemini no es válida…»)');

// 3. Claude con clave buena → válida y guardada
await page.getByRole('radio', { name: 'Claude' }).click();
ok((await page.getByLabel('Modelo').inputValue()) === 'claude-sonnet-5-5', 'Claude sugiere su modelo');
await page.getByLabel(/Clave API de Claude/).fill(KEY);
await page.getByRole('button', { name: 'Mostrar clave' }).click();
ok((await page.getByLabel(/Clave API de Claude/).getAttribute('type')) === 'text', 'Mostrar/ocultar clave');
await page.getByRole('button', { name: 'Ocultar clave' }).click();
await page.getByRole('button', { name: 'Probar clave' }).click();
await page.getByText('Clave válida').waitFor();
ok(anthropicCalls.at(-1).headers['anthropic-dangerous-direct-browser-access'] === 'true', 'Petición a Claude con cabecera de navegador');
await page.getByRole('button', { name: 'Guardar' }).first().click();
await page.getByText('Guardada:').waitFor();
ok(await page.getByText('••••6789').isVisible(), 'Clave guardada y mostrada enmascarada');
await shot('ia-ajustes');

// 4. Crear ficha con IA
await page.goto(`${B}juegos`, W);
await page.getByRole('button', { name: 'Añadir' }).click();
ok(await page.getByText('Se usará tu clave de Claude guardada en este dispositivo').isVisible(), 'Añadir juego indica que usará la clave del dispositivo');
await page.getByPlaceholder('Ej. Dobble, Coup, The Mind…').fill('Dobble');
await page.getByRole('button', { name: 'Crear ficha con IA' }).click();
await page.waitForURL(/\/juegos\/[0-9a-f-]+$/);
await page.getByText('La IA está preparando las normas').waitFor();
ok(!(await page.getByText('Reintentar').count()), 'Mientras genera no se ofrece reintentar');
await page.getByText('Busca el único símbolo que coincide entre dos cartas.').waitFor();
await page.getByText('Ficha de Dobble lista').waitFor();
ok(await page.getByText('Observación / Reflejos').isVisible(), 'Ficha creada con IA: categoría, normas y puntuación');
ok(await page.getByText('Se juegan 5 rondas. Gana quien tenga MÁS.').isVisible(), 'Configuración del marcador aplicada');
await shot('ia-ficha-dobble');

// 5. Error de cuota y reintento
anthropicMode = 'quota';
await page.goto(`${B}juegos`, W);
await page.getByRole('button', { name: 'Añadir' }).click();
await page.getByPlaceholder('Ej. Dobble, Coup, The Mind…').fill('The Mind');
await page.getByRole('button', { name: 'Crear ficha con IA' }).click();
await page.getByText('La IA no pudo preparar la ficha').waitFor();
ok(await page.getByText(/limitado las peticiones/).first().isVisible(), 'Error de cuota mostrado en la ficha');
anthropicMode = 'ok';
await page.getByRole('button', { name: 'Reintentar con IA' }).click();
await page.getByText('Jugad las cartas en orden ascendente sin comunicaros.').waitFor();
ok(true, 'Reintentar con IA completa la ficha');

// 6. Completar con IA en el formulario manual: no pisa lo escrito
await page.goto(`${B}juegos`, W);
await page.getByRole('button', { name: 'Añadir' }).click();
await page.getByPlaceholder('Ej. Dobble, Coup, The Mind…').fill('The Mind');
await page.getByRole('button', { name: 'Prefiero rellenarlo yo' }).click();
const objective = page.locator('textarea').nth(1);
await objective.fill('Mi propio objetivo');
await page.getByRole('radio', { name: 'Menos puntos' }).click();
await page.getByRole('button', { name: 'Completar con IA' }).click();
await page.getByText('Ficha completada con IA').waitFor();
ok((await objective.inputValue()) === 'Mi propio objetivo', 'Completar con IA no pisa el objetivo escrito');
ok((await page.locator('textarea').nth(3).inputValue()).includes('orden ascendente'), 'Completar con IA rellena las normas vacías');
ok((await page.getByRole('radio', { name: 'Menos puntos' }).getAttribute('aria-checked')) === 'true', 'Respeta «quién gana» elegido a mano');
ok((await page.getByRole('radio', { name: 'Solo uno por anotación' }).getAttribute('aria-checked')) === 'true', 'Aplica la forma de anotar propuesta (no tocada)');
await shot('ia-completar');
await page.keyboard.press('Escape');

// 7. La clave no está en la copia de seguridad
await page.goto(`${B}ajustes?tab=partidas`, W);
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar' }).click()]);
const exported = fs.readFileSync(await dl.path(), 'utf8');
ok(exported.includes('Dobble') && !exported.includes(KEY), 'La copia exportada incluye la ficha pero no la clave');

// 8. Borrar clave → la IA vuelve a pedir configuración
await page.goto(`${B}ajustes?tab=ia`, W);
await page.getByRole('button', { name: 'Borrar clave' }).click();
await page.getByRole('button', { name: 'Borrar', exact: true }).click();
await page.getByText('Clave borrada de este dispositivo').waitFor();
ok(!(await page.evaluate(() => localStorage.getItem('funparty.ai.v1'))), 'Borrar clave la elimina del dispositivo');
await page.goto(`${B}juegos`, W);
await page.getByRole('button', { name: 'Añadir' }).click();
await page.getByPlaceholder('Ej. Dobble, Coup, The Mind…').fill('Coup');
ok(await page.getByRole('button', { name: 'Crear ficha con IA' }).isDisabled(), 'Sin clave: «Crear ficha con IA» desactivado');
ok(await page.getByRole('link', { name: 'Ajustes › IA' }).isVisible(), 'Sin clave: enlace a Ajustes › IA');
await shot('ia-sin-clave');

ok(keyLeaks.length === 0, 'La clave solo se ha enviado a api.anthropic.com');
console.log(errors.length ? `Errores de consola:\n${errors.join('\n')}` : 'Sin errores de JavaScript');
await browser.close();
if (errors.length) process.exit(1);
console.log('E2E IA OK');
