/**
 * Config-driven 3/2/1 star scoring with a collision penalty.
 *
 * A level result yields a *time score* (3/2/1/0 from `StarConfig` thresholds),
 * then collisions above `freeCollisions` remove stars. A completed level never
 * drops below `minimumStars` (1 by default), so finishing is always rewarded.
 *
 * Reference table (DEFAULT_STAR_CONFIG: 45s / 60s / 90s, 0 free collisions):
 *
 * | Süre (sn) | Çarpışma | Zaman yıldızı | Ceza | Sonuç |
 * |-----------|----------|---------------|------|-------|
 * | 40        | 0        | 3             | 0    | **3** |
 * | 55        | 0        | 2             | 0    | **2** |
 * | 120       | 0        | 0             | 0    | **1** |
 * | 40        | 2        | 3             | -2   | **1** |
 */

export interface StarConfig {
  /** Time in seconds at or under which 3 time-stars are earned. */
  threeStarTime: number;
  /** Time in seconds at or under which 2 time-stars are earned. */
  twoStarTime: number;
  /** Time in seconds at or under which 1 time-star is earned. */
  oneStarTime: number;
  /** Collisions at or below this count are ignored. */
  freeCollisions: number;
  /** Stars removed per collision above `freeCollisions`. */
  collisionPenalty: number;
  /** Floor for a completed level (0 disables the floor). */
  minimumStars: number;
}

export const DEFAULT_STAR_CONFIG: StarConfig = Object.freeze({
  threeStarTime: 45,
  twoStarTime: 60,
  oneStarTime: 90,
  freeCollisions: 0,
  collisionPenalty: 1,
  minimumStars: 1,
});

export const MAX_STARS = 3 as const;

export interface LevelResult {
  /** Completion time in seconds (positive, finite). */
  timeSeconds: number;
  /** Collisions recorded during the run (non-negative integer). */
  collisions: number;
}

export interface StarResult {
  /** Final stars, 0..3. */
  stars: number;
  /** Stars earned from the time threshold alone. */
  timeStars: number;
  /** Stars removed by collisions (>= 0). */
  penalty: number;
  /** True when the time was within `oneStarTime`. */
  withinTimeLimit: boolean;
}

function clampStars(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_STARS, Math.max(0, Math.floor(value)));
}

/** Stars from time thresholds only. */
export function calculateTimeStars(timeSeconds: number, config: StarConfig): number {
  if (!Number.isFinite(timeSeconds) || timeSeconds <= 0) return 0;
  if (timeSeconds <= config.threeStarTime) return 3;
  if (timeSeconds <= config.twoStarTime) return 2;
  if (timeSeconds <= config.oneStarTime) return 1;
  return 0;
}

/** Pure scoring function; safe for invalid numbers (treated as worst case). */
export function calculateStars(result: LevelResult, config: StarConfig = DEFAULT_STAR_CONFIG): StarResult {
  const timeStars = calculateTimeStars(result.timeSeconds, config);
  const collisions = Number.isFinite(result.collisions)
    ? Math.max(0, Math.floor(result.collisions))
    : Number.MAX_SAFE_INTEGER;

  const excess = Math.max(0, collisions - config.freeCollisions);
  const penalty = excess * Math.max(0, config.collisionPenalty);
  const floor = clampStars(config.minimumStars);

  return {
    stars: Math.max(floor, clampStars(timeStars - penalty)),
    timeStars,
    penalty,
    withinTimeLimit: timeStars > 0,
  };
}

/** Thin OO wrapper so phases can inject per-map star tuning. */
export class StarCalculator {
  private readonly config: StarConfig;

  constructor(config: StarConfig = DEFAULT_STAR_CONFIG) {
    this.config = config;
  }

  get starConfig(): Readonly<StarConfig> {
    return this.config;
  }

  calculate(result: LevelResult): StarResult {
    return calculateStars(result, this.config);
  }
}
