import { CAR_2D_LENGTH, CAR_2D_WIDTH } from '../content/street/streetConstants';

/**
 * THE single source of truth for the collision rule.
 *
 * Rule: ANY contact between the player's visible body and any solid object
 * (outer wall/fence, barrier, parked car, moving car, cone) is a crash —
 * in every gear, at every speed, at every angle. There are no speed, depth,
 * scrape-time or cooldown thresholds.
 *
 * `CONTACT_EPSILON` only filters floating-point noise (a mathematically
 * touching pair, depth ~1e-12), never a real visible touch. It is far below
 * one screen pixel at the game's 0.1 world-units-per-2D-unit scale.
 */

/** SAT overlap depth above this is a real contact (noise floor only). */
export const CONTACT_EPSILON = 0.05;

/** Fixed steps after (re)spawn during which contacts are ignored. */
export const GRACE_STEPS = 30;

/**
 * How long the crash message stays before the level restarts (seconds).
 * Must stay comfortably below the UI banner lifetime so the old message can
 * never survive into the fresh run.
 */
export const CRASH_RESTART_DELAY_SECONDS = 0.6;

export type CollisionKind = 'wall' | 'parked' | 'mover' | 'cone';

/** Single mapping from gameplay collider kind to the public event tag. */
export function collisionTag(kind: CollisionKind): 'barrier' | 'cone' | 'vehicle' {
  if (kind === 'wall') return 'barrier';
  if (kind === 'cone') return 'cone';
  return 'vehicle';
}

/** Single mapping from public tag to the i18n message key (no copy here). */
export function crashMessageKeyForTag(tag: string | null | undefined): string {
  if (tag === 'barrier') return 'crash.wall';
  if (tag === 'cone') return 'crash.cone';
  if (tag === 'vehicle') return 'crash.vehicle';
  return 'crash.generic';
}

/** True when an SAT overlap depth is a real (visible) contact. */
export function isContactDepth(depth: number): boolean {
  return depth > CONTACT_EPSILON;
}

/**
 * Anti-tunnelling limits. Every fixed step is split until neither the
 * translation nor the rotation can skip over a thin collider between two
 * collision tests.
 */
export const MAX_SUBSTEP_DISTANCE = 0.5;
/** ~1 degree, so a long truck's corner cannot sweep through a wall. */
export const MAX_SUBSTEP_ROTATION = Math.PI / 180;
/** Hard cap: 1.55 units/step needs 4, steering needs ~2; 64 is a safe ceiling. */
export const MAX_SUBSTEPS = 64;

/** Number of collision sub-steps for this fixed step's motion. */
export function substepCount(linearDistance: number, angleDelta: number): number {
  const byDistance = Math.ceil(Math.abs(linearDistance) / MAX_SUBSTEP_DISTANCE);
  const byRotation = Math.ceil(Math.abs(angleDelta) / MAX_SUBSTEP_ROTATION);
  return Math.max(1, Math.min(MAX_SUBSTEPS, Math.max(byDistance, byRotation)));
}

export interface VehicleFootprint {
  /** Full visible body length on the car's forward axis (2D units). */
  length: number;
  /** Full visible body width (2D units). */
  width: number;
}

/**
 * Collision footprint for a vehicle definition. `RoadCarFactory` normalises
 * EVERY model to the shared visible footprint, so the full mesh bounding box
 * is exactly `CAR_2D_LENGTH x CAR_2D_WIDTH` for all current and future garage
 * entries. A new model therefore needs no collision-code change: its visible
 * body and its box come from the same normalisation.
 */
export function vehicleFootprint(_definition?: unknown): VehicleFootprint {
  return { length: CAR_2D_LENGTH, width: CAR_2D_WIDTH };
}

/**
 * The COLLIDER shape of one car model: a rectangle (length x width on the
 * car's own axes) whose corners are cut at 45 degrees (`chamfer`).
 *
 * Why not the full 78x38 mesh bounding box: that box is the convex hull of the
 * WHOLE model, including the side mirrors (which reach the full 38 width at
 * one spot) and the empty space above the rounded body corners. Two cars could
 * "crash" while their visible bodies still had a gap — measured 2.9-4.2 units
 * at the corners (`tools` measurement / `vehicleBodyShape.test.ts`).
 *
 * These profiles are measured from the GLBs (body meshes only, wheels and
 * mirror tips excluded) so that the collider always sits INSIDE the visible
 * body silhouette: a crash therefore always has visible bodies touching.
 */
export interface VehicleBodyShape {
  /** Half of the body length on the forward axis (2D units). */
  halfLength: number;
  /** Half of the body width between the flat flanks (2D units). */
  halfWidth: number;
  /** 45-degree corner cut, in 2D units (rounded body corners). */
  chamfer: number;
}

/** Measured visible-body shapes per road car model (see the class doc). */
export const VEHICLE_BODY_SHAPES: Readonly<Record<string, VehicleBodyShape>> = {
  compact: { halfLength: 38.5, halfWidth: 15.5, chamfer: 1 },
  pickup: { halfLength: 38.5, halfWidth: 15.5, chamfer: 1 },
  sport: { halfLength: 38, halfWidth: 15.5, chamfer: 6.5 },
  suv2: { halfLength: 35, halfWidth: 15.5, chamfer: 2.5 },
  suv4: { halfLength: 38.5, halfWidth: 15.5, chamfer: 3 },
  truck: { halfLength: 38.5, halfWidth: 14.5, chamfer: 2.5 },
};

/**
 * Fallback for cars without a known model (synthetic test levels, future
 * garage entries before their profile is measured). Conservative: fits inside
 * every measured body silhouette.
 */
export const DEFAULT_VEHICLE_BODY_SHAPE: VehicleBodyShape = {
  halfLength: 35,
  halfWidth: 15,
  chamfer: 3,
};

/** Visible-body collider shape of a car model (fallback when unknown). */
export function vehicleBodyShape(model?: string): VehicleBodyShape {
  return VEHICLE_BODY_SHAPES[model ?? ''] ?? DEFAULT_VEHICLE_BODY_SHAPE;
}
