/**
 * E2E de la Parte 2 (BoardGameGeek) en la versión GitHub Pages.
 * El intermediario (Cloudflare Worker) se simula con page.route: no hace falta cuenta ni token real.
 * Su lógica real está cubierta por bgg-proxy/test/worker.test.ts.
 *
 * Uso: VITE_STORAGE=local VITE_BASE=/fun-party/ npm run build -w client
 *      (servir client/dist bajo /fun-party/ con 404.html por defecto)
 *      PAGES_URL=http://localhost:8090/fun-party/ node e2e/bgg.mjs
 */
import path from 'node:path';

const { chromium } = await import('playwright');
const B = process.env.PAGES_URL ?? 'http://localhost:8090/fun-party/';
const SHOTS = process.env.SHOTS_DIR;
const W = { waitUntil: 'domcontentloaded' };
const PROXY = 'https://fun-party-bgg.prueba.workers.dev';
const TOKEN = 'bgg-token-PRUEBA-NO-REAL-12345';

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, locale: 'es-ES' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errors.push(m.text()));
const ok = (c, m) => {
  if (!c) throw new Error(`✗ ${m}`);
  console.log(`✓ ${m}`);
};
/** Pulsa un elemento centrándolo antes (la barra inferior fija y los avisos pueden taparlo en el borde). */
const press = async (loc) => {
  await page.locator('[data-sonner-toast]').first().waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  await loc.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await loc.click();
};
const shot = async (n) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${n}.png`) });

// --- Intermediario simulado ------------------------------------------------------
const IMG = 'https://cf.geekdo-images.com/original/img/xyz=/0x0/pic1903816.jpg';
const IMG2 = 'https://cf.geekdo-images.com/original/img/abc=/0x0/pic99.jpg';
const SEARCH = [
  { id: 63268, name: 'Spot it!', year: 2009 },
  { id: 216595, name: 'Dobble Kids', year: 2011 },
];
const THINGS = {
  63268: {
    id: 63268, name: 'Spot it!', year: 2009, publisher: 'Asmodee', publishers: ['Asmodee'], minPlayers: 2, maxPlayers: 8, playingTime: 15,
    categories: ['Party Game'], image: IMG, thumbnail: null, description: 'English description', alternateNames: ['Dobble'],
  },
  13: {
    id: 13, name: 'CATAN', year: 1995, publisher: 'Devir', publishers: ['Devir'], minPlayers: 3, maxPlayers: 4, playingTime: 120,
    categories: ['Negotiation'], image: IMG2, thumbnail: null, description: '', alternateNames: [],
  },
};
let mode = 'ok'; // 'ok' | 'down'
const proxyCalls = [];
const leaks = [];
page.on('request', (r) => {
  const carries = Object.values(r.headers()).some((v) => v.includes(TOKEN)) || r.url().includes(TOKEN) || (r.postData() ?? '').includes(TOKEN);
  if (carries && !r.url().startsWith(`${PROXY}/`)) leaks.push(r.url());
  if (r.url().includes(TOKEN)) leaks.push(`token en URL: ${r.url()}`);
});
const cors = { 'access-control-allow-origin': 'http://localhost:8090', 'access-control-allow-headers': 'x-bgg-token, content-type', vary: 'Origin' };
await ctx.route(`${PROXY}/**`, async (route) => {
  const req = route.request();
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  if (mode === 'down') return route.abort('connectionrefused');
  const url = new URL(req.url());
  const token = req.headers()['x-bgg-token'];
  proxyCalls.push({ path: url.pathname, q: url.search, token });
  const json = (status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (url.pathname === '/health') return json(200, { ok: true, serverToken: false });
  if (token !== TOKEN) return json(401, { error: 'Falta el token de BoardGameGeek. Añádelo en Ajustes › IA y BGG.' });
  if (url.pathname === '/search') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    return json(200, q.startsWith('dob') || q.startsWith('spot') ? SEARCH : []);
  }
  if (url.pathname === '/thing') {
    const t = THINGS[url.searchParams.get('id')];
    return t ? json(200, t) : json(404, { error: 'Ese juego no existe en BoardGameGeek' });
  }
  return json(404, { error: 'Ruta no encontrada' });
});
// Las imágenes de BGG no se descargan de verdad.
await ctx.route('https://cf.geekdo-images.com/**', (route) =>
  route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#8b5cf6"/></svg>' }),
);

// 1. Sin configurar: el formulario manual funciona y no hay sugerencias ni bloque BGG en imágenes
await page.goto(`${B}juegos`, W);
await page.getByRole('button', { name: 'Añadir' }).click();
await page.getByRole('button', { name: 'Prefiero rellenarlo yo' }).click();
await page.getByRole('combobox', { name: 'Nombre del juego' }).fill('Dobble');
await page.waitForTimeout(700);
ok((await page.getByRole('listbox').count()) === 0 && proxyCalls.length === 0, 'Sin intermediario configurado no se consulta BGG');
await page.keyboard.press('Escape');

// 2. Ajustes › IA y BGG
await page.goto(`${B}ajustes?tab=ia`, W);
await page.getByRole('tab', { name: 'IA y BGG' }).waitFor();
await page.getByText('BoardGameGeek', { exact: true }).waitFor();
await page.getByLabel('Dirección del intermediario').fill('http://inseguro.example.com');
await press(page.getByRole('button', { name: 'Guardar' }).last());
await page.getByText('debe empezar por https://').first().waitFor();
ok(true, 'Rechaza direcciones sin https');
await page.getByLabel('Dirección del intermediario').fill(`${PROXY}/`);
await press(page.getByRole('button', { name: 'Probar conexión' }));
await page.getByText('pega tu token de BGG').waitFor();
ok(true, '«Probar conexión» avisa si falta el token');
await page.getByLabel('Token de BGG (opcional)').fill(TOKEN);
ok((await page.getByLabel('Token de BGG (opcional)').getAttribute('type')) === 'password', 'El token se muestra oculto');
await press(page.getByRole('button', { name: 'Probar conexión' }));
await page.getByText('Conectado con tu token').waitFor();
ok(true, '«Probar conexión» OK con el token del dispositivo');
await press(page.getByRole('button', { name: 'Guardar' }).last());
await page.getByText('Configuración de BoardGameGeek guardada').waitFor();
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('funparty.bgg.v1')));
ok(stored.proxyUrl === PROXY && stored.token === TOKEN, 'Guardado solo en este dispositivo (localStorage)');
await shot('bgg-ajustes');

// 3. Autocompletado al crear un juego
await page.goto(`${B}juegos`, W);
await page.getByRole('button', { name: 'Añadir' }).click();
await page.getByRole('button', { name: 'Prefiero rellenarlo yo' }).click();
const name = page.getByRole('combobox', { name: 'Nombre del juego' });
await name.fill('Do');
await page.waitForTimeout(700);
ok((await page.getByRole('listbox').count()) === 0, 'Con menos de 3 letras no busca');
await name.fill('Dobb');
await page.getByRole('listbox', { name: 'Juegos en BoardGameGeek' }).waitFor();
ok((await page.getByRole('option').count()) === 2, 'Sugerencias de BGG al escribir');
ok(await page.getByRole('option').first().getByText('(2009)').isVisible(), 'Sugerencias con «Nombre (año)»');
ok(proxyCalls.filter((c) => c.path === '/search' && /q=Do/i.test(c.q)).length === 1, 'Una sola búsqueda gracias a la espera (debounce)');
await shot('bgg-sugerencias');
await page.getByRole('option').first().getByRole('button').click();
await page.getByText('Datos e imagen de BoardGameGeek añadidos').waitFor();
ok((await name.inputValue()) === 'Spot it!', 'Nombre de BGG');
const dlg = page.getByRole('dialog');
ok((await dlg.locator('label:has-text("Fabricante") + input').inputValue()) === 'Asmodee', 'Editorial rellenada');
ok((await page.getByLabel('Máx. jug.').inputValue()) === '8', 'Jugadores rellenados');
ok((await dlg.locator('label:has-text("Nombres para la voz") + input').inputValue()) === 'Dobble', 'Nombre alternativo como alias de voz');
ok((await dlg.locator('label:has-text("Descripción") + textarea').inputValue()) === '', 'La descripción en inglés de BGG no se copia');
await page.waitForTimeout(600);
ok((await page.getByRole('listbox').count()) === 0, 'Tras elegir, no vuelve a sugerir');
await shot('bgg-formulario');
await page.getByRole('button', { name: 'Crear juego' }).click();
await page.waitForURL(/\/juegos\/(?!$)/);
await page.getByRole('heading', { name: 'Imágenes' }).waitFor();
ok((await page.locator(`img[src="${IMG}"]`).count()) > 0, 'Imagen oficial guardada en la ficha');
const saved = await page.evaluate(
  () =>
    new Promise((resolve) => {
      const r = indexedDB.open('fun-party');
      r.onsuccess = () => {
        const db = r.result;
        const stores = Array.from(db.objectStoreNames);
        const tx = db.transaction(stores, 'readonly');
        const out = [];
        let pending = stores.length;
        for (const s of stores) {
          const q = tx.objectStore(s).getAll();
          q.onsuccess = () => {
            out.push(...q.result.map((v) => (typeof v === 'string' ? JSON.parse(v) : v)));
            if (--pending === 0) resolve(out);
          };
        }
      };
      r.onerror = () => resolve([]);
    }),
);
const flat = JSON.stringify(saved);
ok(flat.includes('"bgg_id":63268') && flat.includes('Party Game'), 'Guarda id de BGG y categoría');
ok(!flat.includes(TOKEN), 'El token no se guarda en los datos de la app (ni en la copia de seguridad)');

// 4. Importar imagen en «Imágenes» con el enlace de BGG
await page.goto(`${B}juegos/skyjo`, W);
await page.getByRole('button', { name: 'Gestionar' }).click();
await page.getByPlaceholder('https://boardgamegeek.com/boardgame/…').fill('https://boardgamegeek.com/boardgame/13/catan');
await page.getByRole('button', { name: 'Importar', exact: true }).click();
await page.getByText('Imágenes importadas').waitFor();
ok((await page.getByRole('dialog').locator(`img[src="${IMG2}"]`).count()) === 1, 'Importar imagen desde un enlace de BGG');
await page.getByPlaceholder('https://boardgamegeek.com/boardgame/…').fill('https://example.com/x');
await page.getByRole('button', { name: 'Importar', exact: true }).click();
await page.getByText('Pega el enlace del juego en boardgamegeek.com').waitFor();
ok(true, 'Enlace no válido: mensaje claro');
await page.keyboard.press('Escape');

// 5. Intermediario caído: aviso discreto y el formulario sigue funcionando
mode = 'down';
await page.goto(`${B}juegos`, W);
await page.getByRole('button', { name: 'Añadir' }).click();
await page.getByRole('button', { name: 'Prefiero rellenarlo yo' }).click();
await page.getByRole('combobox', { name: 'Nombre del juego' }).fill('Juego casero');
await page.getByText('BoardGameGeek no disponible ahora').waitFor();
ok(true, 'Aviso discreto si el intermediario no responde');
await shot('bgg-caido');
await page.getByRole('button', { name: 'Crear juego' }).click();
await page.getByText('Juego creado').waitFor();
ok(true, 'Se puede crear el juego a mano igualmente');

// 6. Seguridad
ok(proxyCalls.every((c) => !c.q.includes('token')), 'El token nunca va en la URL');
ok(leaks.length === 0, `El token solo viaja al intermediario${leaks.length ? `: ${leaks.join(', ')}` : ''}`);
ok(errors.length === 0, `Sin errores de JavaScript${errors.length ? `: ${errors.join(' | ')}` : ''}`);

await browser.close();
console.log('\nE2E BGG: todo OK');
