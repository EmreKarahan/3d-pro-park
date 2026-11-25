import { GameEngine } from './core/GameEngine';
import { APP_CONFIG } from './config/appConfig';
import { KeyboardInputAdapter } from './input/KeyboardInputAdapter';
import { TouchInputAdapter } from './input/TouchInputAdapter';
import { LEVEL_COUNT } from './content/maps/MapGenerator';
import { levelIdFor } from './progression/UnlockManager';

/**
 * Phase 6 boot: JSON map + prefab content + the player vehicle (real GLB when
 * the manifest is not a placeholder), with physics, collision and the parking
 * objective running on the fixed 1/60 s step.
 *
 * Input: touch controls on touch devices (mobile-first), keyboard on desktop.
 * Both adapters are merged by `InputManager`, so a hybrid device can use either.
 *
 * Progression: finishing a level advances to the next one (auto after
 * `ADVANCE_DELAY_MS`, or instantly on tap/press). The full level-select screen
 * with stars and lock icons belongs to Phase 7.
 */
const DEFAULT_LEVEL_ID = 'level_001';
const ADVANCE_DELAY_MS = 1800;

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

/** `level_007` -> 7, anything else -> null. */
function levelIndexFromId(mapId: string): number | null {
  const match = /^level_(\d{3})$/.exec(mapId);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

/**
 * Touch overlay is created on every device (mouse works through Pointer
 * Events, so it doubles as a desktop test surface). `?touch=0` hides it.
 */
function wantsTouchOverlay(): boolean {
  if (typeof window === 'undefined') return false;
  const requested = new URLSearchParams(window.location.search).get('touch');
  if (requested === '0') return false;
  if (requested === '1') return true;
  return true;
}

/** Exposed only for logging: whether the device reports a coarse pointer. */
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
 * Temporary banners (Phase 6.6 / 6.7). The persistent HUD, "ÇARPTIN" modal and
 * level-select screen belong to Phase 7 — these are lightweight DOM nodes.
 */
const CRASH_WARNING_ID = 'crash-warning';
const CRASH_WARNING_MS = 1200;
const LEVEL_BANNER_ID = 'level-banner';
let crashTimer: number | null = null;
let advanceTimer: number | null = null;

function uiRootElement(): HTMLElement | null {
  return document.getElementById('ui-root') ?? document.getElementById('app');
}

function ensureBanner(id: string, role: 'alert' | 'status', className: string): HTMLElement | null {
  const root = uiRootElement();
  if (!root) return null;

  let banner = document.getElementById(id);
  if (!banner) {
    banner = document.createElement('div');
    banner.id = id;
    banner.className = className;
    banner.setAttribute('role', role);
    root.appendChild(banner);
  }
  return banner;
}

function showCrashWarning(): void {
  const banner = ensureBanner(CRASH_WARNING_ID, 'alert', 'game-banner game-banner--error');
  if (!banner) return;

  banner.textContent = 'ÇARPTIN!';
  banner.style.display = 'block';
  if (crashTimer !== null) window.clearTimeout(crashTimer);
  crashTimer = window.setTimeout(() => {
    crashTimer = null;
    const node = document.getElementById(CRASH_WARNING_ID);
    if (node) node.style.display = 'none';
  }, CRASH_WARNING_MS);
}

function showLevelBanner(text: string): void {
  const banner = ensureBanner(LEVEL_BANNER_ID, 'status', 'game-banner game-banner--success');
  if (!banner) return;
  banner.textContent = text;
  banner.style.display = 'block';
}

function hideLevelBanner(): void {
  const node = document.getElementById(LEVEL_BANNER_ID);
  if (node) node.style.display = 'none';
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

  const touch = wantsTouchOverlay()
    ? new TouchInputAdapter({
        // Overlay is positioned inside the fixed full-screen shell so it
        // respects safe-area insets on notched phones.
        container: document.getElementById('app') ?? container,
      })
    : null;
  if (touch) engine.inputManager.addAdapter(touch);

  console.info('[boot] input ready', {
    touchOverlay: touch !== null,
    touchDevice: isTouchCapable(),
    keyboard: true,
  });

  // --- progression state ---------------------------------------------------
  let currentLevelId = resolveLevelId();
  let currentIndex = levelIndexFromId(currentLevelId) ?? 1;

  const clearAdvance = (): void => {
    if (advanceTimer !== null) {
      window.clearTimeout(advanceTimer);
      advanceTimer = null;
    }
  };

  const updateStatus = (): void => {
    if (!statusEl) return;
    statusEl.textContent = `Bölüm ${currentIndex}/${LEVEL_COUNT}`;
  };

  /** Loads level `index`, clamped to the 1..50 progression. */
  const goToLevel = (index: number): void => {
    clearAdvance();
    hideLevelBanner();
    const clamped = Math.min(LEVEL_COUNT, Math.max(1, index));
    currentIndex = clamped;
    currentLevelId = levelIdFor(clamped);
    updateStatus();
    void engine.loadLevel(currentLevelId);
  };

  const advance = (): void => {
    clearAdvance();
    if (currentIndex >= LEVEL_COUNT) {
      hideLevelBanner();
      showLevelBanner('Tüm bölümler tamamlandı! 🎉');
      if (statusEl) statusEl.textContent = `Bölüm ${LEVEL_COUNT}/${LEVEL_COUNT} · tamamlandı`;
      return;
    }
    goToLevel(currentIndex + 1);
  };

  engine.events.on('level:loaded', ({ levelId }) => {
    const index = levelIndexFromId(levelId);
    if (index !== null) {
      currentIndex = index;
      currentLevelId = levelId;
    }
    clearAdvance();
    hideLevelBanner();
    updateStatus();
    console.info(`[boot] level "${levelId}" loaded`, { colliders: engine.colliders.length });
  });

  engine.events.on('level:completed', (payload) => {
    console.info('[boot] level completed', payload);
    const seconds = (payload.timeMs / 1000).toFixed(1);
    showLevelBanner(
      `Bölüm ${currentIndex} tamam! ${payload.stars} yıldız · ${seconds}s — sıradaki bölüm yükleniyor…`,
    );

    clearAdvance();
    advanceTimer = window.setTimeout(() => {
      advanceTimer = null;
      advance();
    }, ADVANCE_DELAY_MS);
  });

  // Tap / key press skips the wait. Both listeners are passive and one-shot
  // per completion (they only act while a banner is visible).
  const skipWait = (): void => {
    const banner = document.getElementById(LEVEL_BANNER_ID);
    if (!banner || banner.style.display === 'none') return;
    advance();
  };
  window.addEventListener('pointerdown', skipWait);
  window.addEventListener('keydown', skipWait);

  engine.events.on('level:failed', ({ reason }) => {
    console.info('[boot] level failed', { reason });
    clearAdvance();
    hideLevelBanner();
    showCrashWarning();
  });

  engine.events.on('level:load-failed', ({ levelId, message }) => {
    console.error(`[boot] level "${levelId}" failed: ${message}`);
    if (statusEl) statusEl.textContent = 'Sahne yüklenemedi';
  });

  updateStatus();
  console.info(`[boot] loading level "${currentLevelId}"`);
  void engine.loadLevel(currentLevelId);

  // Release the GL context when the page is discarded (iOS/Android webview).
  window.addEventListener(
    'pagehide',
    () => {
      clearAdvance();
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
