import { describe, expect, it } from 'vitest';
import {
  aabbOverlap,
  colliderToOBB,
  getAABB,
  makeAABB,
  testAABB,
  testCollision,
  vehicleAABB,
} from './CollisionSystem';
import type { Collider } from '../content/maps/types';

function collider(partial: Partial<Collider> & Pick<Collider, 'id' | 'position' | 'size'>): Collider {
  return {
    shape: 'box',
    rotationY: 0,
    solid: true,
    tag: 'boundary',
    ...partial,
  };
}

describe('CollisionSystem', () => {
  it('reports a hit for two overlapping AABBs', () => {
    const a = makeAABB([0, 0.75, 0], [2, 1.5, 4]);
    const b = makeAABB([1, 0.75, 0], [2, 1.5, 4]);

    expect(aabbOverlap(a, b)).toBe(true);

    const result = testAABB(a, [b]);
    expect(result.hit).toBe(true);
    if (result.hit) {
      // Overlap along X is 1 unit (a.max.x 1 -> b.min.x 0), the smallest axis.
      expect(result.minPenetration).toBeCloseTo(1, 6);
      // Push-out points from B's center (x=1) towards A's center (x=0).
      expect(result.normal).toEqual([-1, 0, 0]);
      expect(result.index).toBe(0);
    }
  });

  it('reports no hit for separated AABBs', () => {
    const a = makeAABB([0, 0.75, 0], [2, 1.5, 4]);
    const b = makeAABB([10, 0.75, 0], [2, 1.5, 4]);

    expect(aabbOverlap(a, b)).toBe(false);
    expect(testAABB(a, [b]).hit).toBe(false);
  });

  it('expands the AABB of a rotated OBB correctly', () => {
    // size [2, 1, 1] -> half extents 1 x 0.5; yaw 45°
    // ex = ez = 1·cos45 + 0.5·sin45 = 1.0606602
    const aabb = getAABB({ center: [0, 0, 0], size: [2, 1, 1], rotationY: Math.PI / 4 });

    expect(aabb.max.x).toBeCloseTo(1.0606602, 5);
    expect(aabb.min.x).toBeCloseTo(-1.0606602, 5);
    expect(aabb.max.z).toBeCloseTo(1.0606602, 5);
    expect(aabb.min.z).toBeCloseTo(-1.0606602, 5);
    // Height is unaffected by yaw.
    expect(aabb.max.y).toBeCloseTo(0.5, 6);
    expect(aabb.max.x - aabb.min.x).toBeCloseTo(2.1213204, 5);
  });

  it('keeps the unrotated AABB identical to the box extents', () => {
    const aabb = getAABB({ center: [3, 1, -2], size: [4, 2, 6], rotationY: 0 });

    expect(aabb.min).toEqual({ x: 1, y: 0, z: -5 });
    expect(aabb.max).toEqual({ x: 5, y: 2, z: 1 });
  });

  it('finds collisions against map colliders and reports the tag', () => {
    const walls: Collider[] = [
      collider({ id: 'wall_north', position: [0, 1.5, -6], size: [20, 3, 1], tag: 'boundary' }),
      collider({ id: 'pillar', position: [0, 1.5, 0], size: [1, 3, 1], tag: 'obstacle' }),
    ];

    // Vehicle parked on top of the pillar.
    const vehicle = vehicleAABB(0, 0, 0.75, [1.85, 1.5, 4.3], 0);
    const result = testCollision(vehicle, walls);

    expect(result.hit).toBe(true);
    if (result.hit) {
      expect(result.colliderId).toBe('pillar');
      expect(result.tag).toBe('obstacle');
      expect(result.minPenetration).toBeGreaterThan(0);
    }
  });

  it('ignores non-solid (trigger) colliders', () => {
    const triggers: Collider[] = [
      collider({ id: 'trigger', position: [0, 1.5, 0], size: [10, 3, 10], solid: false }),
    ];
    const vehicle = vehicleAABB(0, 0, 0.75, [1.85, 1.5, 4.3], 0);

    expect(testCollision(vehicle, triggers).hit).toBe(false);
  });

  it('resolves the shallowest axis for the push-out normal', () => {
    // Wall directly ahead (-Z): the Z overlap must win, pushing the car +Z.
    const wall = collider({ id: 'wall', position: [0, 1.5, -2], size: [40, 3, 1] });
    const vehicle = vehicleAABB(0, -0.2, 0.75, [1.85, 1.5, 4.3], 0);
    const result = testCollision(vehicle, [wall]);

    expect(result.hit).toBe(true);
    if (result.hit) {
      expect(result.normal).toEqual([0, 0, 1]);
    }
  });

  it('converts a map collider to an OBB without loss', () => {
    const source = collider({ id: 'c', position: [1, 2, 3], size: [4, 5, 6], rotationY: 0.5 });
    const obb = colliderToOBB(source);

    expect(obb.center).toEqual([1, 2, 3]);
    expect(obb.size).toEqual([4, 5, 6]);
    expect(obb.rotationY).toBe(0.5);
  });

  it('returns the minimum penetration when several colliders overlap', () => {
    const shallow = collider({ id: 'shallow', position: [0.9, 0.75, 0], size: [1, 1.5, 1] });
    const deep = collider({ id: 'deep', position: [1.6, 0.75, 0], size: [4, 1.5, 1] });
    const vehicle = makeAABB([0, 0.75, 0], [2, 1.5, 1]);

    const result = testCollision(vehicle, [deep, shallow]);

    expect(result.hit).toBe(true);
    if (result.hit) {
      expect(result.colliderId).toBe('shallow');
    }
  });
});
