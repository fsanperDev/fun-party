import type { CapacitorConfig } from '@capacitor/cli';

/**
 * App Android (móvil, tablet, Android TV, Google TV y Fire TV).
 * Empaqueta la versión sin servidor (los datos viven en el dispositivo, como en GitHub Pages).
 * Se compila con `npm run android:build` o con el workflow «App Android (TV)».
 */
const config: CapacitorConfig = {
  appId: 'io.github.funparty.app',
  appName: 'Fun Party',
  webDir: 'dist',
  android: {
    // La app se maneja también con el mando (D-pad); el WebView no debe capturar el foco inicial.
    allowMixedContent: false,
    captureInput: false,
  },
  plugins: {
    SplashScreen: { launchShowDuration: 0 },
  },
};

export default config;
