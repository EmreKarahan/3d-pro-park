import { GameEngine } from './core/GameEngine';
import { APP_CONFIG } from './config/appConfig';

/**
 * Phase 5 boot: create the engine and load a JSON map (level_001).
 * The JSON loader resolves map + prefab data and builds the level through
 * MapBuilder; the player placeholder waits on the map spawn point.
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

  engine.events.on('level:loaded', ({ levelId }) => {
    console.info(`[boot] level "${levelId}" loaded`, { colliders: engine.colliders.length });
  });

  engine.events.on('level:load-failed', ({ levelId, message }) => {
    console.error(`[boot] level "${levelId}" failed: ${message}`);
    if (statusEl) statusEl.textContent = 'Sahne yüklenemedi';
  });

  void engine.loadLevel(DEFAULT_LEVEL_ID);

  // Release the GL context when the page is discarded (iOS/Android webview).
  window.addEventListener('pagehide', () => engine.dispose(), { once: true });

  if (statusEl) statusEl.textContent = '';

  // Debug handle for the browser console during development.
  (globalThis as { __parkEngine?: GameEngine }).__parkEngine = engine;
}

boot();
