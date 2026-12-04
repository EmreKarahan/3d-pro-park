import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Android/iOS shell configuration.
 *
 * - `webDir` is the Vite build output (`npm run build`).
 * - `base: './'` in vite.config.ts keeps asset URLs relative so the WebView
 *   loads them from the app bundle (Capacitor serves `dist/` itself).
 * - `https` scheme: the Android WebView gets a secure origin, which keeps
 *   fetch(), module workers and the Web Audio API in their normal mode.
 */
const config: CapacitorConfig = {
  appId: 'com.emre.parkmaster',
  appName: 'Master Parking',
  webDir: 'dist',
  android: {
    // Recorded horn + GLB models are bundled assets; no network at runtime.
    allowMixedContent: false,
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
