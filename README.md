# Fun Party · Marcador de juegos de cartas

Marcador para jugar a cartas en grupo: lleva las cuentas de **Skyjo, Flip 7, La Cuenta, UNO, Virus!, Skull King…**, avisa de quién está a punto de ganar, celebra al ganador y guarda estadísticas. Se puede manejar **con la voz** («Skyjo, Mariló, menos 3 puntos») o escribiendo los comandos.

Es una reconstrucción funcional, independiente y con código propio de la aplicación *Fun Scorekeeper* publicada en Emergent. El inventario de funcionalidades, cómo se obtuvo y qué partes no se pudieron observar están en [`docs/AUDITORIA.md`](docs/AUDITORIA.md).

<p align="center">
  <img src="docs/screenshots/inicio.png" width="200" alt="Inicio" />
  <img src="docs/screenshots/partida.png" width="200" alt="Partida de La Cuenta" />
  <img src="docs/screenshots/celebracion.png" width="200" alt="Celebración" />
  <img src="docs/screenshots/dashboard.png" width="200" alt="Dashboard" />
</p>

---

## Funcionalidades

| Área | Qué hace |
|---|---|
| **Inicio** | Partidas en curso (ronda, turno y líder), accesos rápidos y ayuda de voz. |
| **Juegos** | Catálogo de 22 juegos con buscador, juegos ocultos y alta de juegos (a mano o con IA opcional). |
| **Ficha de juego** | Objetivo, preparación, normas paso a paso y puntuación, con **Escuchar cómo se juega** (lectura en voz alta paso a paso: pausa, anterior/siguiente, velocidad; también en Normas de la partida). Imagen del juego editable con el lápiz de la portada: subir foto, pegar enlace, elegir de la galería, **recortar, hacer zoom y girar**, o quitarla. Galería, parámetros editables, ocultar y restablecer los valores oficiales. |
| **Nueva partida** | Elegir juego y jugadores (habituales, por nombre o uno nuevo), orden de turno, color único por partida, parejas (sorteo o a mano) y ajuste de la puntuación. |
| **Partida** | Teclado con ± y atajos +N; anotar fuera de turno; Deshacer, Saltar y Ronda completa; corregir o eliminar rondas. También marcador, gráfico de evolución, resumen, normas, avisos de fin, terminar, reabrir, revancha y celebración con confeti y empates. |
| **Tipos de marcador** | Sumar puntos o presupuesto que se gasta. Gana quien tenga más o menos. Fin por objetivo, por nº de rondas, cuando alguien llega a 0 o manual. Se anota todos por ronda o uno por anotación. Hay botón directo de victoria para los juegos que cuentan victorias. |
| **Dashboard** | Totales, podio, gráfico de victorias filtrable por juego, estadísticas por jugador y por juego, y últimas partidas. "Reiniciar" fija desde cuándo se cuenta y se puede deshacer. |
| **Ajustes** | Jugadores (crear, editar, borrar, habituales ordenables), juegos, IA (cada proveedor recuerda su propio modelo y clave mientras cambias de pestaña), guía de voz e historial de partidas. |
| **Voz** | Reconocimiento y síntesis de voz en español (Web Speech API), con entrada de texto alternativa. |

## Arquitectura

```
fun-party/
├─ server/                 API REST + SQLite (Node 20+, Express 5, better-sqlite3, TypeScript)
│  ├─ src/engine/          Motor de puntuación puro (totales, turnos, fin, avisos, ranking)
│  ├─ src/core/            Servicio con todas las operaciones (lo usan la API y el modo local)
│  ├─ src/routes/          games · players · matches · stats
│  ├─ src/lib/             utilidades HTTP, constantes, integraciones opcionales (IA, BGG)
│  ├─ src/seed-games.json  Catálogo oficial de 20 juegos (se carga la primera vez)
│  └─ test/                Tests del motor y de la API (Vitest + Supertest)
├─ client/                 SPA React 19 + Vite + Tailwind v4 + TanStack Query + Motion + Recharts
│  └─ src/{pages,components,hooks,lib}
├─ e2e/run.mjs             Recorrido completo en navegador (Playwright)
├─ e2e/pages.mjs           Prueba de la versión GitHub Pages (modo local)
├─ e2e/ai.mjs              Prueba de la IA con clave propia (proveedores simulados)
├─ scripts/check-secrets.mjs  Falla si alguna clave acaba en la web compilada
├─ .github/workflows/      CI (tests) y publicación en GitHub Pages
└─ docs/AUDITORIA.md       Inventario de la app original y decisiones de reconstrucción
```

