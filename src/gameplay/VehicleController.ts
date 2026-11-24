import { APP_CONFIG } from '../config/appConfig';
import type { GameInputState } from '../input/types';
import type { VehicleDef, VehicleHandling } from '../content/cars/types';

/**
 * Deterministic vehicle physics (pure logic, no Three.js).
 *
 * - Runs on the engine's fixed 1/60 s step, so results are reproducible.
 * - Reuses the passed-in state object every frame (no per-frame allocation).
 * - Speeds are authored in km/h; positions use world units via
 *   `APP_CONFIG.WORLD_SPEED_SCALE` (0.28 ⇒ calmer, mobile-friendly motion).
 */

/** Meters per second per km/h. */
const KMH_TO_MS = 1 / 3.6;
/** Reverse speed as a fraction of `maxSpeed`. */
const REVERSE_RATIO = 0.4;

export interface VehicleState {
  /** World-space position. */
  x: number;
  y: number;
  z: number;
  /** Signed forward speed in km/h (negative = reversing). */
  speed: number;
  /** Heading in radians (0 = facing -Z, matching Three.js default forward). */
  heading: number;
  /** Forward unit vector components (cached for consumers). */
  forwardX: number;
  forwardZ: number;
}

export interface VehicleControllerOptions {
  /** km/h -> world units scale. Defaults to `APP_CONFIG.WORLD_SPEED_SCALE`. */
  worldSpeedScale?: number;
  /** Starting position. */
  spawn?: { x: number; z: number; heading: number };
}

/** km/h -> world units per second. */
export function kmhToWorldUnits(kmh: number, worldSpeedScale = APP_CONFIG.WORLD_SPEED_SCALE): number {
  return kmh * KMH_TO_MS * worldSpeedScale;
}

/** World units per second -> km/h. */
export function worldUnitsToKmh(units: number, worldSpeedScale = APP_CONFIG.WORLD_SPEED_SCALE): number {
  return (units / worldSpeedScale) * 3.6;
}

function sign(value: number): number {
  return value > 0 ? 1 : value < 0 ? -1 : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export class VehicleController {
  readonly handling: VehicleHandling;
  readonly worldSpeedScale: number;

  /** Reusable state object (kept across frames). */
  readonly state: VehicleState = {
    x: 0,
    y: 0,
    z: 0,
    speed: 0,
    heading: 0,
    forwardX: 0,
    forwardZ: -1,
  };

  /** Smoothed steering, -1..1. */
  private steer = 0;

  constructor(handling: VehicleHandling, options: VehicleControllerOptions = {}) {
    this.handling = handling;
    this.worldSpeedScale = options.worldSpeedScale ?? APP_CONFIG.WORLD_SPEED_SCALE;

    const spawn = options.spawn;
    if (spawn) {
      this.state.x = spawn.x;
      this.state.z = spawn.z;
      this.state.heading = spawn.heading;
    }
    this.refreshForward();
  }

  /** Resets position/speed/steering (level restart). */
  reset(spawn?: { x: number; z: number; heading: number }): VehicleState {
    this.state.speed = 0;
    this.steer = 0;
    if (spawn) {
      this.state.x = spawn.x;
      this.state.z = spawn.z;
      this.state.heading = spawn.heading;
    }
    this.state.y = 0;
    this.refreshForward();
    return this.state;
  }

  /** Clamps position after a collision resolution / world bounds. */
  setPosition(x: number, z: number, heading = this.state.heading): VehicleState {
    this.state.x = x;
    this.state.z = z;
    this.state.heading = heading;
    this.refreshForward();
    return this.state;
  }

  /** Zeroes speed without moving (used on hard impacts). */
  stop(): void {
    this.state.speed = 0;
  }

  /**
   * Advances the simulation by `dt` seconds.
   * Mutates and returns `this.state` (allocation-free).
   */
  update(dt: number, input: GameInputState): VehicleState {
    if (!(dt > 0) || !Number.isFinite(dt)) return this.state;
    const state = this.state;
    const handling = this.handling;

    const throttle = clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);
    const targetSteer = clamp(input.steer, -1, 1);

    // --- steering smoothing ------------------------------------------------
    const steerBlend = clamp(handling.steerResponse * dt, 0, 1);
    this.steer += (targetSteer - this.steer) * steerBlend;

    // --- longitudinal ------------------------------------------------------
    let accel = 0;
    if (input.reverse) {
      // Reverse gear: throttle pushes backwards, brake slows the roll.
      if (throttle > 0) accel -= handling.accel * throttle * 0.8;
      if (brake > 0) accel += handling.brake * brake;
    } else {
      if (throttle > 0) accel += handling.accel * throttle;
      if (brake > 0) accel -= handling.brake * brake;
    }

    // Drag scales with speed; rolling friction only acts without pedal input.
    accel -= state.speed * handling.drag;
    if (throttle === 0 && brake === 0) {
      accel -= sign(state.speed) * handling.rollFriction;
    }

    const previousSpeed = state.speed;
    const reverseMax = handling.maxSpeed * REVERSE_RATIO;
    let speed = clamp(previousSpeed + accel * dt, -reverseMax, handling.maxSpeed);

    // Friction must not flip the sign when coasting to a stop.
    if (throttle === 0 && brake === 0 && sign(previousSpeed) !== 0 && sign(speed) !== sign(previousSpeed)) {
      speed = 0;
    }

    // Braking stops the car; it never pushes it into the opposite direction.
    if (
      brake > 0 &&
      previousSpeed > 0 &&
      speed < 0 &&
      (!input.reverse || throttle === 0)
    ) {
      speed = 0;
    }
    if (brake > 0 && previousSpeed < 0 && speed > 0) {
      speed = 0;
    }

    state.speed = speed;

    // --- heading + position ------------------------------------------------
    if (Math.abs(speed) > 0.05) {
      const speedMs = Math.abs(speed) * KMH_TO_MS;
      // Full lock at `turnRadius`; scale down with speed for a calmer feel.
      const speedFactor = clamp(speedMs / Math.max(1, handling.maxSpeed * KMH_TO_MS), 0, 1);
      const yawRate = (handling.steerRate * this.steer * speedFactor) / Math.max(1, handling.turnRadius / 6);
      // Reversing inverts the yaw direction, as in a real car.
      state.heading += yawRate * dt * sign(speed);
    }

    // Keep the heading bounded to avoid float drift over long sessions.
    if (state.heading > Math.PI) state.heading -= Math.PI * 2;
    if (state.heading < -Math.PI) state.heading += Math.PI * 2;

    const distance = kmhToWorldUnits(speed, this.worldSpeedScale) * dt;
    this.refreshForward();
    state.x += state.forwardX * distance;
    state.z += state.forwardZ * distance;
    state.y = 0;

    return state;
  }

  /** Current smoothed steering (debug/UI). */
  get steerInput(): number {
    return this.steer;
  }

  /** Convenience factory from a vehicle definition. */
  static fromDefinition(def: VehicleDef, options: VehicleControllerOptions = {}): VehicleController {
    return new VehicleController(def.handling, options);
  }

  private refreshForward(): void {
    // Three.js default forward is -Z; rotating by `heading` around Y gives this.
    this.state.forwardX = -Math.sin(this.state.heading);
    this.state.forwardZ = -Math.cos(this.state.heading);
  }
}
