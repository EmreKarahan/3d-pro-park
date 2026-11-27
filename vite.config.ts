import { defineConfig } from 'vite';

/**
 * Relative base is required for Capacitor WebView builds
 * (assets are served from the app bundle, not from a web server root).
 */
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 1600,
  },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    watch: {
      // Verification scripts/screenshots/docs are not app sources; watching
      // them can reload the dev server mid-run (or crash the watcher on Windows).
      ignored: ['**/tools/**', '**/docs/**', '**/*.png', '**/*.md'],
    },
  },
  preview: {
    host: true,
    port: 4173,
    strictPort: true,
  },
});