- El **servidor** calcula los campos derivados de cada partida: `totals`, `ranking`, `current_player_id`, `current_round`, `round_complete`, `alerts` y `chart`. El cliente solo los pinta, así que la lógica de puntuación está en un único sitio y tiene tests.
- **Persistencia:** SQLite en un solo fichero (`server/data/fun-party.db` por defecto). Se crea solo y no hace falta instalar nada.
- En **producción**, el servidor también sirve el frontend compilado, así que todo funciona desde un único puerto.

## Requisitos

- **Node.js 20 o superior** (probado con 22) y npm 10.
- `better-sqlite3` usa binarios precompilados. Si tu plataforma no los tiene, necesitarás herramientas de compilación (Python 3 y un compilador de C++).

## Instalación y ejecución

```bash
git clone <tu-repo>/fun-party.git
cd fun-party
npm install
```

### Desarrollo (recarga en caliente)

```bash
npm run dev
```

- Web: <http://localhost:5173> (Vite redirige `/api` al servidor)
- API: <http://localhost:8001/api>

### Producción

```bash
npm run build      # compila cliente y servidor
npm start          # sirve web + API en http://localhost:8001
```

### Docker

```bash
docker build -t fun-party .
docker run -p 8001:8001 -v fun-party-data:/app/server/data fun-party
```

### GitHub Pages (sin servidor)

Hay una versión **100 % estática** que se publica sola en GitHub Pages. Ejecuta el mismo núcleo de puntuación (`server/src/core`) dentro del navegador y guarda los datos en **IndexedDB**.

1. Sube el repositorio a GitHub (debe ser **público** para usar Pages gratis).
2. En el repositorio, ve a **Settings → Pages → Build and deployment → Source** y elige **GitHub Actions**.
3. Haz un push a `main` (o pulsa **Run workflow** en *Actions → Deploy to GitHub Pages*).
4. Abre `https://<usuario>.github.io/<repositorio>/`.

Diferencias con la versión con servidor:
- Los datos viven en cada dispositivo. Para pasarlos de uno a otro usa **Ajustes › Partidas › Copia de seguridad** (Exportar / Importar JSON).
- «Importar desde BoardGameGeek» no está disponible, porque necesita un token en un servidor. La IA funciona con tu propia clave (ver más abajo). El resto funciona igual, incluida la voz (Pages sirve con HTTPS).

Para compilarla en local: `VITE_STORAGE=local VITE_BASE=/fun-party/ npm run build -w client`.

### IA con tu propia clave (Claude, Gemini o ChatGPT)

«Crear ficha con IA» y «Completar con IA» funcionan también en GitHub Pages con **tu propia clave**:

