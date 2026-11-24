import type { StorageProvider } from '../storage/StorageProvider';

/**
 * Test double for `StorageProvider`.
 *
 * Backed by a `Map` so tests never touch `localStorage`/Capacitor and each
 * test file stays independent. Optionally seeded with raw values.
 */
export class InMemoryStorageProvider implements StorageProvider {
  private readonly items: Map<string, string>;

  constructor(seed: Record<string, string> = {}) {
    this.items = new Map(Object.entries(seed));
  }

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

  /** Number of stored keys. */
  get size(): number {
    return this.items.size;
  }

  /** True when the key is present. */
  has(key: string): boolean {
    return this.items.has(key);
  }

  /** Raw stored value, bypassing the async API (assertion helper). */
  peek(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  /** Every stored key, in insertion order. */
  keys(): string[] {
    return [...this.items.keys()];
  }
}
