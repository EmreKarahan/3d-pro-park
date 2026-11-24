import { GameEngine } from './core/GameEngine';
import { APP_CONFIG } from './config/appConfig';
import { KeyboardInputAdapter } from './input/KeyboardInputAdapter';

/**
 * Phase 6 boot: JSON map + prefab content + the player vehicle from
 * `VehicleFactory` (primitive stand-in until the GLB ships), with physics,
 * collision and the parking objective running on the fixed 1/60 s step.
 *
 * Keyboard input is wired for desktop/debug; touch controls land with the UI
 * phase (the adapter already exists and only needs `engine.inputManager`).
 */
const DEFAULT_LEVEL_ID = 'level_001';

function boot(): void {
  const container = document.getElementById('game-container');
  const statusEl = document.getElementById('boot-status');

  if (!container) {
    console.error('[boot] #game-container is missing');
    if (statusEl) statusEl.textContent = 'Hata: sahne kapsayıcısı bulunamadı';
    return;
  }

  const engine = new GameEngine({
    container,
    maxPixelRatio: APP_CONFIG.MAX_PIXEL_RATIO,
    antialias: false,
    shadows: false,
    autoStart: true,
  });

  const keyboard = new KeyboardInputAdapter();
  engine.inputManager.addAdapter(keyboard);

  engine.events.on('level:loaded', ({ levelId }) => {
    console.info(`[boot] level "${levelId}" loaded`, { colliders: engine.colliders.length });
  });

  engine.events.on('level:completed', (payload) => {
    console.info('[boot] level completed', payload);
    if (statusEl) {
      statusEl.textContent = `Park tamam! ${payload.stars} yıldız · ${(payload.timeMs / 1000).toFixed(1)}s`;
    }
  });

  engine.events.on('level:load-failed', ({ levelId, message }) => {
    console.error(`[boot] level "${levelId}" failed: ${message}`);
    if (statusEl) statusEl.textContent = 'Sahne yüklenemedi';
  });

  void engine.loadLevel(DEFAULT_LEVEL_ID);

  // Release the GL context when the page is discarded (iOS/Android webview).
  window.addEventListener(
    'pagehide',
    () => {
      keyboard.dispose();
      engine.dispose();
    },
    { once: true },
  );

  // Debug handle for the browser console during development.
  (globalThis as { __parkEngine?: GameEngine }).__parkEngine = engine;
}

boot();
