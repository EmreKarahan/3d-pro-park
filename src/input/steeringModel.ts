/**
 * Steering geometry + touch feel, as pure functions.
 *
 * The visual steering wheel is a real-car wheel: **1.5 turns lock-to-lock**
 * (540°, i.e. ±270°). The front tyres follow it proportionally — the wheel is a
 * geared-down view of the same steer value, so a half-turn of the wheel is
 * always the same fraction of the tyre angle.
 *
 * Sign convention (shared with the rest of the game):
 * - `steer`  -1..1, **positive = left** (`heading += yawRate * dt`).
 * - `wheelDeg` is the CSS rotation of the wheel, **positive = clockwise =
 *   right**, which is why the two have opposite signs.
 */

/** Full-lock rotation of the steering wheel: one full turn + one half turn. */
export const WHEEL_LOCK_TO_LOCK_TURNS = 1.5;
/** Degrees the wheel turns to one side at full lock (270°). */
export const WHEEL_HALF_LOCK_DEG = (WHEEL_LOCK_TO_LOCK_TURNS * 360) / 2;

/** Finger degrees per steering-wheel degree on the rim (power-steering feel). */
export const TOUCH_ROTARY_GAIN = 2.25;
/** Auto-centre time constant in seconds (exponential decay, no overshoot). */
export const WHEEL_RETURN_TAU = 0.16;
/** Below this angle the wheel is simply straight (no jitter around zero). */
export const WHEEL_CENTER_DETENT_DEG = 5;
/** Minimum distance from the hub (fraction of the radius) for rotary tracking. */
export const TOUCH_MIN_ROTARY_RADIUS = 0.22;

/**
 * Clamps a wheel rotation to the mechanical lock (±270°).
 */
export function clampWheelDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return Math.min(WHEEL_HALF_LOCK_DEG, Math.max(-WHEEL_HALF_LOCK_DEG, deg));
}

/** Wheel rotation -> steer value (-1..1, positive = left). */
export function wheelDegToSteer(deg: number): number {
  const clamped = clampWheelDeg(deg);
  // `-0` would leak into game state / JSON; straight is exactly 0.
  return clamped === 0 ? 0 : -clamped / WHEEL_HALF_LOCK_DEG;
}

/**
 * Output-side center detent: angles under the detent read as straight.
 *
 * This is applied to the VALUE the game sees (and to the rendered rotation),
 * never to the accumulator: a slow drag moves the wheel in small increments,
 * and snapping the accumulator back to zero every frame would make the wheel
 * feel dead ("I drag and nothing happens").
 */
export function applyCenterDetent(wheelDeg: number, detentDeg: number): number {
  if (!Number.isFinite(wheelDeg)) return 0;
  const detent = Number.isFinite(detentDeg) ? Math.max(0, detentDeg) : 0;
  return Math.abs(wheelDeg) < detent ? 0 : wheelDeg;
}

/** Steer value -> wheel rotation (positive = clockwise = right). */
export function steerToWheelDeg(steer: number): number {
  return clampWheelDeg(-steer * WHEEL_HALF_LOCK_DEG);
}

/**
 * Wraps an angle delta into (-180, 180] so crossing the ±180° seam of
 * `atan2` never produces a full-turn jump.
 */
export function normalizeAngleDelta(deltaDeg: number): number {
  if (!Number.isFinite(deltaDeg)) return 0;
  let delta = deltaDeg % 360;
  if (delta > 180) delta -= 360;
  if (delta <= -180) delta += 360;
  return delta;
}

/**
 * Applies a finger rotation to the wheel. One finger degree turns the wheel
 * `TOUCH_ROTARY_GAIN` degrees, so a comfortable ~120° thumb sweep reaches full
 * lock instead of the 270° a 1:1 mapping would need.
 */
export function rotateWheelBy(wheelDeg: number, fingerDeltaDeg: number): number {
  return clampWheelDeg(wheelDeg + normalizeAngleDelta(fingerDeltaDeg) * TOUCH_ROTARY_GAIN);
}

/**
 * Time-based return to centre. Exponential, so it is frame-rate independent
 * and never overshoots; snaps to exactly 0 under the center detent.
 */
export function decayWheelDeg(wheelDeg: number, dtSeconds: number): number {
  if (!Number.isFinite(wheelDeg)) return 0;
  const dt = Math.max(0, Math.min(0.1, dtSeconds));
  const next = wheelDeg * Math.exp(-dt / WHEEL_RETURN_TAU);
  return Math.abs(next) <= WHEEL_CENTER_DETENT_DEG ? 0 : next;
}

/**
 * The front-wheel angle (degrees) for a steer value. This is what makes the
 * tyres "proportional": the same steer maps linearly onto `maxSteerRad`.
 */
export function steerToFrontWheelDeg(steer: number, maxSteerRad: number): number {
  const clamped = Math.min(1, Math.max(-1, steer));
  return (clamped * maxSteerRad * 180) / Math.PI;
}

/**
 * Steering ratio of the whole system (wheel degrees per tyre degree).
 * 540° lock-to-lock / 2 × 35.5° tyre lock → ~7.6:1 here (a compact car with a
 * 1.5-turn wheel), reported for docs/tests.
 */
export function steeringRatio(maxSteerRad: number): number {
  const tyreDeg = (maxSteerRad * 180) / Math.PI;
  return tyreDeg > 0 ? WHEEL_HALF_LOCK_DEG / tyreDeg : 0;
}

/** Angle of a pointer around the wheel centre, in degrees. */
export function pointerAngleDeg(
  clientX: number,
  clientY: number,
  centerX: number,
  centerY: number,
): number {
  return (Math.atan2(clientY - centerY, clientX - centerX) * 180) / Math.PI;
}

/** Distance of a pointer from the wheel centre. */
export function pointerRadius(
  clientX: number,
  clientY: number,
  centerX: number,
  centerY: number,
): number {
  return Math.hypot(clientX - centerX, clientY - centerY);
}
