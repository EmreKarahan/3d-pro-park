import type { LevelCompletedPayload, ScoringSystem } from './ScoringSystem';

/**
 * "Park in the slot" objective (pure logic).
 *
 * Progress fills only while the vehicle is inside the slot *and* aligned with
 * the slot heading. Leaving (or misaligning) drains progress, so a player must
 * settle in and hold. When `requiredSecondsInside` elapses the objective emits
 * `level:completed` once.
 */

export interface ParkingObjectiveConfig {
  /** Slot center in world space. */
  spotPos: { x: number; z: number };
  /** Required heading in radians (0 = facing -Z). */
  headingY: number;
  /** Max center distance from `spotPos` to count as inside (world units). */
  posTolerance: number;
  /** Max |heading - headingY| in degrees to count as aligned. */
  angleToleranceDeg: number;
  /** Seconds that must be spent inside + aligned. */
  requiredSecondsInside: number;
  /** How fast progress drains per second when outside. Default 1 = full speed. */
  drainRate?: number;
}

/** Minimal vehicle view the objective needs (structural, no Three.js). */
export interface ParkingVehicleState {
  x: number;
  z: number;
  heading: number;
  /** Signed speed in km/h; used to require a (near) stop optional. */
  speed?: number;
}

export interface ParkingObjectiveState {
  /** 0..1 fill ratio. */
  progress: number;
  /** Seconds accumulated inside the slot. */
  insideSeconds: number;
  /** Within position tolerance. */
  inRange: boolean;
  /** Within angle tolerance. */
  aligned: boolean;
  /** `inRange && aligned`. */
  inside: boolean;
  angleErrorDeg: number;
  distance: number;
  completed: boolean;
  /** Seconds elapsed since reset. */
  elapsedSeconds: number;
}

/** Minimal emitter surface (lets the engine's EventBus satisfy it directly). */
export interface LevelEventSink {
  emit(event: 'level:completed', payload: LevelCompletedPayload): void;
}

export interface ParkingObjectiveOptions {
  levelId: string;
  events: LevelEventSink;
  /** Scoring used for the completion payload. Defaults to a 1-star stub. */
  scoring?: Pick<ScoringSystem, 'finalize'>;
  /** Live collision count provider (for the completion payload). */
  collisionCount?: () => number;
}

/** Smallest signed difference between two angles, in radians. */
export function angleDifference(a: number, b: number): number {
  let diff = a - b;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export class ParkingObjective {
  readonly config: ParkingObjectiveConfig;
  private readonly levelId: string;
  private readonly events: LevelEventSink;
  private readonly scoring: Pick<ScoringSystem, 'finalize'> | undefined;
  private readonly collisionCount: () => number;

  private insideSeconds = 0;
  private elapsedSeconds = 0;
  private completed = false;
  private last: ParkingObjectiveState;

  constructor(config: ParkingObjectiveConfig, options: ParkingObjectiveOptions) {
    this.config = config;
    this.levelId = options.levelId;
    this.events = options.events;
    this.scoring = options.scoring;
    this.collisionCount = options.collisionCount ?? (() => 0);
    this.last = this.emptyState();
  }

  /** Latest state snapshot. */
  get state(): ParkingObjectiveState {
    return this.last;
  }

  /** True once the required hold time was reached. */
  get isCompleted(): boolean {
    return this.completed;
  }

  /** Restarts the objective (level retry). */
  reset(): void {
    this.insideSeconds = 0;
    this.elapsedSeconds = 0;
    this.completed = false;
    this.last = this.emptyState();
  }

  /**
   * Advances the objective. Returns the (reused) state object.
   */
  update(dt: number, vehicle: ParkingVehicleState): ParkingObjectiveState {
    if (!(dt > 0) || !Number.isFinite(dt)) return this.last;

    const config = this.config;
    this.elapsedSeconds += dt;

    const dx = vehicle.x - config.spotPos.x;
    const dz = vehicle.z - config.spotPos.z;
    const distance = Math.hypot(dx, dz);
    const inRange = distance <= config.posTolerance;

    const angleErrorDeg = Math.abs(
      (angleDifference(vehicle.heading, config.headingY) * 180) / Math.PI,
    );
    const aligned = angleErrorDeg <= config.angleToleranceDeg;
    const inside = inRange && aligned;

    if (inside) {
      this.insideSeconds = Math.min(
        config.requiredSecondsInside,
        this.insideSeconds + dt,
      );
    } else {
      const drain = (config.drainRate ?? 1) * dt;
      this.insideSeconds = Math.max(0, this.insideSeconds - drain);
    }

    const progress = clamp01(this.insideSeconds / Math.max(0.0001, config.requiredSecondsInside));

    this.last = {
      progress,
      insideSeconds: this.insideSeconds,
      inRange,
      aligned,
      inside,
      angleErrorDeg,
      distance,
      completed: this.completed,
      elapsedSeconds: this.elapsedSeconds,
    };

    if (!this.completed && this.insideSeconds >= config.requiredSecondsInside) {
      this.completed = true;
      this.last.completed = true;

      const timeMs = Math.round(this.elapsedSeconds * 1000);
      const collisions = Math.max(0, Math.floor(this.collisionCount()));
      const stars = this.scoring
        ? this.scoring.finalize(timeMs).stars
        : 1;

      this.events.emit('level:completed', {
        levelId: this.levelId,
        stars,
        timeMs,
        collisionCount: collisions,
      });
    }

    return this.last;
  }

  private emptyState(): ParkingObjectiveState {
    return {
      progress: 0,
      insideSeconds: 0,
      inRange: false,
      aligned: false,
      inside: false,
      angleErrorDeg: 180,
      distance: Number.POSITIVE_INFINITY,
      completed: false,
      elapsedSeconds: 0,
    };
  }
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
