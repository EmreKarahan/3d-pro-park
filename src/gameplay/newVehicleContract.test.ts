import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { RoadGameplay } from './RoadGameplay';
import type { RoadLevel } from '../content/roads/levels';
import {
  DEFAULT_VEHICLE_BODY_SHAPE,
  vehicleBodyShape,
  vehicleFootprint,
  VEHICLE_BODY_SHAPES,
} from './collisionRules';
import { getChamferedCorners } from '../content/roads/geometry2d';
import { CAR_2D_LENGTH, CAR_2D_WIDTH } from '../content/street/streetConstants';
import { VehicleRegistry } from '../garage/VehicleRegistry';
import { ROAD_CAR_MODELS } from '../rendering/RoadCarFactory';
import { MODEL_FILES, measureBodyHull } from './glbMeasureUtils';
import type { GameInputState } from '../input/types';

/**
 * SECTION J of the collision verification task: the "add a 7th vehicle"
 * contract.
 *
 * A FAKE vehicle (`boxcar7`, a differently sized box mesh stand-in) is added
 * WITHOUT touching any game code:
 *
 *  1. the registry is data-driven: constructing it with the extra definition
 *     lists the fake car (no factory/registry code change needed);
 *  2. the collision footprint is auto-derived (the shared normalised
 *     78x38 visible footprint — every GLB is scaled to it);
 *  3. the collider falls back to DEFAULT_VEHICLE_BODY_SHAPE (no measured
 *     profile yet) and that default sits INSIDE every measured body hull,
 *     so an unmeasured new car can never ghost-crash;
 *  4. the section-A crash matrix passes for the fake car too.
 *
 * The fake car exists only inside this file and is removed with the test.
 */

const FAKE_ID = 'boxcar7';

/** Fake definition: a bigger box, different from every shipped model. */
const FAKE_DEFINITION = [
  {
    id: FAKE_ID,
    name: 'vehicle.boxcar7.name',
    modelUrl: 'public/assets/models/cars/FREE_CAR_01.glb',
    bodyMeshName: 'body',
    defaultColor: '#22d3ee',
    order: 99,
    profile: { length: 5.4, width: 2.3, height: 2.6 },
    feel: 'vehicle.boxcar7.feel',
    label: 'Boxcar 7',
  },
];

function buildRegistry(): VehicleRegistry {
  // The registry takes any list of definitions: adding a car is pure data.
  return new VehicleRegistry(FAKE_DEFINITION as never);
}

function mesh(): THREE.Object3D {
  return {
    position: { set() {} },
    rotation: { y: 0 },
    userData: {} as Record<string, unknown>,
  } as unknown as THREE.Object3D;
}

function input(partial: Partial<GameInputState> = {}): GameInputState {
  return { throttle: 0, brake: 0, steer: 0, reverse: false, horn: false, gear: 'D', ...partial };
}

/** A section-A style drive-in against one object kind. */
function driveIn(kind: 'wall' | 'parked' | 'cone', gear: 'D' | 'R', speed: number): boolean {
  const level: RoadLevel = {
    nameKey: 'level.1.name',
    parTime: 60,
    start: { x: 500, y: 300, angle: 0 },
    target: { x: 1100, y: 80, angle: 0, w: 60, h: 40, tolD: 5, tolA: 0.1 },
    walls: [
      { x: 0, y: 0, w: 1200, h: 30 },
      { x: 0, y: 620, w: 1200, h: 30 },
    ],
    parkedCars: [],
    cones: [],
    movers: [],
  };
  let targetX = 800;
  if (kind === 'wall') {
    level.walls.push({ x: 760, y: 100, w: 30, h: 400 });
    targetX = 760;
  }
  if (kind === 'parked') level.parkedCars.push({ x: 800, y: 300, w: 78, h: 38, angle: 0, model: 'compact' });
  if (kind === 'cone') level.cones.push({ x: 800, y: 300, r: 10 });

  const gameplay = new RoadGameplay({
    level,
    carMesh: mesh(),
    moverMeshes: [],
    movers: [],
    playerModel: FAKE_ID,
    onCollision: () => {},
    onComplete: () => {},
  });
  const st = gameplay.state;
  // Both gears approach from the left of the object: D nose-first (heading
  // +x), R rear-first (heading -x, motion +x). Start ~60 units clear so even
  // the 0.02 creep reaches the object.
  st.angle = gear === 'D' ? 0 : Math.PI;
  st.x = targetX - 100;
  st.speed = 0;
  for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input());
  for (let i = 0; i < 6000 && !gameplay.isFailed; i += 1) {
    st.speed = (gear === 'D' ? 1 : -1) * (speed + 0.022);
    gameplay.update(1 / 60, input({ gear, reverse: gear === 'R' }));
  }
  return gameplay.isFailed;
}

