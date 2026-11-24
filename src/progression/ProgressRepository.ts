import type { StorageProvider } from '../storage/StorageProvider';
import { progressKeyFor } from '../storage/STORAGE_KEYS';
import {
  MAX_STARS,
  StarCalculator,
  type LevelResult,
  type StarConfig,
} from './StarCalculator';

/** Per-level best result. */
export interface LevelProgress {
  levelId: string;
  /** Best stars (0..3). */
  stars: number;
  /** Best completion time in seconds, or `null` when never completed. */
  bestTime: number | null;
  /** Fewest collisions across completed runs, or `null` when never completed. */
  bestCollisions: number | null;
  /** Total attempts (including unfinished runs when reported). */
  attempts: number;
  completedAt: string | null;
  updatedAt: string;
}

/** Everything persisted per profile under one storage key. */
export interface ProfileProgress {
  profileId: string;
  levels: Record<string, LevelProgress>;
  /** Sum of best stars across levels; always recalculated from `levels`. */
  totalStars: number;
  updatedAt: string;
}

export interface ProgressRepositoryOptions {
  /** Star tuning injected per map/phase. Defaults to DEFAULT_STAR_CONFIG. */
  starConfig?: StarConfig;
  /** Injectable clock for deterministic tests. */
  now?: () => Date;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Creates an empty progress record. */
export function emptyProgress(profileId: string, now = new Date()): ProfileProgress {
  return {
    profileId,
    levels: {},
    totalStars: 0,
    updatedAt: now.toISOString(),
  };
}

function sanitizeLevel(levelId: string, value: unknown, fallbackTimestamp: string): LevelProgress | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;

  const stars = isFiniteNumber(raw['stars'])
    ? Math.min(MAX_STARS, Math.max(0, Math.floor(raw['stars'])))
    : 0;
  const bestTime = isFiniteNumber(raw['bestTime']) && raw['bestTime'] > 0 ? raw['bestTime'] : null;
  const bestCollisions = isFiniteNumber(raw['bestCollisions']) && raw['bestCollisions'] >= 0
    ? Math.floor(raw['bestCollisions'])
    : null;
  const attempts = isFiniteNumber(raw['attempts'])
    ? Math.max(0, Math.floor(raw['attempts']))
    : 0;

  return {
    levelId,
    stars,
    bestTime,
    bestCollisions,
    attempts,
    completedAt: typeof raw['completedAt'] === 'string' ? raw['completedAt'] : null,
    updatedAt: typeof raw['updatedAt'] === 'string' ? raw['updatedAt'] : fallbackTimestamp,
  };
}

function sumStars(levels: Record<string, LevelProgress>): number {
  return Object.values(levels).reduce((total, level) => total + level.stars, 0);
}

/**
 * Normalizes arbitrary parsed data into a valid `ProfileProgress`.
 * Never throws; unknown levels and malformed fields are dropped/defaulted.
 */
export function sanitizeProfileProgress(
  profileId: string,
  value: unknown,
  now = new Date(),
): ProfileProgress {
  const updatedAt = now.toISOString();
  if (typeof value !== 'object' || value === null) {
    return emptyProgress(profileId, now);
  }

  const raw = value as Record<string, unknown>;
  const rawLevels =
    typeof raw['levels'] === 'object' && raw['levels'] !== null
      ? (raw['levels'] as Record<string, unknown>)
      : {};

  const levels: Record<string, LevelProgress> = {};
  for (const [levelId, levelValue] of Object.entries(rawLevels)) {
    if (!levelId) continue;
    const level = sanitizeLevel(levelId, levelValue, updatedAt);
    if (level) levels[levelId] = level;
  }

  return {
    profileId,
    levels,
    totalStars: sumStars(levels),
    updatedAt: typeof raw['updatedAt'] === 'string' ? raw['updatedAt'] : updatedAt,
  };
}

/**
 * Reads/writes per-profile progress under `progress:<profileId>`.
 *
 * `completeLevel` merges a run into the best-known result:
 * - stars: max(existing, new)
 * - bestTime: min(existing, new)
 * - bestCollisions: min(existing, new)
 * - totalStars: recomputed from every level (never trusted from storage)
 */
export class ProgressRepository {
  private readonly provider: StorageProvider;
  private readonly starCalculator: StarCalculator;
  private readonly now: () => Date;

  constructor(provider: StorageProvider, options: ProgressRepositoryOptions = {}) {
    this.provider = provider;
    this.starCalculator = new StarCalculator(options.starConfig);
    this.now = options.now ?? (() => new Date());
  }

  /** Loads progress for a profile; returns an empty record when absent/corrupt. */
  async get(profileId: string): Promise<ProfileProgress> {
    if (!profileId) return emptyProgress('', this.now());
    try {
      const raw = await this.provider.getItem(progressKeyFor(profileId));
      if (!raw) return emptyProgress(profileId, this.now());
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch (error) {
        console.warn('[progress] corrupt JSON, resetting', { profileId, error });
        return emptyProgress(profileId, this.now());
      }
      return sanitizeProfileProgress(profileId, parsed, this.now());
    } catch (error) {
      console.warn('[progress] read failed, using empty progress', { profileId, error });
      return emptyProgress(profileId, this.now());
    }
  }

  /** Persists progress, recalculating `totalStars` first. */
  async save(progress: ProfileProgress): Promise<ProfileProgress> {
    const normalized: ProfileProgress = {
      ...progress,
      totalStars: sumStars(progress.levels),
    };
    await this.provider.setItem(progressKeyFor(progress.profileId), JSON.stringify(normalized));
    return normalized;
  }

  /** Overwrites stored progress (used by recovery imports). */
  async replace(profileId: string, value: unknown): Promise<ProfileProgress> {
    const normalized = sanitizeProfileProgress(profileId, value, this.now());
    return this.save(normalized);
  }

  /**
   * Records a completed level and returns the updated progress.
   *
   * @example
   * await progress.completeLevel(profile.profileId, 'city-01', { timeSeconds: 55, collisions: 0 });
   */
  async completeLevel(
    profileId: string,
    levelId: string,
    result: LevelResult,
  ): Promise<ProfileProgress> {
    const progress = await this.get(profileId);
    const timestamp = this.now().toISOString();
    const existing = progress.levels[levelId];
    const starResult = this.starCalculator.calculate(result);

    const bestTime =
      existing?.bestTime !== null && existing?.bestTime !== undefined
        ? Math.min(existing.bestTime, result.timeSeconds)
        : result.timeSeconds;
    const bestCollisions =
      existing?.bestCollisions !== null && existing?.bestCollisions !== undefined
        ? Math.min(existing.bestCollisions, Math.max(0, Math.floor(result.collisions)))
        : Math.max(0, Math.floor(result.collisions));

    const level: LevelProgress = {
      levelId,
      stars: Math.max(existing?.stars ?? 0, starResult.stars),
      bestTime,
      bestCollisions,
      attempts: (existing?.attempts ?? 0) + 1,
      completedAt: existing?.completedAt ?? timestamp,
      updatedAt: timestamp,
    };

    const levels = { ...progress.levels, [levelId]: level };
    return this.save({
      profileId,
      levels,
      totalStars: sumStars(levels),
      updatedAt: timestamp,
    });
  }
}
