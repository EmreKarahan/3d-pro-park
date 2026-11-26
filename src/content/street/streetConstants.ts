/**
 * Shared constants + coordinate conversion for the street map system.
 *
 * The reference architecture is 2D: the world is 1200 x 650 "2D units" with
 * the y axis pointing DOWN (screen space). Everything (walls, cars, cones,
 * target) is authored in that space and converted only at render/collision
 * time, so there is exactly one source of truth.
 *
 * Scaling:
 * - `SCALE_3D` is the reference factor (0.1) used by the ported scenery code.
 * - `RENDER_SCALE` shrinks the whole street block so a 78-unit reference car
 *   becomes 4.29 m, matching the game's car and physics (`SCALE_3D * 0.55`).
 * - Collision/objective code uses the *net* helpers (`toWorldX/Z/Length`).
 */

/** Reference 2D -> 3D factor (kept faithful to the ported scenery code). */
export const SCALE_3D = 0.1;

/** Extra shrink so the reference car size matches this game's car. */
export const RENDER_SCALE = 0.55;

/** Net 2D-unit -> world-metre factor for collision/objective data. */
export const WORLD_SCALE = SCALE_3D * RENDER_SCALE;

/** 2D world bounds (reference: 1200 x 650, origin top-left). */
export const WORLD_2D_WIDTH = 1200;
export const WORLD_2D_HEIGHT = 650;

export const WORLD_2D_CX = WORLD_2D_WIDTH / 2;
export const WORLD_2D_CY = WORLD_2D_HEIGHT / 2;

/** 2D -> 3D (reference scale). Used by the scenery builder. */
export function to3DX(x: number): number {
  return (x - WORLD_2D_CX) * SCALE_3D;
}

export function to3DZ(y: number): number {
  return (y - WORLD_2D_CY) * SCALE_3D;
}

/** 2D -> world metres. Used by collision boxes, spawn and the objective. */
export function toWorldX(x: number): number {
  return (x - WORLD_2D_CX) * WORLD_SCALE;
}

export function toWorldZ(y: number): number {
  return (y - WORLD_2D_CY) * WORLD_SCALE;
}

/** 2D length -> world metres. */
export function toWorldLength(value2d: number): number {
  return value2d * WORLD_SCALE;
}

/**
 * 2D heading -> this game's vehicle heading.
 *
 * 2D angle 0 points along +X, and 2D y grows towards +Z. The game's vehicle
 * faces -Z at heading 0 (`forward = (-sin h, -cos h)`), so:
 *   h = -(angle + PI/2)
 */
export function headingFrom2D(angle2d: number): number {
  let h = -(angle2d + Math.PI / 2);
  while (h > Math.PI) h -= Math.PI * 2;
  while (h < -Math.PI) h += Math.PI * 2;
  return h;
}

/** 2D object yaw for scenery meshes authored with +X forward. */
export function to3DAngle(angle2d: number): number {
  return -angle2d;
}

/** Reference car body (2D units). */
export const CAR_2D_LENGTH = 78;
export const CAR_2D_WIDTH = 38;
/** Collision body: slightly smaller than the visible car (2D units). */
export const CAR_2D_COLLISION_LENGTH = 74;
export const CAR_2D_COLLISION_WIDTH = 34;
/** Cone radius used when the level data omits `r`. */
export const CONE_2D_RADIUS = 10;

/** Car colours for the player-adjacent palette. */
export const PLAYER_COLORS = ['#2563eb'] as const;
