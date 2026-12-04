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
import { OrientationGate, tryLockLandscape } from './ui/OrientationGate';
import { WelcomeScreen } from './ui/WelcomeScreen';
import { ensureResponsiveStyles } from './ui/responsiveStyles';
import { vehicleRegistry } from './garage/VehicleRegistry';
import { NativeBridge } from './platform/NativeBridge';
import { decideBackAction } from './platform/backNavigation';
import { audioSystem, type AudioSystem } from './audio/AudioSystem';
import { crashMessageKeyForTag } from './gameplay/collisionRules';
import { formatDuration, onLanguageChange, setLanguage, getLanguage, formatNumber, LANGUAGE_INFO, t } from './i18n';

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
/** Matches the restart delay: the banner never survives into the new run. */
const CRASH_WARNING_MS = 900;
const LEVEL_BANNER_ID = 'level-banner';
let crashTimer: number | null = null;

/**
 * Asks for fullscreen from a trusted gesture. Browsers that refuse (iOS Safari
 * on iPhone, most desktop policies) simply ignore the request.
 */
async function tryStartFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const element = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  if (document.fullscreenElement) return true;
  try {
    if (typeof element.requestFullscreen === 'function') {
      await element.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
      return true;
    }
    if (typeof element.webkitRequestFullscreen === 'function') {
      await element.webkitRequestFullscreen();
      return true;
    }
  } catch {
    /* denied or unsupported: the game simply stays windowed */
  }
  return false;
}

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

function showCrashWarning(text: string): void {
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

function hideCrashWarning(): void {
  if (crashTimer !== null) {
    window.clearTimeout(crashTimer);
    crashTimer = null;
  }
  const node = document.getElementById(CRASH_WARNING_ID);
  if (node) {
    node.style.display = 'none';
    // Clear the copy too: a screenshot of the fresh run must not contain the
    // previous "ÇARPTIN" message even while the node is hidden.
    node.textContent = '';
  }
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
    hud.className = 'park-road-hud';

    const time = document.createElement('div');
    time.className = 'park-road-hud__time';
    time.textContent = formatDuration(0);

    const barWrap = document.createElement('div');
    barWrap.className = 'park-road-hud__bar';

    const barFill = document.createElement('div');
    barFill.className = 'park-road-hud__fill';
    barWrap.appendChild(barFill);

    hud.appendChild(time);
    hud.appendChild(barWrap);
    root.appendChild(hud);
  }
  const time = hud.querySelector<HTMLElement>('.park-road-hud__time');
  const barWrap = hud.querySelector<HTMLElement>('.park-road-hud__bar');
  const barFill = barWrap?.firstElementChild as HTMLElement | null;
  if (!time || !barWrap || !barFill) return null;
  return { root: hud, time, barFill, barWrap };
}

