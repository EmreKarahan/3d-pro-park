import type { StorageProvider } from '../storage/StorageProvider';
import { LocalStorageProvider } from '../storage/LocalStorageProvider';
import { CapacitorPreferencesProvider } from '../storage/CapacitorPreferencesProvider';

export type StorageKind = 'preferences' | 'local-storage' | 'memory';

export interface StorageFactoryOptions {
  /** Force a specific backend (mainly for tests). */
  forceKind?: StorageKind;
  /** Custom `Storage` used by LocalStorageProvider (tests). */
  webStorage?: Storage;
}

/** Minimal in-memory fallback used when no browser storage is usable. */
class MemoryStorageProvider implements StorageProvider {
  private readonly items = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.items.get(key) ?? null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.items.set(key, value);
  }

  async removeItem(key: string): Promise<void> {
    this.items.delete(key);
  }

  async clear(): Promise<void> {
    this.items.clear();
  }
}

function createMemoryProvider(): StorageProvider {
  console.warn('[storage] using in-memory storage; data will not persist');
  return new MemoryStorageProvider();
}

function createLocalProvider(webStorage?: Storage): StorageProvider {
  const provider = new LocalStorageProvider(webStorage);
  return provider.isAvailable ? provider : createMemoryProvider();
}

/**
 * Synchronous factory: picks the native Preferences provider whenever the
 * Capacitor runtime is detected, otherwise browser localStorage (with an
 * in-memory fallback). The Preferences provider itself no-ops safely if the
 * plugin is missing at runtime.
 */
export function createStorageProvider(options: StorageFactoryOptions = {}): StorageProvider {
  if (options.forceKind === 'memory') return createMemoryProvider();
  if (options.forceKind === 'local-storage') return createLocalProvider(options.webStorage);
  if (options.forceKind === 'preferences') return createMemoryProviderIfWeb();

  if (CapacitorPreferencesProvider.isNative) {
    return new CapacitorPreferencesProvider();
  }
  return createLocalProvider(options.webStorage);
}

/**
 * Async factory: verifies the Preferences plugin is actually importable
 * before selecting it, so a partially configured native shell never loses
 * writes. Recommended for app boot.
 */
export async function resolveStorageProvider(
  options: StorageFactoryOptions = {},
): Promise<StorageProvider> {
  if (options.forceKind === 'memory') return createMemoryProvider();
  if (options.forceKind === 'local-storage') return createLocalProvider(options.webStorage);

  const preferences = new CapacitorPreferencesProvider();
  if (await preferences.isAvailable()) return preferences;

  if (options.forceKind === 'preferences') return createMemoryProvider();
  return createLocalProvider(options.webStorage);
}

/** Preferences were forced outside a native runtime: never select it blindly. */
function createMemoryProviderIfWeb(): StorageProvider {
  return createMemoryProvider();
}

/** Human-readable backend label for debug HUD / logs. */
export function describeStorage(provider: StorageProvider): string {
  if (provider instanceof CapacitorPreferencesProvider) return 'capacitor-preferences';
  if (provider instanceof LocalStorageProvider) return 'local-storage';
  if (provider instanceof MemoryStorageProvider) return 'memory';
  return 'unknown';
}
