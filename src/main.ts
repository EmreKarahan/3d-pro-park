import { GameEngine } from './core/GameEngine';
import { APP_CONFIG } from './config/appConfig';
import { KeyboardInputAdapter } from './input/KeyboardInputAdapter';
import { showGearToast } from './input/gearRules';
import { TouchInputAdapter } from './input/TouchInputAdapter';
import { JsonVehicleRepository } from './content/cars/JsonVehicleRepository';
import { LEVEL_COUNT } from './content/maps/MapGenerator';
import { resolveStorageProvider } from './platform/StorageProviderFactory';
import { SettingsManager } from './settings/SettingsManager';
import { GameSettingsApplier } from './settings/GameSettingsApplier';
import { LocalProgressService } from './progression/LocalProgressService';
import { levelIdFor } from './progression/UnlockManager';
import { GameMenu } from './ui/GameMenu';
import { OrientationGate } from './ui/OrientationGate';
import { vehicleRegistry } from './garage/VehicleRegistry';
import { audioSystem, type AudioSystem } from './audio/AudioSystem';

/**
 * App shell: engine + input + persistent progress + HUD/menu.
 *
 * Boot order matters: storage/settings/progress are resolved before the engine
 * so the saved vehicle and level are honoured on the first frame.
 */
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

function showCrashWarning(text = 'ÇARPTIN!'): void {
  const banner = ensureBanner(CRASH_WARNING_ID, 'alert', 'game-banner game-banner--error');
  if (!banner) return;
  banner.textContent = text;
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

const ROAD_HUD_ID = 'road-hud';

interface RoadHud {
  root: HTMLElement;
  time: HTMLElement;
  barFill: HTMLElement;
  barWrap: HTMLElement;
}

function ensureRoadHud(): RoadHud | null {
  const root = uiRootElement();
  if (!root) return null;
  let hud = document.getElementById(ROAD_HUD_ID) as HTMLElement | null;
  if (!hud) {
    hud = document.createElement('div');
    hud.id = ROAD_HUD_ID;
    hud.style.cssText =
      'position:absolute;left:50%;top:calc(var(--sai-top) + 58px);' +
      'transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;' +
      'pointer-events:none;font:700 15px system-ui,sans-serif;color:#fff;' +
      'text-shadow:0 2px 6px rgba(0,0,0,0.55);';

    const time = document.createElement('div');
    time.textContent = '0.0 sn';

    const barWrap = document.createElement('div');
    barWrap.style.cssText =
      'width:190px;height:10px;border-radius:6px;background:rgba(10,20,30,0.55);' +
      'border:1px solid rgba(255,255,255,0.4);overflow:hidden;opacity:0;transition:opacity 0.2s;';

    const barFill = document.createElement('div');
    barFill.style.cssText = 'height:100%;width:0%;background:#34d399;transition:width 0.08s linear;';
    barWrap.appendChild(barFill);

    hud.appendChild(time);
    hud.appendChild(barWrap);
    root.appendChild(hud);
  }
  const time = hud.querySelector<HTMLElement>('div');
  const barWrap = hud.querySelectorAll<HTMLElement>('div')[1] ?? null;
  const barFill = barWrap?.firstElementChild as HTMLElement | null;
  if (!time || !barWrap || !barFill) return null;
  return { root: hud, time, barFill, barWrap };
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
  // The garage registry owns the selected car + paint (and persists both).
  const initialVehicleId = vehicleRegistry.getSelected().id;
  const initialVehicleColor = vehicleRegistry.getColor(initialVehicleId);

  // --- engine --------------------------------------------------------------
  const engine = new GameEngine({
    container,
    maxPixelRatio: APP_CONFIG.MAX_PIXEL_RATIO,
    antialias: true,
    shadows: true,
    autoStart: true,
    vehicleId: initialVehicleId,
    vehicleColor: initialVehicleColor,
  });

  // --- input ---------------------------------------------------------------
  const keyboard = new KeyboardInputAdapter();
  keyboard.speedProvider = () => engine.currentSpeed / 60;
  engine.inputManager.addAdapter(keyboard);

  // --- visuals: apply saved settings (fog/shadow/a11y) ---------------------
  const settingsApplier = new GameSettingsApplier({
    visuals: {
      setShadows: (enabled) => engine.setVisuals({ shadows: enabled }),
      setFog: (enabled) => engine.setVisuals({ fog: enabled }),
    },
    audio: audioSystem,
  });
  settingsApplier.apply(settings.value);
  // Re-apply after a level loads: fog depends on the map's preset.
  engine.events.on('level:loaded', () => settingsApplier.apply(settings.value));

  // --- audio ---------------------------------------------------------------
  const hornDown = (): void => {
    void audioSystem.resume();
    audioSystem.startHorn();
  };
  const hornUp = (): void => {
    audioSystem.stopHorn();
  };
  keyboard.hornHandler = (pressed) => (pressed ? hornDown() : hornUp());

  const touch = wantsTouchOverlay()
    ? new TouchInputAdapter({ container: document.getElementById('app') ?? container })
    : null;
  if (touch) {
    // R<->D needs a stop; road speed is in 2D units/s (max ~93 at top speed).
    touch.setSpeedProvider(() => engine.currentSpeed / 60);
    touch.setHornHandler((pressed) => (pressed ? hornDown() : hornUp()));
    engine.inputManager.addAdapter(touch);
  }

  // Brake squeal + crash thud from the gameplay events.
  engine.events.on('drive:state', ({ speed01, braking }) => {
    audioSystem.updateBrake(speed01, braking);
  });
  engine.events.on('drive:crash', () => {
    audioSystem.playCrash();
  });

  // Any first user gesture unlocks audio (mobile autoplay policy).
  const unlockOnce = (): void => {
    void audioSystem.resume();
  };
  window.addEventListener('pointerdown', unlockOnce, { once: true, passive: true });
  window.addEventListener('keydown', unlockOnce, { once: true });

  // Stop all sound when the tab is hidden.
  const onVisibility = (): void => {
    if (document.hidden) void audioSystem.suspend();
    else void audioSystem.resume();
  };
  document.addEventListener('visibilitychange', onVisibility);

  // --- camera controls (cycle + drag-to-look) ------------------------------
  const camButton = document.createElement('button');
  camButton.type = 'button';
  camButton.textContent = '📷 Kamera';
  camButton.setAttribute('aria-label', 'Kamera modunu değiştir');
  camButton.style.cssText =
      'position:fixed;right:calc(var(--sai-right) + 12px);top:calc(var(--sai-top) + 56px);' +
    'z-index:70;pointer-events:auto;padding:8px 12px;border-radius:10px;border:1px solid rgba(255,255,255,0.35);' +
    'background:rgba(12,26,40,0.72);color:#fff;font:600 13px system-ui,sans-serif;cursor:pointer;' +
    'max-width:calc(100vw - var(--sai-left) - var(--sai-right) - 24px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  uiRoot.appendChild(camButton);

  const cycleCamera = (): void => {
    const name = engine.cycleCameraMode();
    if (name) camButton.textContent = `📷 ${name.split('·')[0]?.trim() ?? name}`;
  };
  camButton.addEventListener('click', cycleCamera);
  engine.events.on('road:camera', ({ mode }) => {
    camButton.textContent = `📷 ${mode.split('·')[0]?.trim() ?? mode}`;
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'c' || event.key === 'C') cycleCamera();
  });

  let dragPointer: number | null = null;
  let dragX = 0;
  let dragY = 0;
  container.addEventListener('pointerdown', (event) => {
    // Never start a camera drag from inside the modal / HUD / controls.
    if (menu.isOpen) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-input], .park-hud, .park-menu, button')) return;
    dragPointer = event.pointerId;
    dragX = event.clientX;
    dragY = event.clientY;
  });
  window.addEventListener('pointermove', (event) => {
    if (dragPointer === null || event.pointerId !== dragPointer) return;
    if (menu.isOpen) {
      dragPointer = null;
      return;
    }
    engine.dragCamera(event.clientX - dragX, event.clientY - dragY);
    dragX = event.clientX;
    dragY = event.clientY;
  });
  window.addEventListener('pointerup', (event) => {
    if (dragPointer !== null && event.pointerId === dragPointer) dragPointer = null;
  });

  // --- progression state ---------------------------------------------------
  let currentLevelId = requestedLevelId() ?? levelIdFor(progress.highestUnlocked());
  let currentIndex = levelIndexFromId(currentLevelId) ?? 1;
  let advanceTimer: number | null = null;
  let lastCollisionTag = '';

  const clearAdvance = (): void => {
    if (advanceTimer !== null) {
      window.clearTimeout(advanceTimer);
      advanceTimer = null;
    }
  };

  // The HUD shows the level number, so the boot status only reports problems
  // (it would otherwise overlap the mobile gear column).
  const updateStatus = (): void => {
    if (statusEl) statusEl.textContent = '';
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
      onVehicleSelect: async (vehicleId, color) => {
        await progress.setVehicleId(vehicleId);
        if (color !== undefined) await progress.setVehicleColor(color);
        await engine.setVehicleId(vehicleId);
        if (color !== undefined) await engine.setVehicleColor(color);
        menu.setCurrentVehicle(vehicleId);
      },
      getVehicleColor: () =>
        vehicleRegistry.getColor(vehicleRegistry.getSelected().id),
      onSettingsChange: (next) => {
        settingsApplier.apply(next);
      },
      onVisibilityChange: (open) => {
        if (open) {
          clearAdvance();
          engine.stop();
          audioSystem.stopHorn();
          audioSystem.updateBrake(0, false);
        } else if (!engine.isDisposed) {
          engine.start();
        }
      },
    },
  });

  // --- orientation gate (portrait phones; task 4) ---------------------------
  // Pausing through this wrapper respects an open menu (which already pauses
  // the loop and resumes it on close).
  const orientationGate = new OrientationGate({
    engine: {
      stop: () => {
        if (!menu.isOpen) engine.stop();
      },
      start: () => {
        if (!menu.isOpen && !engine.isDisposed) engine.start();
      },
      get isDisposed() {
        return engine.isDisposed;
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
    lastCollisionTag = '';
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

  engine.events.on('vehicle:collision', ({ tag }) => {
    lastCollisionTag = tag;
  });

  // Stuck safety net: gameplay applied a one-off escape push; tell the player.
  engine.events.on('road:stuck', ({ hint }) => {
    showGearToast(hint);
  });

  // --- road HUD (timer + parking progress) ---------------------------------
  const roadHud = ensureRoadHud();
  if (roadHud) {
    let lastShown = '';
    engine.events.on('road:tick', ({ elapsedSeconds }) => {
      // The fixed step fires 60x/s; only touch the DOM when the label changes.
      const label = `${elapsedSeconds.toFixed(1)} sn`;
      if (label === lastShown) return;
      lastShown = label;
      roadHud.time.textContent = label;
    });
    engine.events.on('road:parking', ({ progress, inside }) => {
      roadHud.barWrap.style.opacity = inside || progress > 0 ? '1' : '0';
      roadHud.barFill.style.width = `${Math.round(progress * 100)}%`;
    });
    engine.events.on('level:loaded', () => {
      lastShown = '';
      roadHud.time.textContent = '0.0 sn';
      roadHud.barWrap.style.opacity = '0';
      roadHud.barFill.style.width = '0%';
    });
  }

  engine.events.on('level:failed', ({ reason }) => {
    console.info('[boot] level failed', { reason });
    clearAdvance();
    hideLevelBanner();
    const labels: Record<string, string> = {
      barrier: 'Bariyere çarptın!',
      cone: 'Trafik dubasına çarptın!',
      vehicle: 'Araçla çarptın!',
    };
    showCrashWarning(lastCollisionTag ? labels[lastCollisionTag] ?? 'ÇARPTIN!' : 'ÇARPTIN!');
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
      orientationGate.dispose();
      touch?.dispose();
      keyboard.dispose();
      engine.dispose();
      void audioSystem.dispose();
    },
    { once: true },
  );

  (globalThis as { __parkEngine?: GameEngine }).__parkEngine = engine;
  (globalThis as { __parkMenu?: GameMenu }).__parkMenu = menu;
  (globalThis as { __parkOrientation?: OrientationGate }).__parkOrientation = orientationGate;
  (globalThis as { __parkProgress?: LocalProgressService }).__parkProgress = progress;
  (globalThis as { __parkAudio?: AudioSystem }).__parkAudio = audioSystem;
}

void boot();
