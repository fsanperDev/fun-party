import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * GitHub Pages no conoce las rutas de la SPA: al recargar /partida/... sirve 404.html.
 * Copiamos index.html como 404.html para que la app arranque igualmente.
 */
const spaFallback = (): Plugin => ({
  name: 'spa-404-fallback',
  apply: 'build',
  closeBundle() {
    const dist = path.resolve(__dirname, 'dist');
    if (fs.existsSync(path.join(dist, 'index.html'))) fs.copyFileSync(path.join(dist, 'index.html'), path.join(dist, '404.html'));
  },
});

const API_URL = process.env.VITE_API_PROXY || 'http://localhost:8001';

export default defineConfig({
  // En GitHub Pages la web vive en /<nombre-del-repo>/ (VITE_BASE lo define el workflow).
  base: process.env.VITE_BASE || '/',
  plugins: [
    react(),
    tailwindcss(),
    spaFallback(),
    // PWA: instalable y usable sin conexión. El service worker precarga la app entera;
    // las actualizaciones se avisan con un mensaje («Actualizar») en lugar de aplicarse a mitad de partida.
    VitePWA({
      // En la app Android (Capacitor) no hace falta service worker.
      disable: process.env.VITE_PLATFORM === 'android',
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: './',
        name: 'Fun Party · Marcador de juegos de cartas',
        short_name: 'Fun Party',
        description: 'Marcador de juegos de cartas con comandos de voz, estadísticas y jugadores personalizados.',
        lang: 'es',
        dir: 'ltr',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#090A10',
        theme_color: '#090A10',
        categories: ['games', 'entertainment', 'utilities'],
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
        shortcuts: [
          { name: 'Nueva partida', short_name: 'Nueva', url: './nueva', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
          { name: 'Juegos', url: './juegos', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        // Solo las fuentes con alfabeto latino se precargan; el resto se guarda al usarse.
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}', 'assets/*latin*.woff2'],
        navigateFallback: 'index.html',
        // En modo servidor, la API nunca la responde el service worker.
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        runtimeCaching: [
          {
            // Imágenes de los juegos (BGG u otras webs): disponibles también sin conexión.
            urlPattern: ({ request, sameOrigin }) => request.destination === 'image' && !sameOrigin,
            handler: 'CacheFirst',
            options: {
              cacheName: 'imagenes-juegos',
              expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: ({ request, sameOrigin }) => request.destination === 'font' && sameOrigin,
            handler: 'CacheFirst',
            options: { cacheName: 'fuentes', expiration: { maxEntries: 30 } },
          },
        ],
      },
    }),
  ],
  // pdf.js: su worker se compila como módulo ES.
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query'],
          charts: ['recharts'],
          motion: ['motion'],
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
    proxy: { '/api': { target: API_URL, changeOrigin: true } },
  },
  preview: {
    port: 4173,
    proxy: { '/api': { target: API_URL, changeOrigin: true } },
  },
});
