/**
 * Shared constants + coordinate conversion for the street/road map system.
 *
 * The reference architecture is 2D: the world is 1200 x 650 "2D units" with
 * the y axis pointing DOWN (screen space). Everything (walls, cars, cones,
 * target) is authored in that space and converted only at render/collision
 * time, so there is exactly one source of truth.
 *
 * `SCALE_3D = 0.1` is the reference factor: `to3DX`/`to3DZ` map 2D units to
 * world units, and the 78-unit reference car becomes 7.8 units long.
 */

/** Reference 2D -> 3D factor (kept faithful to the ported scenery code). */
export const SCALE_3D = 0.1;

/** 2D world bounds (reference: 1200 x 650, origin top-left). */
export const WORLD_2D_WIDTH = 1200;
export const WORLD_2D_HEIGHT = 650;

export const WORLD_2D_CX = WORLD_2D_WIDTH / 2;
export const WORLD_2D_CY = WORLD_2D_HEIGHT / 2;

/** 2D -> 3D (reference scale). Used by the scenery builder and gameplay. */
export function to3DX(x: number): number {
  return (x - WORLD_2D_CX) * SCALE_3D;
}

export function to3DZ(y: number): number {
  return (y - WORLD_2D_CY) * SCALE_3D;
}

/** 2D object yaw for meshes authored with +X forward (2D angle 0 = +X). */
export function to3DAngle(angle2d: number): number {
  return -angle2d;
}

/** Reference car body (2D units). The GLB models are scale-normalised to
 *  exactly this footprint in `RoadCarFactory` (single source of truth). */
export const CAR_2D_LENGTH = 78;
export const CAR_2D_WIDTH = 38;
/**
 * Collision body = the visible body footprint, exactly. Every GLB is
 * normalised to `CAR_2D_LENGTH x CAR_2D_WIDTH`, so the box and the mesh share
 * one source of truth; there is no inner margin any more (the old 74x34 box
 * let the visible body overlap before the crash).
 */
export const CAR_2D_COLLISION_LENGTH = CAR_2D_LENGTH; // 78
export const CAR_2D_COLLISION_WIDTH = CAR_2D_WIDTH; // 38
/** Cone radius used when the level data omits `r`. */
export const CONE_2D_RADIUS = 10;

/** Car colour used for the player vehicle (all other cars use level colours). */
export const PLAYER_COLORS = ['#2563eb'] as const;
