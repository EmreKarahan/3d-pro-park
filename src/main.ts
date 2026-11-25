import { GameEngine } from './core/GameEngine';
import { APP_CONFIG } from './config/appConfig';
import { KeyboardInputAdapter } from './input/KeyboardInputAdapter';
import { TouchInputAdapter } from './input/TouchInputAdapter';

/**
 * Phase 6 boot: JSON map + prefab content + the player vehicle (real GLB when
 * the manifest is not a placeholder), with physics, collision and the parking
 * objective running on the fixed 1/60 s step.
 *
 * Input: touch controls on touch devices (mobile-first), keyboard on desktop.
 * Both adapters are merged by `InputManager`, so a hybrid device can use either.
 */
const DEFAULT_LEVEL_ID = 'level_001';

/**
 * Level id from `?level=level_040` (phone testing convenience).
 * The level-select UI belongs to Phase 7; this is just a dev entry point.
 */
function resolveLevelId(): string {
  if (typeof window === 'undefined') return DEFAULT_LEVEL_ID;
  const requested = new URLSearchParams(window.location.search).get('level');
  if (!requested) return DEFAULT_LEVEL_ID;
  if (/^level_\d{3}$/.test(requested) || requested === 'mall_lot_01') return requested;
  console.warn(`[boot] unknown level "${requested}", falling back to ${DEFAULT_LEVEL_ID}`);
  return DEFAULT_LEVEL_ID;
}

/** True for phones/tablets (and touch laptops), false for pure desktop. */
function isTouchCapable(): boolean {
  if (typeof window === 'undefined') return false;
  const coarsePointer =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches === true;
  const touchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0;
  const hasTouchEvent = 'ontouchstart' in window;
  return coarsePointer || touchPoints > 0 || hasTouchEvent;
}

/**
 * Temporary crash banner (Phase 6.6). The persistent modal / HUD belongs to
 * Phase 7 — this is a lightweight, auto-hiding DOM node only.
 */
const CRASH_WARNING_ID = 'crash-warning';
const CRASH_WARNING_MS = 1200;
let crashTimer: number | null = null;

function showCrashWarning(): void {
  const uiRoot = document.getElementById('ui-root') ?? document.getElementById('app');
  if (!uiRoot) return;

  let banner = document.getElementById(CRASH_WARNING_ID);
  if (!banner) {
    banner = document.createElement('div');
    banner.id = CRASH_WARNING_ID;
    banner.setAttribute('role', 'alert');
    banner.textContent = 'ÇARPTIN!';
    uiRoot.appendChild(banner);
  }

  banner.style.display = 'block';
  if (crashTimer !== null) window.clearTimeout(crashTimer);
  crashTimer = window.setTimeout(() => {
    crashTimer = null;
    const node = document.getElementById(CRASH_WARNING_ID);
    if (node) node.style.display = 'none';
  }, CRASH_WARNING_MS);
}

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

  // --- input: touch first (mobile), keyboard for desktop/debug --------------
  const keyboard = new KeyboardInputAdapter();
  engine.inputManager.addAdapter(keyboard);

  const touch = isTouchCapable()
    ? new TouchInputAdapter({
        // Overlay is positioned inside the fixed full-screen shell so it
        // respects safe-area insets on notched phones.
        container: document.getElementById('app') ?? container,
      })
    : null;
  if (touch) engine.inputManager.addAdapter(touch);

  console.info('[boot] input ready', { touch: touch !== null, keyboard: true });

  engine.events.on('level:loaded', ({ levelId }) => {
    console.info(`[boot] level "${levelId}" loaded`, { colliders: engine.colliders.length });
  });

  engine.events.on('level:completed', (payload) => {
    console.info('[boot] level completed', payload);
    if (statusEl) {
      statusEl.textContent = `Park tamam! ${payload.stars} yıldız · ${(payload.timeMs / 1000).toFixed(1)}s`;
    }
  });

  engine.events.on('level:failed', ({ reason }) => {
    console.info('[boot] level failed', { reason });
    showCrashWarning();
  });

  engine.events.on('level:load-failed', ({ levelId, message }) => {
    console.error(`[boot] level "${levelId}" failed: ${message}`);
    if (statusEl) statusEl.textContent = 'Sahne yüklenemedi';
  });

  const startLevelId = resolveLevelId();
  console.info(`[boot] loading level "${startLevelId}"`);
  void engine.loadLevel(startLevelId);

  // Release the GL context when the page is discarded (iOS/Android webview).
  window.addEventListener(
    'pagehide',
    () => {
      touch?.dispose();
      keyboard.dispose();
      engine.dispose();
    },
    { once: true },
  );

  // Debug handle for the browser console during development.
  (globalThis as { __parkEngine?: GameEngine }).__parkEngine = engine;
}

boot();
