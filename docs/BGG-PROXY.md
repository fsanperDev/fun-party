# Intermediario de BoardGameGeek (`bgg-proxy`)

La web de Fun Party en GitHub Pages no puede preguntar directamente a BoardGameGeek:

- La XML API de BGG **exige un token** (desde finales de 2025).
- BGG **no permite peticiones desde páginas web** (no envía cabeceras CORS).

`bgg-proxy/` es un Cloudflare Worker de unas 150 líneas que hace de puente: recibe la búsqueda de la web, la pide a BGG con el token y devuelve JSON. No guarda datos ni registra el token. El plan gratuito de Cloudflare (100 000 peticiones al día) sobra para uso personal.

## 1. Pedir el token de BGG

1. Inicia sesión en [boardgamegeek.com](https://boardgamegeek.com) (cuenta gratuita).
2. Ve a [boardgamegeek.com/applications](https://boardgamegeek.com/applications) y registra una aplicación (uso no comercial, p. ej. «Fun Party, marcador personal»).
3. Cuando la aprueben, crea un **token** y cópialo. No lo pegues en el repositorio.

## 2. Publicar el intermediario en Cloudflare

Necesitas una cuenta gratuita en [dash.cloudflare.com](https://dash.cloudflare.com/sign-up) y Node 20+ en tu ordenador.

```bash
cd bgg-proxy
npx wrangler login          # abre el navegador para autorizar
npx wrangler deploy         # publica el Worker
```

Al terminar muestra la dirección, algo como `https://fun-party-bgg.<tu-usuario>.workers.dev`.

**Orígenes permitidos:** en `bgg-proxy/wrangler.toml`, `ALLOWED_ORIGINS` debe incluir la dirección de tu web (por defecto `https://fsanperdev.github.io`). Si tu usuario de GitHub es otro, cámbialo y vuelve a publicar.

## 3. Dónde poner el token (elige una opción)

**A. En el intermediario (recomendado si lo usa más gente o varios móviles):**

```bash
cd bgg-proxy
npx wrangler secret put BGG_API_TOKEN   # pega el token cuando lo pida
```

Así nadie tiene que configurar nada en la app.

**B. En cada dispositivo:** en la app, **Ajustes › IA y BGG › Token de BGG**. El token se guarda solo en ese navegador y solo se envía al intermediario (cabecera `X-BGG-Token`). Si el intermediario tiene su propio token (opción A), se usa ese.

## 4. Decirle a la web dónde está el intermediario

Una de las dos:

- **Para todos (recomendado):** en GitHub, *Settings › Secrets and variables › Actions › Variables › New repository variable*: nombre `BGG_PROXY_URL`, valor la dirección del paso 2. Vuelve a ejecutar el workflow *Deploy to GitHub Pages* (o haz un push).
- **Solo en un dispositivo:** en la app, **Ajustes › IA y BGG › Dirección del intermediario**.

Pulsa **Probar conexión** en Ajustes para comprobarlo.

## Probarlo en local sin cuenta

```bash
cd bgg-proxy
npx wrangler dev            # http://127.0.0.1:8787
curl http://127.0.0.1:8787/health
```

Los tests (`npm test -w bgg-proxy`) simulan BGG y no necesitan token ni cuenta.

## Endpoints

| Método | Ruta | Respuesta |
|---|---|---|
| GET | `/health` | `{ ok, serverToken }` (si el Worker tiene token propio). |
| GET | `/search?q=texto` | `[{ id, name, year }]` (máx. 10). |
| GET | `/thing?id=123` | Editorial, jugadores, duración, categorías, imagen, descripción (inglés), nombres alternativos. |

Errores: 401 sin token o token rechazado, 403 origen no permitido, 429 demasiadas peticiones, 502 BGG no responde. Las respuestas de BGG se guardan 24 h en la caché de Cloudflare.
