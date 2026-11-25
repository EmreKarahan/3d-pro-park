import { GameEngine } from './core/GameEngine';
import { APP_CONFIG } from './config/appConfig';
import { KeyboardInputAdapter } from './input/KeyboardInputAdapter';
import { TouchInputAdapter } from './input/TouchInputAdapter';
import { JsonVehicleRepository } from './content/cars/JsonVehicleRepository';
import { LEVEL_COUNT } from './content/maps/MapGenerator';
import { resolveStorageProvider } from './platform/StorageProviderFactory';
import { SettingsManager } from './settings/SettingsManager';
import { GameSettingsApplier } from './settings/GameSettingsApplier';
import { LocalProgressService } from './progression/LocalProgressService';
import { levelIdFor } from './progression/UnlockManager';
import { GameMenu } from './ui/GameMenu';

/**
 * App shell: engine + input + persistent progress + HUD/menu.
 *
 * Boot order matters: storage/settings/progress are resolved before the engine
 * so the saved vehicle and level are honoured on the first frame.
 */
const DEFAULT_VEHICLE_ID = 'compact_green_sedan';
const ADVANCE_DELAY_MS = 1800;

/** `level_007` -> 7, anything else -> null. */
function levelIndexFromId(mapId: string): number | null {
  const match = /^level_(\d{3})$/.exec(mapId);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

/** `?level=level_040` (dev/testing) or `?level=mall_lot_01`. */
function requestedLevelId(): string | null {
  if (typeof window === 'undefined') return null;
  const requested = new URLSearchParams(window.location.search).get('level');
  if (!requested) return null;
  if (/^level_\d{3}$/.test(requested) || requested === 'mall_lot_01') return requested;
  return null;
}

/** Touch overlay is created on every device; `?touch=0` hides it. */
function wantsTouchOverlay(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('touch') !== '0';
}

const CRASH_WARNING_ID = 'crash-warning';
const CRASH_WARNING_MS = 1200;
const LEVEL_BANNER_ID = 'level-banner';
let crashTimer: number | null = null;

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

async function boot(): Promise<void> {
  const container = document.getElementById('game-container');
  const statusEl = document.getElementById('boot-status');
  const uiRoot = uiRootElement();

  if (!container || !uiRoot) {
    console.error('[boot] #game-container or #ui-root is missing');
    if (statusEl) statusEl.textContent = 'Hata: sahne kapsayıcısı bulunamadı';
    return;
  }

  // --- persistence ---------------------------------------------------------
  const storage = await resolveStorageProvider();
  const settings = new SettingsManager(storage);
  await settings.load();

  const progress = new LocalProgressService(storage);
  await progress.init();

  const vehicleRepository = new JsonVehicleRepository();
  const vehicles = await vehicleRepository.listVehicles();
  const savedVehicle = progress.vehicleId;
  const initialVehicleId =
    savedVehicle && vehicles.some((vehicle) => vehicle.id === savedVehicle)
      ? savedVehicle
      : DEFAULT_VEHICLE_ID;

  // --- engine --------------------------------------------------------------
  const engine = new GameEngine({
    container,
    maxPixelRatio: APP_CONFIG.MAX_PIXEL_RATIO,
    antialias: false,
    shadows: false,
    autoStart: true,
    vehicleId: initialVehicleId,
  });

  // --- input ---------------------------------------------------------------
  const keyboard = new KeyboardInputAdapter();
  engine.inputManager.addAdapter(keyboard);

  // --- visuals: apply saved settings (fog/shadow/a11y) ---------------------
  const settingsApplier = new GameSettingsApplier({
    visuals: {
      setShadows: (enabled) => engine.setVisuals({ shadows: enabled }),
      setFog: (enabled) => engine.setVisuals({ fog: enabled }),
    },
  });
  settingsApplier.apply(settings.value);
  // Re-apply after a level loads: fog depends on the map's preset.
  engine.events.on('level:loaded', () => settingsApplier.apply(settings.value));

  const touch = wantsTouchOverlay()
    ? new TouchInputAdapter({ container: document.getElementById('app') ?? container })
    : null;
  if (touch) engine.inputManager.addAdapter(touch);

  // --- progression state ---------------------------------------------------
  let currentLevelId = requestedLevelId() ?? levelIdFor(progress.highestUnlocked());
  let currentIndex = levelIndexFromId(currentLevelId) ?? 1;
  let advanceTimer: number | null = null;

  const clearAdvance = (): void => {
    if (advanceTimer !== null) {
      window.clearTimeout(advanceTimer);
      advanceTimer = null;
    }
  };

  const updateStatus = (): void => {
    if (statusEl) statusEl.textContent = `Bölüm ${currentIndex}/${LEVEL_COUNT}`;
  };

  const menu = new GameMenu({
    root: uiRoot,
    progress,
    settings,
    vehicles,
    currentVehicleId: initialVehicleId,
    actions: {
      onPlay: (levelId) => {
        void playLevel(levelId);
      },
      onVehicleSelect: async (vehicleId) => {
        await progress.setVehicleId(vehicleId);
        await engine.setVehicleId(vehicleId);
        menu.setCurrentVehicle(vehicleId);
      },
      onSettingsChange: (next) => {
        settingsApplier.apply(next);
      },
      onVisibilityChange: (open) => {
        if (open) {
          clearAdvance();
          engine.stop();
        } else if (!engine.isDisposed) {
          engine.start();
        }
      },
    },
  });

  const playLevel = async (levelId: string): Promise<void> => {
    clearAdvance();
    hideLevelBanner();
    const index = levelIndexFromId(levelId);
    if (index !== null) {
      currentIndex = index;
      menu.setCurrentLevel(levelId);
    }
    updateStatus();
    currentLevelId = levelId;
    await engine.loadLevel(levelId);
  };

  const advance = (): void => {
    clearAdvance();
    if (currentIndex >= LEVEL_COUNT) {
      hideLevelBanner();
      showLevelBanner('Tüm bölümler tamamlandı! 🎉');
      menu.refresh();
      return;
    }
    void playLevel(levelIdFor(currentIndex + 1));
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
    menu.setCurrentLevel(levelId);
    console.info(`[boot] level "${levelId}" loaded`, { colliders: engine.colliders.length });
  });

  engine.events.on('level:completed', (payload) => {
    const index = currentIndex;
    void progress
      .recordCompletion(currentLevelId, {
        timeSeconds: payload.timeMs / 1000,
        collisions: payload.collisionCount,
      })
      .then(() => menu.refresh());

    const seconds = (payload.timeMs / 1000).toFixed(1);
    showLevelBanner(
      `Bölüm ${index} tamam! ${payload.stars} yıldız · ${seconds}s — sıradaki bölüm yükleniyor…`,
    );

    clearAdvance();
    advanceTimer = window.setTimeout(() => {
      advanceTimer = null;
      advance();
    }, ADVANCE_DELAY_MS);
  });

  const skipWait = (): void => {
    const banner = document.getElementById(LEVEL_BANNER_ID);
    if (!banner || banner.style.display === 'none') return;
    if (menu.isOpen) return;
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

  // --- go ------------------------------------------------------------------
  updateStatus();
  menu.setCurrentLevel(currentLevelId);
  await engine.loadLevel(currentLevelId);

  // Desktop convenience: the menu is one key press away; on touch devices the
  // HUD "Menü" button is the primary entry point.
  menu.open();

  window.addEventListener(
    'pagehide',
    () => {
      clearAdvance();
      menu.dispose();
      touch?.dispose();
      keyboard.dispose();
      engine.dispose();
    },
    { once: true },
  );

  (globalThis as { __parkEngine?: GameEngine }).__parkEngine = engine;
  (globalThis as { __parkMenu?: GameMenu }).__parkMenu = menu;
  (globalThis as { __parkProgress?: LocalProgressService }).__parkProgress = progress;
}

void boot();