1. Consigue una clave de [Claude](https://console.anthropic.com/settings/keys), [Gemini](https://aistudio.google.com/apikey) o [ChatGPT](https://platform.openai.com/api-keys) y pon un **límite de gasto** en la consola del proveedor.
2. En la app, abre **Ajustes › IA**, elige el proveedor, pega la clave, pulsa **Probar clave** y luego **Guardar**. El modelo sugerido se puede cambiar.
3. En **Juegos › Añadir**, escribe el nombre y pulsa **Crear ficha con IA**. En el formulario manual, **Completar con IA** rellena solo los campos vacíos y no cambia lo que ya hayas escrito.

La clave se guarda **solo en ese dispositivo** (en el navegador). No se sube al repositorio ni a la web y no se incluye en la copia de seguridad, así que en cada dispositivo hay que introducirla una vez. Si el servidor tiene `ANTHROPIC_API_KEY`, se usa primero la del servidor.

### Reglamento oficial de cada juego

En la ficha de cada juego, la sección **Reglamento** guarda el reglamento oficial de la editorial para consultarlo durante la partida (**Partida › Normas › Ver reglamento oficial**):

- **Subir PDF o fotos**: un PDF (hasta 30 MB) o fotos de las páginas (hasta 60). Del PDF se extrae el texto página a página; si es un escaneo sin texto, la app lo avisa.
- **Usar enlace**: descarga el PDF desde el enlace oficial (se rellena con «Reglas oficiales» de la ficha). Muchas webs de editoriales no permiten la descarga desde otra web; en ese caso la app ofrece abrir el enlace para descargarlo y subirlo a mano.
- **Ver**, **Reemplazar** y **Eliminar**. El visor pasa páginas con botones, con las flechas del teclado o escribiendo el número.

Usa el reglamento oficial de la editorial: los archivos de «Files» de BoardGameGeek suelen ser traducciones o resúmenes no oficiales.

Los reglamentos se guardan **solo en ese dispositivo** (IndexedDB) y nunca se suben al repositorio ni a la web: su texto pertenece a las editoriales. La copia de seguridad solo los incluye si marcas **Incluir reglamentos** al exportar.

### «Cómo se juega» extraído del reglamento

Con un reglamento guardado y tu clave de IA configurada, pulsa **Generar desde el reglamento** en la sección Reglamento de la ficha:

1. El reglamento se envía **solo a tu proveedor de IA** (Claude, Gemini o ChatGPT): el PDF tal cual, las fotos de las páginas o, si el PDF pasa de 12 MB o de 100 páginas (o el proveedor no lo acepta), su texto página a página.
2. La IA tiene prohibido completar o deducir: solo puede usar lo que dice el reglamento, traducido fielmente al español si está en otro idioma, y cada elemento lleva su **página** y una **cita literal** en el idioma original.
3. La app lo valida: descarta lo que no trae página o cita, busca cada cita en el texto del PDF (corrige la página si aparece en otra) y marca **sin verificar** las que no encuentra. Con fotos o PDF escaneados no se puede comprobar y todo queda «sin verificar».
4. En la **vista previa** aceptas, editas o descartas cada sección (Objetivo, Preparación, Cómo se juega, Puntuación). Las secciones que el reglamento no trata aparecen como «No aparece en el reglamento» y la ficha conserva lo que tenía.

En la ficha y en **Partida › Normas**, cada paso muestra **pág. N** (abre el visor en esa página) y **Ver cita**. Si editas un paso a mano, pierde su referencia.

### Preguntar dudas durante la partida

En la partida (botón **?** de la cabecera) y en la ficha de cada juego, **Preguntar** abre un chat para resolver dudas de las normas, por escrito o con el micrófono. Por voz, desde cualquier pantalla, vale empezar con «pregunta…», «una duda…» o directamente «¿se puede…?»: se abre la partida en curso, se pregunta y la respuesta se lee en voz alta.

- Responde la IA de **tu clave** (Ajustes › IA) usando **solo el reglamento guardado**: de 2 a 4 frases, con la **página** (abre el visor) y la **frase original**, que se comprueba en el PDF (si no aparece, queda «sin verificar»).
- Si el reglamento no lo dice: **«El reglamento no lo aclara»** y, como mucho, la sección más relacionada. Nunca una regla inventada.
- Se envía también el estado de la partida (ronda, turno, puntuaciones) para entender preguntas como «¿cuánto le falta a Ana?».
- **Sin reglamento** guardado, ofrece subirlo y responde con las normas de la ficha indicando «según la ficha del juego, no el reglamento oficial».
- El historial se guarda **en el dispositivo** con cada partida (y con cada juego, si preguntas desde su ficha).

### Fun Party en la tele (app Android)

Hay una **app Android** para **Android TV, Google TV, Fire TV**, móviles y tablets, que se maneja con el mando (flechas, OK y Atrás) y lee las normas y respuestas con la voz del sistema. El workflow **App Android (TV)** la compila y la publica en Releases con un enlace fijo (`…/releases/download/app/fun-party.apk`) para instalarla con la app *Downloader*. En **Ajustes › Fun Party en la tele** están los pasos. Guía completa, firma para actualizar sin desinstalar y compilación en local: [docs/TV.md](docs/TV.md).

Las teles Samsung y LG pueden usar la web en su navegador: también se maneja con las flechas del mando.

### Instalarla como app (PWA)

Fun Party es una PWA: se instala en el móvil o el ordenador y se abre a pantalla completa, con su icono, como una app más.

- **Android (Chrome) y ordenador (Chrome, Edge):** en **Ajustes** aparece la tarjeta **Instala Fun Party** con el botón **Instalar**. También vale el menú del navegador › *Instalar aplicación* / *Añadir a pantalla de inicio*.
- **iPhone y iPad:** abre la web en **Safari**, pulsa **Compartir** › **Añadir a pantalla de inicio**. La tarjeta de Ajustes lo recuerda.

**Sin conexión.** La primera visita deja la app entera guardada en el dispositivo («Lista para usarse sin conexión»). En la versión de GitHub Pages todo funciona sin internet: jugadores, juegos, partidas, normas y estadísticas (están en el propio dispositivo). Las imágenes de los juegos se guardan al verlas por primera vez. Lo único que necesita conexión es la IA («Crear ficha con IA»). En el modo servidor, sin conexión se abre la app pero los datos llegan del servidor, así que hace falta red.

**Actualizaciones.** Cuando publicas una versión nueva, la app muestra «Nueva versión de Fun Party disponible» con el botón **Actualizar**; nunca se recarga sola a mitad de partida. Los datos se conservan. Si la app se queda abierta, busca versiones nuevas cada hora.

Los iconos (`client/public/pwa-*.png`, `maskable-512x512.png`, `apple-touch-icon-180x180.png`) salen de `favicon.svg`; si cambias el logo, vuelve a generarlos con el mismo dibujo.

### Usarlo desde el móvil

Arranca con `npm start` y abre `http://<IP-de-tu-ordenador>:8001` desde el móvil en la misma red. El micrófono del navegador solo funciona en **HTTPS** o en `localhost`, así que para usar la voz en el móvil publica la app tras un proxy con HTTPS (Caddy, Nginx, Cloudflare Tunnel…). La entrada escrita funciona siempre.

## Configuración (variables de entorno)

Copia `.env.example` a `.env` o define las variables en tu sistema. Todas son opcionales.

| Variable | Por defecto | Uso |
|---|---|---|
| `PORT` | `8001` | Puerto del servidor. |
| `DB_FILE` | `server/data/fun-party.db` | Ruta del fichero SQLite. |
| `STATIC_DIR` | `client/dist` | Carpeta del frontend compilado. |
| `ANTHROPIC_API_KEY` | — | Activa «Crear ficha con IA». Sin ella, el botón aparece desactivado y explica el motivo. |
| `AI_MODEL` | `claude-sonnet-5-5` | Modelo usado para generar la ficha. |
| `BGG_API_TOKEN` | — | Activa «Importar desde BoardGameGeek» (la API XML de BGG exige token). |
| `VITE_API_URL` | (mismo origen) | Solo si sirves el frontend en otro dominio que la API. |
| `VITE_STORAGE` | — | `local` = versión sin servidor (GitHub Pages, datos en el navegador). |
| `VITE_BASE` | `/` | Ruta base de la web (en Pages, `/<repositorio>/`; el workflow la pone sola). |
| `VITE_PLATFORM` | — | `android` = web para la app Android/TV (sin service worker). La pone `npm run build:android`. |
| `VITE_GITHUB_REPO` | — | `usuario/repositorio`, para mostrar el enlace de descarga de la app de la tele en Ajustes (lo pone el workflow de Pages). |

El repositorio no incluye ninguna clave ni credencial.

## Tests

```bash
npm test                 # motor + API (servidor) y parser de voz (cliente)
npm run typecheck        # TypeScript estricto en ambos paquetes
```

Recorrido E2E en navegador (opcional; necesita Playwright y Chrome/Chromium):

```bash
npm i -D playwright && npx playwright install chromium
npm run build && DB_FILE=/tmp/e2e.db npm start &   # usa una base de datos vacía
BASE_URL=http://localhost:8001 npm run e2e
```

El recorrido da de alta jugadores y juega partidas de Skyjo, UNO, La Cuenta, Virus! y UNO Team. Usa la voz escrita y el Dashboard, y comprueba los resultados contra la API (38 comprobaciones). Las capturas se guardan en `e2e/screenshots/`.

Para la versión de GitHub Pages (compilada con `VITE_STORAGE=local VITE_BASE=/fun-party/` y servida en `/fun-party/`) hay más recorridos: `e2e/pages.mjs` (general), `e2e/ai.mjs` (IA con clave propia, con el proveedor simulado), `e2e/features.mjs` (escuchar normas, editar imagen y Ajustes › IA), `e2e/rulebook.mjs` (reglamento: subir, ver, enlace y copia), `e2e/howto.mjs` («Cómo se juega» desde el reglamento), `e2e/ask.mjs` (preguntar dudas, también por voz), `e2e/tv.mjs` (manejo con el mando y versión de la app Android) y `e2e/pwa.mjs` (manifiesto, iconos, service worker, uso sin conexión, aviso de actualización e instalación). Se lanzan con `PAGES_URL=http://localhost:8090/fun-party/ node e2e/<archivo>`.

## API

| Método | Ruta | Descripción |
|---|---|---|
| GET/POST | `/api/games` | Listar / crear juego (manual). |
| POST | `/api/games/ai` | Crear ficha con IA (requiere `ANTHROPIC_API_KEY`). |
| GET/PUT/DELETE | `/api/games/:id` | Ver / editar (parámetros, imágenes, ocultar) / borrar (solo juegos creados por ti). |
| POST | `/api/games/:id/reset` | Restablecer valores oficiales. |
| POST | `/api/games/:id/bgg` | Importar imagen de BoardGameGeek (requiere `BGG_API_TOKEN`). |
| GET/POST | `/api/players` | Listar / crear jugador. |
| PUT/DELETE | `/api/players/:id` | Editar / borrar jugador. |
| PUT | `/api/players/order` | Reordenar habituales `{ ids }`. |
| GET/POST | `/api/matches` | Listar / crear partida `{ game_id, players, teams?, settings? }`. |
| GET/DELETE | `/api/matches/:id` | Ver / borrar partida. |
| POST | `/api/matches/:id/scores` | Anotar `{ player_id, value }`. |
| POST | `/api/matches/:id/skip` · `/undo` | Saltar turno · deshacer. |
| POST | `/api/matches/:id/rounds` | Ronda completa `{ entries }`. |
| PUT/DELETE | `/api/matches/:id/rounds/:rid` | Corregir / eliminar ronda. |
| POST | `/api/matches/:id/finish` · `/reopen` · `/rematch` | Terminar · reabrir · revancha. |
| GET | `/api/stats` | Estadísticas del Dashboard. |
| POST | `/api/stats/reset` · `/reset/undo` | Reiniciar · deshacer reinicio. |

## Notas sobre imágenes y marcas

Las fichas de juego enlazan (no copian) las imágenes públicas de BoardGameGeek, igual que la app original. Si una imagen no carga, se muestra el emoji del juego. Los nombres de los juegos y sus normas resumidas pertenecen a sus editoriales.

## Licencia

MIT. Consulta [`LICENSE`](LICENSE).
