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
      // Verification scripts and their screenshots are not app sources; watching
      // them can crash the dev server's file watcher on Windows.
      ignored: ['**/tools/**', '**/*.png'],
    },
  },
  preview: {
    host: true,
    port: 4173,
    strictPort: true,
  },
});
