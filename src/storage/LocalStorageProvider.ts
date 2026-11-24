import type { StorageProvider } from './StorageProvider';
import { StorageUnavailableError } from './StorageProvider';
import { STORAGE_NAMESPACE } from './STORAGE_KEYS';

/**
 * Browser storage backed by `window.localStorage`.
 *
 * `localStorage` can throw (Safari private mode, disabled cookies, quota),
 * so every access is guarded and never crashes the caller.
 */
export class LocalStorageProvider implements StorageProvider {
  private readonly storage: Storage | null;

  constructor(storage?: Storage) {
    this.storage = storage ?? LocalStorageProvider.resolveStorage();
  }

  /** True when a usable `localStorage` instance was found. */
  get isAvailable(): boolean {
    return this.storage !== null;
  }

  async getItem(key: string): Promise<string | null> {
    const storage = this.storage;
    if (!storage) return null;
    try {
      return storage.getItem(key);
    } catch (error) {
      console.warn('[storage] localStorage.getItem failed', { key, error });
      return null;
    }
  }

  async setItem(key: string, value: string): Promise<void> {
    const storage = this.storage;
    if (!storage) {
      throw new StorageUnavailableError('localStorage is not available');
    }
    try {
      storage.setItem(key, value);
    } catch (error) {
      console.warn('[storage] localStorage.setItem failed', { key, error });
      throw error;
    }
  }

  async removeItem(key: string): Promise<void> {
    const storage = this.storage;
    if (!storage) return;
    try {
      storage.removeItem(key);
    } catch (error) {
      console.warn('[storage] localStorage.removeItem failed', { key, error });
    }
  }

  /**
   * Clears every namespace-owned key. Anything else in `localStorage`
   * (other apps on the same origin) is left untouched.
   */
  async clear(): Promise<void> {
    const storage = this.storage;
    if (!storage) return;
    try {
      const doomed: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key && key.startsWith(`${STORAGE_NAMESPACE}:`)) doomed.push(key);
      }
      for (const key of doomed) storage.removeItem(key);
    } catch (error) {
      console.warn('[storage] localStorage.clear failed', { error });
    }
  }

  private static resolveStorage(): Storage | null {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      // Probe once: some embedded webviews expose the object but throw on use.
      const probeKey = '__3d_pro_park_probe__';
      window.localStorage.setItem(probeKey, '1');
      window.localStorage.removeItem(probeKey);
      return window.localStorage;
    } catch (error) {
      console.warn('[storage] localStorage unavailable, using in-memory fallback', { error });
      return null;
    }
  }
}
