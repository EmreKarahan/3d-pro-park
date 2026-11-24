/**
 * Central, stable storage key registry.
 *
 * Keys are namespaced so the game never collides with unrelated data that
 * shares the same origin / native preference store. Do not rename existing
 * keys without a migration.
 */
export const STORAGE_NAMESPACE = '3d-pro-park';

export const STORAGE_KEYS = Object.freeze({
  /** User settings (`GameSettings` JSON). */
  SETTINGS: `${STORAGE_NAMESPACE}:settings`,
  /** Local player profile (`PlayerProfile` JSON). */
  PROFILE: `${STORAGE_NAMESPACE}:profile`,
  /** Prefix for per-map/per-level progress records. */
  PROGRESS_PREFIX: `${STORAGE_NAMESPACE}:progress:`,
  /** Local/remote sync bookkeeping (timestamps, dirty flags). */
  SYNC_STATE: `${STORAGE_NAMESPACE}:sync-state`,
} as const);

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

/** Builds a namespaced progress key, e.g. `progressKeyFor('city-01')`. */
export function progressKeyFor(id: string): string {
  return `${STORAGE_KEYS.PROGRESS_PREFIX}${id}`;
}
