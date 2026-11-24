import type { StorageProvider } from './StorageProvider';
import { StorageUnavailableError } from './StorageProvider';

/**
 * Type-only reference to the Capacitor Preferences plugin.
 *
 * The package is intentionally NOT installed yet (Phase 8 adds native
 * dependencies), so the module is resolved lazily at runtime and the type
 * import is ignored by the compiler until then. Nothing from the plugin ends
 * up in the web bundle.
 */
// @ts-ignore -- @capacitor/preferences is installed in Phase 8.
import type { Preferences as PreferencesPlugin } from '@capacitor/preferences';

/** Minimal shape of the Capacitor global injected by the native runtime. */
interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

const PREFERENCES_MODULE_ID = '@capacitor/preferences';

let pluginPromise: Promise<PreferencesPlugin> | null = null;

function getCapacitorGlobal(): CapacitorGlobal | undefined {
  return (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
}

/** True when running inside a Capacitor native shell (iOS/Android). */
export function isCapacitorNativeRuntime(): boolean {
  const capacitor = getCapacitorGlobal();
  if (!capacitor || typeof capacitor.isNativePlatform !== 'function') return false;
  try {
    return capacitor.isNativePlatform() === true;
  } catch {
    return false;
  }
}

async function resolvePreferencesPlugin(): Promise<PreferencesPlugin> {
  if (!isCapacitorNativeRuntime()) {
    throw new StorageUnavailableError('Capacitor Preferences requires a native runtime');
  }
  if (!pluginPromise) {
    // Variable specifier + @vite-ignore: keeps Vite from trying to bundle a
    // dependency that is not installed in the web build.
    pluginPromise = import(/* @vite-ignore */ PREFERENCES_MODULE_ID)
      .then((module: unknown) => {
        const plugin = (module as { Preferences?: PreferencesPlugin }).Preferences;
        if (!plugin) {
          throw new StorageUnavailableError('Capacitor Preferences plugin is not registered');
        }
        return plugin;
      })
      .catch((error: unknown) => {
        pluginPromise = null;
        throw new StorageUnavailableError(
          `Capacitor Preferences could not be loaded: ${String(error)}`,
        );
      });
  }
  return pluginPromise;
}

/**
 * Native storage backed by `@capacitor/preferences`.
 *
 * Safe to instantiate on web: every call checks the native runtime first and
 * fails with `StorageUnavailableError` instead of crashing. Callers should
 * fall back to `LocalStorageProvider` (see `createStorageProvider` usage in
 * later phases).
 */
export class CapacitorPreferencesProvider implements StorageProvider {
  /** Synchronous capability probe (no plugin load). */
  static get isNative(): boolean {
    return isCapacitorNativeRuntime();
  }

  /** True when the plugin can actually be imported in this runtime. */
  async isAvailable(): Promise<boolean> {
    try {
      await resolvePreferencesPlugin();
      return true;
    } catch {
      return false;
    }
  }

  async getItem(key: string): Promise<string | null> {
    const preferences = await resolvePreferencesPlugin();
    try {
      const result = await preferences.get({ key });
      return result.value ?? null;
    } catch (error) {
      console.warn('[storage] Preferences.get failed', { key, error });
      return null;
    }
  }

  async setItem(key: string, value: string): Promise<void> {
    const preferences = await resolvePreferencesPlugin();
    try {
      await preferences.set({ key, value });
    } catch (error) {
      console.warn('[storage] Preferences.set failed', { key, error });
      throw error;
    }
  }

  async removeItem(key: string): Promise<void> {
    const preferences = await resolvePreferencesPlugin();
    try {
      await preferences.remove({ key });
    } catch (error) {
      console.warn('[storage] Preferences.remove failed', { key, error });
    }
  }

  async clear(): Promise<void> {
    const preferences = await resolvePreferencesPlugin();
    try {
      await preferences.clear();
    } catch (error) {
      console.warn('[storage] Preferences.clear failed', { error });
    }
  }
}
