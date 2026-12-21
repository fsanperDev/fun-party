# Fun Party en la tele (y en Android)

Fun Party tiene una **app Android** que funciona en **Android TV, Google TV, Fire TV, Chromecast con Google TV**, móviles y tablets. Es la misma app que la web, empaquetada con [Capacitor](https://capacitorjs.com): funciona sin conexión y guarda los datos en el propio dispositivo.

En la tele se maneja con el **mando**:

- **Flechas**: mueven el foco (se ve un recuadro morado alrededor del elemento seleccionado).
- **OK**: pulsa el elemento.
- **Atrás**: cierra el panel abierto o vuelve a la pantalla anterior.
- **Micrófono del mando** (si lo tiene): en el botón del micrófono de la app, para dictar puntos o preguntar dudas.
- **Escuchar cómo se juega** y las respuestas de **Preguntar** se leen con la voz del sistema.

## 1. Conseguir la app

Cada vez que se sube un cambio a `main`, el workflow **App Android (TV)** compila la app y la publica en **Releases** con un enlace fijo:

```
https://github.com/<usuario>/<repositorio>/releases/download/app/fun-party.apk
```

También se puede lanzar a mano: **Actions › App Android (TV) › Run workflow**. Si el repositorio es privado, el enlace solo funciona con tu sesión de GitHub iniciada: descárgalo en el ordenador y pásalo a la tele con un pendrive, o haz público el repositorio.

## 2. Instalarla en la tele

1. En la tele, instala **Downloader** (de AFTVnews) desde Google Play o la Appstore de Amazon.
2. Permite que Downloader instale apps:
   - **Google TV / Android TV**: *Ajustes › Sistema › Acerca de* → pulsa 7 veces en *Compilación del SO de Android TV* para activar las opciones de desarrollador; después *Ajustes › Aplicaciones › Seguridad y restricciones › Fuentes desconocidas › Downloader*.
   - **Fire TV**: *Mi Fire TV › Opciones para desarrolladores › Instalar apps desconocidas › Downloader*.
3. Abre Downloader, escribe el enlace del apartado 1 y pulsa **Go**.
4. Pulsa **Instalar**. Fun Party aparece entre tus apps con su banner.

El mismo archivo `fun-party.apk` sirve para móviles y tablets Android (ábrelo desde el navegador del móvil).

**Samsung, LG y otras teles** no instalan apps Android, pero puedes abrir la web (GitHub Pages) en su navegador y manejarla con las flechas del mando; la tecla «Atrás» también funciona.

## 3. Llevar tus datos a la tele

Cada dispositivo guarda sus datos por separado, así que la tele empieza vacía. Para pasar jugadores, juegos y partidas:

1. En el móvil: **Ajustes › Partidas › Copia de seguridad › Exportar** (marca *Incluir reglamentos* si quieres llevarlos).
2. Pasa el archivo `.json` a la tele (por ejemplo con *Send Files to TV* o un pendrive).
3. En la tele: **Ajustes › Partidas › Copia de seguridad › Importar**.

La clave de IA nunca va en la copia: introdúcela en la tele en **Ajustes › IA** (o usa la app del móvil para «Preguntar» y «Generar desde el reglamento»).

## 4. Actualizaciones y firma (opcional, recomendado)

Android solo deja actualizar una app si la nueva versión está **firmada con la misma clave**. Sin configurar nada, el workflow firma cada compilación con una clave temporal distinta: para actualizar habrá que **exportar una copia, desinstalar la app e instalar la nueva**.

Para actualizar sin desinstalar, crea una vez tu clave de firma y guárdala como secretos del repositorio (no se sube nunca al código):

1. En un ordenador con Java o Android Studio:
   ```bash
   keytool -genkeypair -v -keystore fun-party.keystore -alias funparty -keyalg RSA -keysize 2048 -validity 10000
   ```
   Apunta la contraseña que elijas. **Guarda el archivo `fun-party.keystore` en un sitio seguro**: si lo pierdes, tendrás que desinstalar para actualizar.
2. Conviértelo a texto (base64):
   - macOS: `base64 -i fun-party.keystore | pbcopy`
   - Linux: `base64 -w0 fun-party.keystore`
   - Windows (PowerShell): `[Convert]::ToBase64String([IO.File]::ReadAllBytes("fun-party.keystore")) | Set-Clipboard`
3. En GitHub: **Settings › Secrets and variables › Actions › New repository secret** y crea:
   | Secreto | Valor |
   |---|---|
   | `ANDROID_KEYSTORE_BASE64` | el texto del paso 2 |
   | `ANDROID_KEYSTORE_PASSWORD` | la contraseña |
   | `ANDROID_KEY_ALIAS` | `funparty` |
   | `ANDROID_KEY_PASSWORD` | la contraseña (la misma, salvo que pusieras otra para la clave) |
4. Lanza el workflow. La primera vez que pases de la firma temporal a la tuya habrá que desinstalar una última vez; después, cada versión nueva se instala encima conservando los datos.

## 5. Compilarla en tu ordenador (opcional)

Hace falta **Node 24**, **Java 21** y el **SDK de Android** (lo instala Android Studio).

```bash
npm ci
npm run build:android          # web para la app + copia al proyecto client/android
cd client/android
./gradlew assembleRelease      # → app/build/outputs/apk/release/app-release.apk
```

Para probarla con un emulador de Android TV, ábrela en Android Studio (`client/android`) y elige un dispositivo *Television*.

## Detalles técnicos

- Proyecto Android en `client/android` (Capacitor 9). El manifiesto declara `LEANBACK_LAUNCHER`, el banner de TV y que no hace falta pantalla táctil (`android.hardware.touchscreen` y `android.software.leanback` como no obligatorios).
- La web para la app se compila con `VITE_PLATFORM=android` (sin service worker y sin las tarjetas de «Instalar»).
- Voz: el WebView de Android no trae la voz del navegador; `client/src/lib/native.ts` la sustituye por la del sistema (`@capacitor-community/text-to-speech` y `@capacitor-community/speech-recognition`).
- Mando: `client/src/lib/tvNav.ts` (navegación espacial con las flechas; teclas «Atrás» de Android, Samsung y LG).
- Requisitos: Android 8 o superior con el *Android System WebView* actualizado (Google Play lo actualiza solo).
