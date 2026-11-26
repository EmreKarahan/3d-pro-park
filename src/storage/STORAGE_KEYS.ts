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
  /** Local player profile (`PlayerProfile` JSON). Legacy single-profile key. */
  PROFILE: `${STORAGE_NAMESPACE}:profile`,
  /** JSON array of known profile ids. */
  PROFILE_INDEX: `${STORAGE_NAMESPACE}:profile-index`,
  /** Currently active profile id. */
  ACTIVE_PROFILE_ID: `${STORAGE_NAMESPACE}:active-profile`,
  /** Prefix for individual profile records (`profile:<profileId>`). */
  PROFILE_PREFIX: `${STORAGE_NAMESPACE}:profile:`,
  /** Prefix for per-profile progress records (`progress:<profileId>`). */
  PROGRESS_PREFIX: `${STORAGE_NAMESPACE}:progress:`,
  /** Currently selected vehicle id (garage choice). */
  SELECTED_VEHICLE: `${STORAGE_NAMESPACE}:selected-vehicle`,
  /** Custom paint for the selected vehicle (`#rrggbb`). */
  VEHICLE_COLOR: `${STORAGE_NAMESPACE}:vehicle-color`,
  /** Local/remote sync bookkeeping (timestamps, dirty flags). */
  SYNC_STATE: `${STORAGE_NAMESPACE}:sync-state`,
} as const);

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

/** Builds a profile record key, e.g. `profileKeyFor('p-123')`. */
export function profileKeyFor(profileId: string): string {
  return `${STORAGE_KEYS.PROFILE_PREFIX}${profileId}`;
}

/** Builds a per-profile progress key, e.g. `progressKeyFor('p-123')`. */
export function progressKeyFor(profileId: string): string {
  return `${STORAGE_KEYS.PROGRESS_PREFIX}${profileId}`;
}
