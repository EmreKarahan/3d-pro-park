import type { Collider, Vec3Tuple } from '../content/maps/types';

/**
 * Axis-aligned collision queries over the map's static colliders (pure math).
 *
 * Map colliders are OBBs (center + extents + yaw). `getAABB()` converts each to
 * a conservative AABB, then `test()` reports the first/minimum penetration so
 * the engine can push the vehicle out along a stable normal.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AABB {
  min: Vec3;
  max: Vec3;
}

/** Oriented box matching the `Collider` JSON shape. */
export interface OBB {
  center: Vec3Tuple;
  /** Full extents `[width, height, depth]`. */
  size: Vec3Tuple;
  /** Yaw in radians. */
  rotationY: number;
}

export interface CollisionHit {
  hit: true;
  colliderId: string;
  /** Push-out direction (unit vector, axis-aligned). */
  normal: Vec3Tuple;
  /** Overlap depth along `normal`, in world units. */
  minPenetration: number;
  /** Collider tag (`boundary`, `obstacle`, `vehicle`, ...). */
  tag: string;
}

export interface CollisionMiss {
  hit: false;
}

export type CollisionResult = CollisionHit | CollisionMiss;

/** AABB for a box centered at `(x, y, z)` with the given half extents. */
export function makeAABB(
  center: Vec3Tuple,
  size: Vec3Tuple,
): AABB {
  return {
    min: {
      x: center[0] - size[0] / 2,
      y: center[1] - size[1] / 2,
      z: center[2] - size[2] / 2,
    },
    max: {
      x: center[0] + size[0] / 2,
      y: center[1] + size[1] / 2,
      z: center[2] + size[2] / 2,
    },
  };
}

/**
 * Conservative AABB of a yaw-rotated box.
 *
 * For half extents `(hx, hz)` rotated by `θ`, the projected half extents are:
 *   ex = hx·|cos θ| + hz·|sin θ|
 *   ez = hx·|sin θ| + hz·|cos θ|
 *
 * Example: size `[2, 1, 1]`, θ = 45° ⇒ ex = ez = 1·0.7071 + 0.5·0.7071 = 1.06066
 * (AABB side ≈ 2.1213 instead of 2).
 */
export function getAABB(obb: OBB): AABB {
  const halfX = obb.size[0] / 2;
  const halfY = obb.size[1] / 2;
  const halfZ = obb.size[2] / 2;

  const cos = Math.abs(Math.cos(obb.rotationY));
  const sin = Math.abs(Math.sin(obb.rotationY));

  const extentX = halfX * cos + halfZ * sin;
  const extentZ = halfX * sin + halfZ * cos;

  return {
    min: {
      x: obb.center[0] - extentX,
      y: obb.center[1] - halfY,
      z: obb.center[2] - extentZ,
    },
    max: {
      x: obb.center[0] + extentX,
      y: obb.center[1] + halfY,
      z: obb.center[2] + extentZ,
    },
  };
}

/** Converts a map `Collider` into an `OBB`. */
export function colliderToOBB(collider: Collider): OBB {
  return {
    center: collider.position,
    size: collider.size,
    rotationY: collider.rotationY,
  };
}

/** True when two AABBs overlap on every axis (touching counts as overlap). */
export function aabbOverlap(a: AABB, b: AABB): boolean {
  return (
    a.min.x <= b.max.x &&
    a.max.x >= b.min.x &&
    a.min.y <= b.max.y &&
    a.max.y >= b.min.y &&
    a.min.z <= b.max.z &&
    a.max.z >= b.min.z
  );
}

function centerOf(box: AABB): Vec3 {
  return {
    x: (box.min.x + box.max.x) / 2,
    y: (box.min.y + box.max.y) / 2,
    z: (box.min.z + box.max.z) / 2,
  };
}

/** Per-axis overlap along x, y, z (negative = separated). */
function overlaps(a: AABB, b: AABB): [number, number, number] {
  return [
    Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x),
    Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y),
    Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z),
  ];
}

/**
 * Finds the deepest (minimum translation) overlap between a vehicle AABB and
 * the map's solid colliders.
 */
export function testCollision(
  vehicle: AABB,
  worldColliders: readonly Collider[],
): CollisionResult {
  const vehicleCenter = centerOf(vehicle);
  let best: CollisionHit | null = null;

  for (const collider of worldColliders) {
    if (!collider.solid) continue;

    const other = getAABB(colliderToOBB(collider));
    if (!aabbOverlap(vehicle, other)) continue;

    const [ox, oy, oz] = overlaps(vehicle, other);
    if (ox < 0 || oy < 0 || oz < 0) continue;

    const otherCenter = centerOf(other);
    let penetration: number;
    let normal: Vec3Tuple;

    if (ox <= oy && ox <= oz) {
      penetration = ox;
      normal = [vehicleCenter.x >= otherCenter.x ? 1 : -1, 0, 0];
    } else if (oz <= ox && oz <= oy) {
      penetration = oz;
      normal = [0, 0, vehicleCenter.z >= otherCenter.z ? 1 : -1];
    } else {
      penetration = oy;
      normal = [0, vehicleCenter.y >= otherCenter.y ? 1 : -1, 0];
    }

    if (!best || penetration < best.minPenetration) {
      best = {
        hit: true,
        colliderId: collider.id,
        normal,
        minPenetration: penetration,
        tag: collider.tag,
      };
    }
  }

  return best ?? { hit: false };
}

/** `testCollision` for pre-converted AABBs (useful for broad-phase reuse). */
export function testAABB(
  vehicle: AABB,
  worldBoxes: readonly AABB[],
): { hit: false } | {
  hit: true;
  normal: Vec3Tuple;
  minPenetration: number;
  index: number;
} {
  const vehicleCenter = centerOf(vehicle);
  let bestNormal: Vec3Tuple = [0, 1, 0];
  let bestPenetration = Number.POSITIVE_INFINITY;
  let bestIndex = -1;

  for (let index = 0; index < worldBoxes.length; index += 1) {
    const other = worldBoxes[index];
    if (!other || !aabbOverlap(vehicle, other)) continue;
    const [ox, oy, oz] = overlaps(vehicle, other);
    if (ox < 0 || oy < 0 || oz < 0) continue;

    const otherCenter = centerOf(other);
    let penetration: number;
    let normal: Vec3Tuple;

    if (ox <= oy && ox <= oz) {
      penetration = ox;
      normal = [vehicleCenter.x >= otherCenter.x ? 1 : -1, 0, 0];
    } else if (oz <= ox && oz <= oy) {
      penetration = oz;
      normal = [0, 0, vehicleCenter.z >= otherCenter.z ? 1 : -1];
    } else {
      penetration = oy;
      normal = [0, vehicleCenter.y >= otherCenter.y ? 1 : -1, 0];
    }

    if (penetration < bestPenetration) {
      bestPenetration = penetration;
      bestNormal = normal;
      bestIndex = index;
    }
  }

  if (bestIndex < 0) return { hit: false };
  return { hit: true, normal: bestNormal, minPenetration: bestPenetration, index: bestIndex };
}

/** AABB for a vehicle given its center position and collider extents. */
export function vehicleAABB(
  x: number,
  z: number,
  centerOffsetY: number,
  size: Vec3Tuple,
  heading: number,
): AABB {
  return getAABB({
    center: [x, centerOffsetY, z],
    size,
    rotationY: heading,
  });
}