describe('new vehicle contract (section J)', () => {
  it('the registry is data-driven: the fake 7th car is listed', () => {
    const registry = buildRegistry();
    const ids = registry.getVehicles().map((v) => v.id);
    expect(ids).toContain(FAKE_ID);
    // The shipped singleton is untouched (the fake car is test-only).
    expect(ROAD_CAR_MODELS).not.toContain(FAKE_ID);
  });

  it('the collision footprint is auto-derived from the shared normalisation', () => {
    // Every GLB — including a new, differently sized one — is normalised to
    // exactly CAR_2D_LENGTH x CAR_2D_WIDTH, so the footprint needs no
    // per-car entry.
    expect(vehicleFootprint({ id: FAKE_ID })).toEqual({ length: CAR_2D_LENGTH, width: CAR_2D_WIDTH });
    expect(CAR_2D_LENGTH).toBe(78);
    expect(CAR_2D_WIDTH).toBe(38);
  });

  it('an unknown model falls back to DEFAULT_VEHICLE_BODY_SHAPE', () => {
    expect(VEHICLE_BODY_SHAPES[FAKE_ID]).toBeUndefined();
    expect(vehicleBodyShape(FAKE_ID)).toEqual(DEFAULT_VEHICLE_BODY_SHAPE);
    expect(vehicleBodyShape(undefined)).toEqual(DEFAULT_VEHICLE_BODY_SHAPE);
  });

  it('the default shape sits inside every measured body hull (safe fallback)', () => {
    const d = DEFAULT_VEHICLE_BODY_SHAPE;
    const corners = getChamferedCorners(0, 0, d.halfLength * 2, d.halfWidth * 2, 0, d.chamfer);
    for (const model of ROAD_CAR_MODELS) {
      const file = MODEL_FILES[model];
      if (!file) continue;
      const hull = measureBodyHull(file);
      // Same winding convention as convexHull (counter-clockwise): a point is
      // inside when no edge cross product goes negative.
      for (const c of corners) {
        for (let i = 0; i < hull.length; i += 1) {
          const a = hull[i]!;
          const b = hull[(i + 1) % hull.length]!;
          const cross = (b[0] - a[0]) * (c.y - a[1]) - (b[1] - a[1]) * (c.x - a[0]);
          if (cross < -1e-9) {
            throw new Error(
              `${model}: default collider corner (${c.x.toFixed(1)},${c.y.toFixed(1)}) outside the body hull`,
            );
          }
        }
      }
    }
  });

  it('the crash matrix passes for the fake car (wall/parked/cone x gear x speed)', () => {
    for (const kind of ['wall', 'parked', 'cone'] as const) {
      for (const gear of ['D', 'R'] as const) {
        for (const speed of [0.02, 0.2, 0.6, 1.55]) {
          expect(
            driveIn(kind, gear, speed),
            `${FAKE_ID} ${kind} ${gear} ${speed}: must crash on contact`,
          ).toBe(true);
        }
      }
    }
  });
});