async function boot(): Promise<void> {
  ensureResponsiveStyles();
  const container = document.getElementById('game-container');
  const statusEl = document.getElementById('boot-status');
  const uiRoot = uiRootElement();

  if (!container || !uiRoot) {
    console.error('[boot] #game-container or #ui-root is missing');
    if (statusEl) statusEl.textContent = t('boot.containerMissing');
    return;
  }

  // Canvas accessibility label follows the active language.
  const syncCanvasLabel = (): void => container.setAttribute('aria-label', t('app.canvasAria'));
  syncCanvasLabel();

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
    // The welcome screen is shown first: the loop only starts on "Play".
    autoStart: false,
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
  camButton.className = 'park-cam';
  camButton.setAttribute('aria-label', t('hud.cameraAria'));
  const camIcon = document.createElement('span');
  camIcon.setAttribute('aria-hidden', 'true');
  camIcon.textContent = '📷';
  const camLabel = document.createElement('span');
  camLabel.className = 'park-cam__label';
  camLabel.textContent = t('hud.camera');
  camButton.appendChild(camIcon);
  camButton.appendChild(camLabel);
  uiRoot.appendChild(camButton);

  let lastCameraMode: string | null = null;
  const setCameraLabel = (name: string): void => {
    lastCameraMode = name;
    camLabel.textContent = name.split('·')[0]?.trim() ?? name;
    camButton.setAttribute('aria-label', t('hud.cameraAriaWithMode', { mode: name }));
  };
  const refreshCameraLabel = (): void => {
    if (lastCameraMode) setCameraLabel(lastCameraMode);
    else {
      camLabel.textContent = t('hud.camera');
      camButton.setAttribute('aria-label', t('hud.cameraAria'));
    }
  };
  const cycleCamera = (): void => {
    const name = engine.cycleCameraMode();
    if (name) setCameraLabel(name);
  };
  camButton.addEventListener('click', cycleCamera);
  engine.events.on('road:camera', ({ mode }) => setCameraLabel(mode));
  window.addEventListener('keydown', (event) => {
    if (event.key === 'c' || event.key === 'C') cycleCamera();
  });

  // Language switches repaint the shell in place (no reload).
  const offLanguageChange = onLanguageChange(() => {
    refreshCameraLabel();
    syncCanvasLabel();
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

  /** Which shell screen is up. The game loop only runs while `'game'`. */
  type AppScreen = 'welcome' | 'menu' | 'game';
  let screen: AppScreen = 'welcome';

  const menu = new GameMenu({
    root: uiRoot,
    progress,
    settings,
    vehicles,
    currentVehicleId: initialVehicleId,
    isHomeVisible: () => screen === 'welcome',
    actions: {
      onPlay: (levelId) => {
        // Selecting a level enters the game; the menu's own close() then
        // resumes the loop (see onVisibilityChange below).
        screen = 'game';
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
      onHome: () => {
        // Set the screen BEFORE closing: close() resumes the loop when the
        // shell thinks it is returning to gameplay.
        screen = 'welcome';
        menu.close();
        engine.stop();
        welcome.show();
      },
      onVisibilityChange: (open) => {
        if (open) {
          clearAdvance();
          engine.stop();
          audioSystem.stopHorn();
          audioSystem.updateBrake(0, false);
          return;
        }
        if (screen === 'game' && !engine.isDisposed) {
          engine.start();
          return;
        }
        // Level select / settings closed without picking a level: go home.
        // The loop stays stopped (no physics, no audio on the welcome screen).
        screen = 'welcome';
        welcome.show();
      },
    },
  });

  // --- welcome (home) screen -----------------------------------------------
  const nativeBridge = new NativeBridge({ lockLandscape: false, hideStatusBar: false });
  const welcome = new WelcomeScreen({
    root: uiRoot,
    onPlay: () => {
      // This is the first trusted gesture: unlock audio and (best effort) ask
      // for fullscreen + landscape, exactly where mobile browsers allow it.
      void audioSystem.resume();
      void tryStartFullscreen();
      void tryLockLandscape();
      welcome.hide();
      screen = 'menu';
      pushScreen('menu');
      menu.open('levels');
    },
    onSettings: () => {
      welcome.hide();
      screen = 'menu';
      pushScreen('menu');
      menu.open('settings');
    },
    onExit: async () => {
      // Native shell: let the OS close the app (Android honours this).
      if (nativeBridge.isNative) {
        const closed = await nativeBridge.exitApp();
        if (closed) return true;
        return false;
      }
      // Plain browser: `window.close()` only works for script-opened windows.
      // Try it, and report whether the page actually went away.
      try {
        window.close();
      } catch {
        /* ignored by the browser */
      }
      // Give the browser a moment; if we are still here, the tab stayed open.
      await new Promise((resolve) => setTimeout(resolve, 120));
      return window.closed;
    },
    isNativeRuntime: () => nativeBridge.isNative,
  });

  // --- browser back / history ---------------------------------------------
  // Each shell screen is one history entry, so the browser Back button walks
  // Home <- Level select <- Game instead of leaving the page.
  const pushScreen = (name: AppScreen): void => {
    try {
      history.pushState({ screen: name }, '');
    } catch {
      /* file:// or hardened contexts */
    }
  };
  const goHome = (): void => {
    menu.close();
    screen = 'welcome';
    welcome.show();
  };
  window.addEventListener('popstate', () => {
    if (screen === 'game') {
      // Back from driving: to the level select (the menu's own close handler
      // would otherwise start the loop again, so set the screen first).
      screen = 'menu';
      menu.open('levels');
      return;
    }
    if (screen === 'menu') {
      goHome();
      return;
    }
    // Already home: nothing deeper to show.
  });

  // --- Android hardware back + foreground/background ----------------------
  // On the web these registrations are no-ops, so desktop behaviour is intact.
  const handleAndroidBack = (): void => {
    const action = decideBackAction({
      screen,
      menuOpen: menu.isOpen,
      welcomeModalOpen: welcome.hasOpenModal,
    });
    switch (action) {
      case 'close-modal':
        welcome.closeConfirm();
        welcome.closeThanks();
        return;
      case 'close-menu':
        // close() resumes driving when the shell is still on the game screen.
        menu.close();
        return;
      case 'open-menu':
        // Pause in place: keep `screen` as 'game' so closing the menu returns
        // to driving instead of the home screen.
        menu.open('levels');
        return;
      case 'go-home':
        goHome();
        return;
      case 'confirm-exit':
        welcome.openConfirm();
        return;
    }
  };
  void nativeBridge.onBackButton(handleAndroidBack);

  void nativeBridge.onAppStateChange((isActive) => {
    if (!isActive) {
      // Background: no physics ticks, no audio while the app is not visible.
      clearAdvance();
      engine.stop();
      void audioSystem.suspend();
      return;
    }
    // Foreground: the AudioContext may have been interrupted; re-arm it and
    // resume the loop only when the player is actually driving.
    void audioSystem.resume();
    if (screen === 'game' && !menu.isOpen && !engine.isDisposed) engine.start();
  });

  // --- orientation gate (portrait phones) ----------------------------------
  // Pausing through this wrapper respects an open menu (which already pauses
  // the loop and resumes it on close).
  const orientationGate = new OrientationGate({
    engine: {
      stop: () => {
        if (!menu.isOpen && screen === 'game') engine.stop();
      },
      start: () => {
        if (!menu.isOpen && screen === 'game' && !engine.isDisposed) engine.start();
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
      showLevelBanner(t('banner.allDone'));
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
    // A fresh run must never show the previous crash message.
    hideCrashWarning();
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
      t('banner.levelComplete', { index, stars: payload.stars, seconds }),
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

  // --- road HUD (timer + parking progress) ---------------------------------
  const roadHud = ensureRoadHud();
  if (roadHud) {
    let lastShown = '';
    let lastElapsed = 0;
    engine.events.on('road:tick', ({ elapsedSeconds }) => {
      lastElapsed = elapsedSeconds;
      // The fixed step fires 60x/s; only touch the DOM when the label changes.
      const label = formatDuration(elapsedSeconds);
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
      lastElapsed = 0;
      roadHud.time.textContent = formatDuration(0);
      roadHud.barWrap.style.opacity = '0';
      roadHud.barFill.style.width = '0%';
    });
    // Re-render the timer when the language (and therefore number format) changes.
    onLanguageChange(() => {
      lastShown = '';
      roadHud.time.textContent = formatDuration(lastElapsed);
    });
  }

  engine.events.on('level:failed', ({ reason }) => {
    console.info('[boot] level failed', { reason });
    clearAdvance();
    hideLevelBanner();
    showCrashWarning(t(crashMessageKeyForTag(lastCollisionTag)));
  });

  engine.events.on('level:load-failed', ({ levelId, message }) => {
    console.error(`[boot] level "${levelId}" failed: ${message}`);
    if (statusEl) statusEl.textContent = t('boot.loadFailed');
  });

  // --- go ------------------------------------------------------------------
  updateStatus();
  menu.setCurrentLevel(currentLevelId);

  // Welcome first: the screen appears immediately and the level preloads in
  // the background, so "Play" is instant. The loop is NOT running yet.
  try {
    history.replaceState({ screen: 'welcome' }, '');
  } catch {
    /* no history (tests/file://) */
  }
  welcome.show();
  welcome.setBusy(true);
  void engine.loadLevel(currentLevelId).finally(() => {
    if (!engine.isDisposed) welcome.setBusy(false);
  });

  window.addEventListener(
    'pagehide',
    () => {
      clearAdvance();
      welcome.dispose();
      menu.dispose();
      orientationGate.dispose();
      nativeBridge.dispose();
      offLanguageChange();
      touch?.dispose();
      keyboard.dispose();
      engine.dispose();
      void audioSystem.dispose();
    },
    { once: true },
  );

  (globalThis as { __parkEngine?: GameEngine }).__parkEngine = engine;
  (globalThis as { __parkMenu?: GameMenu }).__parkMenu = menu;
  (globalThis as { __parkWelcome?: WelcomeScreen }).__parkWelcome = welcome;
  // Debug/verification hook: switch language from the console or Playwright
  // without loading a second copy of the i18n module.
  (globalThis as { __parkI18n?: unknown }).__parkI18n = {
    t,
    setLanguage,
    getLanguage,
    onLanguageChange,
    formatNumber,
    formatDuration,
    LANGUAGE_INFO,
  };
  (globalThis as { __parkOrientation?: OrientationGate }).__parkOrientation = orientationGate;
  (globalThis as { __parkProgress?: LocalProgressService }).__parkProgress = progress;
  (globalThis as { __parkAudio?: AudioSystem }).__parkAudio = audioSystem;
  (globalThis as { __parkVehicleRegistry?: typeof vehicleRegistry }).__parkVehicleRegistry =
    vehicleRegistry;
}

void boot();
