import { GameEngine } from './core/GameEngine';
import { APP_CONFIG } from './config/appConfig';

/**
 * Phase 4 boot: create the engine inside `#game-container`, load the
 * placeholder level and start the fixed-step loop. Phase 5 swaps the level
 * loader for MapBuilder output; the boot sequence stays the same.
 */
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

  engine.events.on('level:load-failed', ({ levelId, message }) => {
    console.error(`[boot] level "${levelId}" failed: ${message}`);
    if (statusEl) statusEl.textContent = 'Sahne yüklenemedi';
  });

  void engine.loadLevel('placeholder-01');

  // Release the GL context when the page is discarded (iOS/Android webview).
  window.addEventListener('pagehide', () => engine.dispose(), { once: true });

  if (statusEl) statusEl.textContent = '';

  // Debug handle for the browser console during development.
  (globalThis as { __parkEngine?: GameEngine }).__parkEngine = engine;
}

boot();
