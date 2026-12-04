/**
 * Thin, safety-first wrapper around native Capacitor plugins.
 *
 * The plugin packages are installed in Phase 8, so every call here:
 * 1. checks the Capacitor native runtime,
 * 2. lazily imports the plugin (never bundled into the web build),
 * 3. swallows failures and behaves as a no-op.
 *
 * Type-only shapes below mirror the official plugin APIs (Phase 8 can switch
 * these to real imports once the packages exist).
 */

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

interface ScreenOrientationPlugin {
  lock(options: { orientation: OrientationLockType }): Promise<void>;
  unlock(): Promise<void>;
}

interface StatusBarPlugin {
  hide(): Promise<void>;
  show(): Promise<void>;
  setOverlaysWebView(options: { overlay: boolean }): Promise<void>;
  setStyle(options: { style: 'DARK' | 'LIGHT' | 'DEFAULT' }): Promise<void>;
}

interface HapticsPlugin {
  impact(options: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }): Promise<void>;
  notification(options: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }): Promise<void>;
  vibrate(options: { duration: number }): Promise<void>;
}

type AppStateEvent = 'resume' | 'pause' | 'appStateChange' | 'backButton';

interface AppPlugin {
  addListener(
    event: AppStateEvent,
    // Capacitor passes a different payload per event (none / {isActive} /
    // {canGoBack}); the wrapper below gives each caller its typed view.
    listener: (payload: never) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  /** Android/iOS: closes the app (no-op / unsupported on iOS by policy). */
  exitApp(): Promise<void>;
}

type OrientationLockType =
  | 'portrait'
  | 'landscape'
  | 'portrait-primary'
  | 'portrait-secondary'
  | 'landscape-primary'
  | 'landscape-secondary'
  | 'any';

export type HapticStrength = 'light' | 'medium' | 'heavy';

const PLUGIN_IDS = {
  screenOrientation: '@capacitor/screen-orientation',
  statusBar: '@capacitor/status-bar',
  haptics: '@capacitor/haptics',
  app: '@capacitor/app',
} as const;

const pluginCache = new Map<string, Promise<unknown | null>>();

function getCapacitor(): CapacitorGlobal | undefined {
  return (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
}

/** True inside a Capacitor iOS/Android shell. */
export function isNativeRuntime(): boolean {
  const capacitor = getCapacitor();
  if (!capacitor || typeof capacitor.isNativePlatform !== 'function') return false;
  try {
    return capacitor.isNativePlatform() === true;
  } catch {
    return false;
  }
}

async function loadPlugin<T>(pluginId: string): Promise<T | null> {
  if (!isNativeRuntime()) return null;

  const cached = pluginCache.get(pluginId);
  if (cached) return (await cached) as T | null;

  const pending = import(/* @vite-ignore */ pluginId)
    .then((module: unknown) => {
      // Capacitor modules export the plugin object by name (camelCase id).
      const record = module as Record<string, unknown>;
      const exported = Object.values(record).find(
        (value) => typeof value === 'object' && value !== null,
      );
      return exported ?? null;
    })
    .catch((error: unknown) => {
      console.debug(`[native] plugin "${pluginId}" unavailable`, error);
      // Allow a later retry (e.g. after a hot reload in a dev shell).
      pluginCache.delete(pluginId);
      return null;
    });

  pluginCache.set(pluginId, pending);
  return (await pending) as T | null;
}

export interface NativeBridgeOptions {
  /** Lock to landscape on `init()`. Default true (game is landscape-only). */
  lockLandscape?: boolean;
  /** Hide the status bar on `init()`. Default true. */
  hideStatusBar?: boolean;
  /** Haptic strength used by `vibrate()` default. */
  hapticStrength?: HapticStrength;
}

/**
 * Native platform facade. On web every method resolves to a harmless no-op.
 */
export class NativeBridge {
  private readonly removeHandle: Array<() => void> = [];
  private readonly options: Required<NativeBridgeOptions>;
  private initialized = false;

  constructor(options: NativeBridgeOptions = {}) {
    this.options = {
      lockLandscape: options.lockLandscape ?? true,
      hideStatusBar: options.hideStatusBar ?? true,
      hapticStrength: options.hapticStrength ?? 'light',
    };
  }

  /** Synchronous capability probe. */
  get isNative(): boolean {
    return isNativeRuntime();
  }

  /** Current platform name (`web`, `ios`, `android`). */
  get platform(): string {
    const capacitor = getCapacitor();
    try {
      return capacitor?.getPlatform?.() ?? 'web';
    } catch {
      return 'web';
    }
  }

  /** Applies orientation + status bar defaults. Safe to call repeatedly. */
  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    if (!this.isNative) return;
    if (this.options.lockLandscape) await this.lockLandscape();
    if (this.options.hideStatusBar) await this.setStatusBarVisible(false);
  }

  /** Locks the game to landscape orientation. */
  async lockLandscape(): Promise<void> {
    const plugin = await loadPlugin<ScreenOrientationPlugin>(PLUGIN_IDS.screenOrientation);
    if (!plugin) return;
    try {
      await plugin.lock({ orientation: 'landscape' });
    } catch (error) {
      console.debug('[native] lockLandscape failed', error);
    }
  }

  /** Restores free rotation (e.g. for a legal/credits screen). */
  async unlockOrientation(): Promise<void> {
    const plugin = await loadPlugin<ScreenOrientationPlugin>(PLUGIN_IDS.screenOrientation);
    if (!plugin) return;
    try {
      await plugin.unlock();
    } catch (error) {
      console.debug('[native] unlockOrientation failed', error);
    }
  }

  /** Shows or hides the native status bar. */
  async setStatusBarVisible(visible: boolean): Promise<void> {
    const plugin = await loadPlugin<StatusBarPlugin>(PLUGIN_IDS.statusBar);
    if (!plugin) return;
    try {
      await plugin.setOverlaysWebView({ overlay: true });
      if (visible) await plugin.show();
      else await plugin.hide();
    } catch (error) {
      console.debug('[native] setStatusBarVisible failed', error);
    }
  }

  /** Sets status bar icon contrast for dark/light backgrounds. */
  async setStatusBarStyle(style: 'DARK' | 'LIGHT' | 'DEFAULT'): Promise<void> {
    const plugin = await loadPlugin<StatusBarPlugin>(PLUGIN_IDS.statusBar);
    if (!plugin) return;
    try {
      await plugin.setStyle({ style });
    } catch (error) {
      console.debug('[native] setStatusBarStyle failed', error);
    }
  }

  /**
   * Fire-and-forget haptic tick. `number` = duration in ms (Android),
   * string = impact strength (iOS).
   */
  async vibrate(strength: HapticStrength | number = this.options.hapticStrength): Promise<void> {
    const plugin = await loadPlugin<HapticsPlugin>(PLUGIN_IDS.haptics);
    if (!plugin) return;
    try {
      if (typeof strength === 'number') {
        await plugin.vibrate({ duration: Math.max(0, Math.round(strength)) });
      } else {
        const style = strength.toUpperCase() as 'LIGHT' | 'MEDIUM' | 'HEAVY';
        await plugin.impact({ style });
      }
    } catch (error) {
      console.debug('[native] vibrate failed', error);
    }
  }

  /** Success/warning/error haptic pattern. */
  async notifyHaptic(type: 'SUCCESS' | 'WARNING' | 'ERROR'): Promise<void> {
    const plugin = await loadPlugin<HapticsPlugin>(PLUGIN_IDS.haptics);
    if (!plugin) return;
    try {
      await plugin.notification({ type });
    } catch (error) {
      console.debug('[native] notifyHaptic failed', error);
    }
  }

  /** Registers a resume handler. Returns an unsubscribe function. */
  async onResume(listener: () => void): Promise<() => void> {
    return this.addAppListener('resume', () => listener());
  }

  /** Registers a pause handler. Returns an unsubscribe function. */
  async onPause(listener: () => void): Promise<() => void> {
    return this.addAppListener('pause', () => listener());
  }

  /**
   * Android hardware back button. The listener is called on every press; the
   * caller decides whether to navigate, confirm or exit.
   */
  async onBackButton(listener: () => void): Promise<() => void> {
    return this.addAppListener('backButton', () => listener());
  }

  /**
   * Foreground/background changes (`appStateChange`). Used to pause the game
   * loop and audio when the user leaves the app, and resume on return.
   */
  async onAppStateChange(listener: (isActive: boolean) => void): Promise<() => void> {
    return this.addAppListener('appStateChange', (payload) => {
      const active = (payload as { isActive?: boolean } | null)?.isActive;
      listener(active !== false);
    });
  }

  /**
   * Asks the OS to close the app. Only meaningful inside a Capacitor shell:
   * Android honours it, iOS treats programmatic termination as unsupported
   * (the platform itself refuses), and plain browsers always return `false`.
   */
  async exitApp(): Promise<boolean> {
    if (!this.isNative) return false;
    const plugin = await loadPlugin<AppPlugin>(PLUGIN_IDS.app);
    if (!plugin || typeof plugin.exitApp !== 'function') return false;
    try {
      await plugin.exitApp();
      return true;
    } catch (error) {
      console.debug('[native] exitApp failed', error);
      return false;
    }
  }

  private async addAppListener(
    event: AppStateEvent,
    listener: (payload: unknown) => void,
  ): Promise<() => void> {
    const noop = (): void => {};
    const plugin = await loadPlugin<AppPlugin>(PLUGIN_IDS.app);
    if (!plugin) return noop;

    try {
      const handle = await plugin.addListener(event, ((payload: unknown) => {
        try {
          listener(payload);
        } catch (error) {
          console.warn(`[native] ${event} listener failed`, error);
        }
      }) as (payload: never) => void);
      const remove = (): void => {
        void handle.remove().catch(() => undefined);
      };
      this.removeHandle.push(remove);
      return remove;
    } catch (error) {
      console.debug(`[native] on${event} failed`, error);
      return noop;
    }
  }

  /** Detaches every registered app-state listener. */
  dispose(): void {
    while (this.removeHandle.length > 0) {
      this.removeHandle.pop()?.();
    }
    this.initialized = false;
  }
}

/** Shared default instance for the app shell. */
export const nativeBridge = new NativeBridge();
