import type { EventBus } from '../core/EventBus';
import { StarCalculator, type StarConfig, type StarResult } from '../progression/StarCalculator';

/**
 * Level scoring (pure logic): converts run time + collisions into 3/2/1 stars
 * using the shared `StarCalculator`, so map rules and this system agree.
 */

export interface ScoreResult {
  /** Elapsed time in milliseconds. */
  timeMs: number;
  /** Total collisions recorded during the run. */
  collisionCount: number;
  /** Final stars 0..3. */
  stars: number;
  /** Full star breakdown (time stars, penalty, floor). */
  detail: StarResult;
}

export interface ScoringSystemOptions {
  /** Star thresholds/penalties. Defaults to `DEFAULT_STAR_CONFIG`. */
  starConfig?: StarConfig;
}

export class ScoringSystem {
  private readonly calculator: StarCalculator;
  private collisions = 0;
  private startedAtMs = 0;
  private finishedAtMs: number | null = null;

  constructor(options: ScoringSystemOptions = {}) {
    this.calculator = new StarCalculator(options.starConfig);
  }

  /** Starts (or restarts) the timer and clears collisions. */
  begin(nowMs = 0): void {
    this.collisions = 0;
    this.startedAtMs = nowMs;
    this.finishedAtMs = null;
  }

  /** Records one collision (idempotent per contact frame is the caller's job). */
  addCollision(): number {
    this.collisions += 1;
    return this.collisions;
  }

  get collisionCount(): number {
    return this.collisions;
  }

  /** Elapsed run time in ms (frozen once finished). */
  elapsedMs(nowMs: number): number {
    const end = this.finishedAtMs ?? nowMs;
    return Math.max(0, end - this.startedAtMs);
  }

  /** Stars for the current run. */
  computeStars(nowMs: number): number {
    return this.finalize(nowMs).stars;
  }

  /** Finalizes and caches the finish time. */
  finalize(nowMs: number): ScoreResult {
    if (this.finishedAtMs === null) this.finishedAtMs = nowMs;
    const timeMs = this.elapsedMs(nowMs);
    const detail = this.calculator.calculate({
      timeSeconds: timeMs / 1000,
      collisions: this.collisions,
    });
    return {
      timeMs,
      collisionCount: this.collisions,
      stars: detail.stars,
      detail,
    };
  }
}

/** Payload emitted on `level:completed` (shared by objective + engine). */
export interface LevelCompletedPayload {
  levelId: string;
  stars: number;
  timeMs: number;
  collisionCount: number;
}

/** Minimal event map the objective needs (avoid a hard EventBus dependency). */
export type LevelCompletedEmitter = EventBus<{ 'level:completed': LevelCompletedPayload }>;
