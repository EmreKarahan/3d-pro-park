/**
 * Platform-agnostic key/value storage contract.
 *
 * All methods are async so the same interface fits both the browser
 * (`localStorage`, synchronous under the hood) and native Capacitor
 * Preferences (bridge calls are async).
 *
 * Values are strings; callers own serialization (usually JSON).
 */
export interface StorageProvider {
  /** Returns the stored string, or `null` when the key does not exist. */
  getItem(key: string): Promise<string | null>;
  /** Stores (or overwrites) a string value under `key`. */
  setItem(key: string, value: string): Promise<void>;
  /** Deletes a single key. Removing a missing key is a no-op. */
  removeItem(key: string): Promise<void>;
  /** Deletes every key owned by this provider. */
  clear(): Promise<void>;
}

/** Thrown when a provider cannot be used in the current runtime. */
export class StorageUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageUnavailableError';
  }
}
