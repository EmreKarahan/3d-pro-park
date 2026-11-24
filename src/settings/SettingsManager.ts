import type { StorageProvider } from '../storage/StorageProvider';
import { STORAGE_KEYS } from '../storage/STORAGE_KEYS';
import type { GameSettings } from './types';
import { createDefaultSettings } from './defaults';

/** Recursive partial used for patch-style updates. */
export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

type Primitive = string | number | boolean;

/**
 * Union of every valid dot-path into `GameSettings`,
 * e.g. `"sound.masterVolume"` or `"graphics.quality"`.
 */
export type SettingsPath = {
  [K in keyof GameSettings & string]: GameSettings[K] extends Primitive
    ? K
    : GameSettings[K] extends object
      ? `${K}.${DotPaths<GameSettings[K]>}`
      : never;
}[keyof GameSettings & string];

type DotPaths<T> = {
  [K in keyof T & string]: T[K] extends Primitive
    ? K
    : T[K] extends object
      ? `${K}.${DotPaths<T[K]>}`
      : never;
}[keyof T & string];

/** Resolves the value type at a dot-path, e.g. `number` for `sound.masterVolume`. */
export type SettingsPathValue<P extends string> = PathValue<GameSettings, P>;

type PathValue<T, P extends string> = P extends `${infer Head}.${infer Rest}`
  ? Head extends keyof T
    ? PathValue<T[Head], Rest>
    : never
  : P extends keyof T
    ? T[P]
    : never;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Merges arbitrary stored data over a set of defaults.
 *
 * - Missing groups/fields fall back to defaults.
 * - Fields with the wrong runtime type fall back to defaults.
 * - Unknown keys are dropped (protects against stale/renamed settings).
 * - Never throws: malformed input yields a valid settings object.
 */
export function mergeWithDefaults<T>(defaults: T, stored: unknown): T {
  if (isPlainObject(defaults)) {
    const source = isPlainObject(stored) ? stored : {};
    const merged: Record<string, unknown> = {};
    for (const key of Object.keys(defaults)) {
      merged[key] = mergeWithDefaults(defaults[key], source[key]);
    }
    return merged as T;
  }

  if (typeof stored === typeof defaults) {
    if (typeof defaults === 'number') {
      return (Number.isFinite(stored as number) ? stored : defaults) as T;
    }
    return stored as T;
  }

  return defaults;
}

/** Applies `value` at `segments` on `target`, validating structure and type. */
function assignAtPath(target: unknown, segments: readonly string[], value: unknown): boolean {
  if (segments.length === 0) return false;

  let cursor: unknown = target;
  for (let i = 0; i < segments.length - 1; i += 1) {
    if (!isPlainObject(cursor)) return false;
    const segment = segments[i];
    if (segment === undefined || !Object.prototype.hasOwnProperty.call(cursor, segment)) {
      return false;
    }
    cursor = cursor[segment];
  }

  if (!isPlainObject(cursor)) return false;
  const last = segments[segments.length - 1];
  if (last === undefined || !Object.prototype.hasOwnProperty.call(cursor, last)) return false;

  const current = cursor[last];
  if (typeof current !== typeof value) return false;
  if (typeof current === 'number' && !Number.isFinite(value as number)) return false;

  cursor[last] = value;
  return true;
}

/**
 * Loads, merges, mutates and persists `GameSettings`.
 *
 * Persistence is best-effort: storage failures are logged and never crash
 * the game. In-memory state still updates so the session stays usable.
 */
export class SettingsManager {
  private readonly provider: StorageProvider;
  private current: GameSettings;
  private loadedOnce = false;

  constructor(provider: StorageProvider) {
    this.provider = provider;
    this.current = createDefaultSettings();
  }

  /** Latest in-memory settings (do not mutate; use update/setPath). */
  get value(): Readonly<GameSettings> {
    return this.current;
  }

  /** True once `load()` has run at least once. */
  get isLoaded(): boolean {
    return this.loadedOnce;
  }

  /**
   * Reads stored settings, merges them over defaults and caches the result.
   * Missing, partial, malformed JSON or storage errors all resolve to defaults.
   */
  async load(): Promise<Readonly<GameSettings>> {
    let raw: string | null = null;
    try {
      raw = await this.provider.getItem(STORAGE_KEYS.SETTINGS);
    } catch (error) {
      console.warn('[settings] load: storage read failed, using defaults', error);
    }

    let parsed: unknown = null;
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch (error) {
        console.warn('[settings] load: corrupted JSON, using defaults', error);
      }
    }

    this.current = mergeWithDefaults(createDefaultSettings(), parsed);
    this.loadedOnce = true;
    return this.current;
  }

  /** Persists the current settings. Resolves false when storage rejects the write. */
  async save(): Promise<boolean> {
    try {
      await this.provider.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(this.current));
      return true;
    } catch (error) {
      console.warn('[settings] save failed', error);
      return false;
    }
  }

  /**
   * Deep-merges a partial patch, applies it and persists.
   * Unknown keys and wrong-typed values are ignored by the defaults merge.
   */
  async update(patch: DeepPartial<GameSettings>): Promise<Readonly<GameSettings>> {
    this.current = mergeWithDefaults(this.current, patch);
    await this.save();
    return this.current;
  }

  /**
   * Sets a single value via dot-path and persists.
   *
   * @example await settings.setPath('sound.masterVolume', 0.3);
   */
  async setPath<P extends SettingsPath>(
    path: P,
    value: SettingsPathValue<P>,
  ): Promise<boolean> {
    const segments = path.split('.');
    const next = structuredClone(this.current);

    if (!assignAtPath(next, segments, value)) {
      console.warn(`[settings] setPath: invalid path or value type for "${path}"`);
      return false;
    }

    this.current = next;
    return this.save();
  }

  /** Restores defaults in memory and persists them. */
  async reset(): Promise<Readonly<GameSettings>> {
    this.current = createDefaultSettings();
    await this.save();
    return this.current;
  }
}
