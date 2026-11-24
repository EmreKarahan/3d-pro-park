import { APP_CONFIG } from './config/appConfig';
import { FEATURE_FLAGS } from './config/featureFlags';

/**
 * Phase 0 bootstrap only: no engine, no storage, no Three.js.
 * Later phases replace this entry point with the real app boot sequence.
 */
function boot(): void {
  const statusEl = document.getElementById('boot-status');
  if (!statusEl) {
    console.warn('[boot] #boot-status element is missing');
  } else {
    statusEl.textContent = 'boot OK';
  }

  console.log('[boot] 3D Pro Park boot OK', {
    WORLD_SPEED_SCALE: APP_CONFIG.WORLD_SPEED_SCALE,
    MIN_TARGET_FPS: APP_CONFIG.MIN_TARGET_FPS,
    MAX_PIXEL_RATIO: APP_CONFIG.MAX_PIXEL_RATIO,
    FEATURE_FLAGS,
  });
}

boot();
