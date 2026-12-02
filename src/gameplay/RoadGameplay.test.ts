import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { RoadGameplay } from './RoadGameplay';
import { roadLevelAt } from '../content/roads/levels';
import {
  CAR_2D_COLLISION_LENGTH,
  CAR_2D_COLLISION_WIDTH,
  CAR_2D_LENGTH,
  CAR_2D_WIDTH,
} from '../content/street/streetConstants';
import { crashMessageKeyForTag, DEFAULT_VEHICLE_BODY_SHAPE, vehicleBodyShape, vehicleFootprint } from './collisionRules';
import type { RoadLevel } from '../content/roads/levels';
import type { GameInputState } from '../input/types';

/**
 * Zero-tolerance contract: ANY visible contact is a crash, at any speed and
 * in any gear. There is no slide/depenetration/scrape fallback any more.
 */

function input(partial: Partial<GameInputState> = {}): GameInputState {
  return {
    throttle: 0,
    brake: 0,
    steer: 0,
    reverse: false,
    horn: false,
    gear: 'D',
    ...partial,
  };
}

function mesh(): THREE.Object3D {
  return {
    position: { set() {} },
    rotation: { y: 0 },
    userData: {} as Record<string, unknown>,
  } as unknown as THREE.Object3D;
}

function makeGameplay(level: RoadLevel, crashes: string[] = []) {
  return new RoadGameplay({
    level,
    carMesh: mesh(),
    moverMeshes: level.movers.map(() => mesh()),
    movers: level.movers,
    onCollision: (kind, detail) => crashes.push(`${kind}:${detail}`),
    onComplete: () => {},
  });
}

/** Closed 1000x600 arena with optional target collider near (680,300). */
function arena(kind: 'wall' | 'parked' | 'mover' | 'cone' | 'none'): RoadLevel {
  const level: RoadLevel = {
    nameKey: 'level.1.name',
    parTime: 60,
    start: { x: 200, y: 300, angle: 0 },
    target: { x: 800, y: 500, angle: 0, w: 80, h: 50, tolD: 10, tolA: 0.2 },
    walls: [
      { x: 0, y: 0, w: 1000, h: 30 },
      { x: 0, y: 570, w: 1000, h: 30 },
      { x: 0, y: 0, w: 30, h: 600 },
      { x: 970, y: 0, w: 30, h: 600 },
    ],
    parkedCars: [],
    cones: [],
    movers: [],
  };
  if (kind === 'wall') level.walls.push({ x: 660, y: 170, w: 30, h: 260 });
  if (kind === 'parked') level.parkedCars.push({ x: 680, y: 300, w: 78, h: 38, angle: Math.PI / 2 });
  if (kind === 'mover') {
    level.movers.push({
      x: 680, y: 300, w: 78, h: 38, angle: Math.PI / 2,
      vx: 0, vy: 0, minX: 680, maxX: 680, minY: 300, maxY: 300,
    });
  }
  if (kind === 'cone') level.cones.push({ x: 680, y: 300, r: 10 });
  return level;
}

/** Burn the 30-step spawn grace with the handbrake on. */
function burnGrace(gameplay: RoadGameplay): void {
  for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input({ gear: 'P' }));
}

describe('RoadGameplay brake lights', () => {
  it('lights on brake, clears when released', () => {
    const calls: Array<{ brake: boolean; reverse: boolean }> = [];
    const level = arena('none');
    const gameplay = new RoadGameplay({
      level,
      carMesh: mesh(),
      moverMeshes: [],
      movers: [],
      carLights: { setLights: (brake, reverse) => calls.push({ brake, reverse }) },
      onCollision: () => {},
      onComplete: () => {},
    });
    for (let i = 0; i < 60; i += 1) gameplay.update(1 / 60, input({ throttle: 1 }));
    expect(calls.every((call) => call.brake === false)).toBe(true);

    gameplay.update(1 / 60, input({ brake: 1 }));
    expect(calls.at(-1)).toEqual({ brake: true, reverse: false });

    for (let i = 0; i < 600; i += 1) gameplay.update(1 / 60, input());
    expect(calls.at(-1)?.brake).toBe(false);
  });

  it('lights them in P while stopped and in R when reversing', () => {
    const calls: Array<{ brake: boolean; reverse: boolean }> = [];
    const level = arena('none');
    const gameplay = new RoadGameplay({
      level,
      carMesh: mesh(),
      moverMeshes: [],
      movers: [],
      carLights: { setLights: (brake, reverse) => calls.push({ brake, reverse }) },
      onCollision: () => {},
      onComplete: () => {},
    });
    gameplay.update(1 / 60, input({ gear: 'P' }));
    expect(calls.at(-1)?.brake).toBe(true);

    for (let i = 0; i < 120; i += 1) {
      gameplay.update(1 / 60, input({ gear: 'R', reverse: true, throttle: 1 }));
    }
    expect(calls.at(-1)).toEqual({ brake: false, reverse: true });
  });
});

describe('zero tolerance: contact = crash', () => {
  for (const kind of ['wall', 'parked', 'mover', 'cone'] as const) {
    it(`${kind}: a 0.1-unit visible overlap crashes at rest (any speed)`, () => {
      const crashes: string[] = [];
      const gameplay = makeGameplay(arena(kind), crashes);
      const st = gameplay.state;
      // Put the car nose 0.1 units INSIDE the target, speed 0.
      st.x = 640;
      st.y = 300;
      st.angle = 0;
      st.speed = 0;
      burnGrace(gameplay);
      gameplay.update(1 / 60, input({ gear: 'P' }));
      expect(gameplay.isFailed, `${kind} contact must crash`).toBe(true);
      expect(crashes).toHaveLength(1);
      expect(crashes[0]!.startsWith(`${kind}:`)).toBe(true);
    });
  }

  it('a 0.5-unit-gap close pass does NOT crash', () => {
    const crashes: string[] = [];
    const gameplay = makeGameplay(arena('wall'), crashes);
    const st = gameplay.state;
    // Target wall face at x=660. Car long axis along y; its flat flank sits
    // at vehicleBodyShape().halfWidth, so 0.5 units of REAL gap remain.
    st.angle = Math.PI / 2;
    st.x = 660 - 0.5 - vehicleBodyShape().halfWidth;
    st.y = 200;
    st.speed = 0;
    burnGrace(gameplay);
    for (let i = 0; i < 90; i += 1) {
      gameplay.update(1 / 60, input({ throttle: 1 }));
      if (gameplay.isFailed) break;
    }
    expect(gameplay.isFailed, crashes.join(',')).toBe(false);
  });

  it('fires exactly once and stays failed (no double restart)', () => {
    const crashes: string[] = [];
    const gameplay = makeGameplay(arena('wall'), crashes);
    const st = gameplay.state;
    st.x = 640;
    st.y = 300;
    st.angle = 0;
    st.speed = 0;
    burnGrace(gameplay);
    for (let i = 0; i < 120; i += 1) gameplay.update(1 / 60, input({ throttle: 1 }));
    expect(gameplay.collisionCount).toBe(1);
    expect(crashes).toHaveLength(1);
  });

  it('the old Level 37 ghost pose (corner kiss, visible gap) does NOT crash', () => {
    const level = roadLevelAt(36);
    const crashes: string[] = [];
    const gameplay = makeGameplay(level, crashes);
    const st = gameplay.state;
    // Exact frozen pose from the ghost-hit repro: the RECT boxes kissed
    // corner-to-corner at 0.01-0.17 units while the visible bodies had a
    // clear gap. The chamfered body collider must not see a contact.
    st.x = 743.1;
    st.y = 423.8;
    st.angle = -0.336;
    st.speed = 0;
    for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input());
    // Creep backwards for a full second: still only the empty bbox corners.
    for (let i = 0; i < 60 && !gameplay.isFailed; i += 1) {
      gameplay.update(1 / 60, input({ gear: 'R', reverse: true, throttle: 0.06 }));
    }
    expect(gameplay.isFailed, `ghost crash: ${crashes.join(',')}`).toBe(false);
    expect(crashes).toEqual([]);
  });

  it('a REAL body overlap at the same spot still crashes', () => {
    const level = roadLevelAt(36);
    const crashes: string[] = [];
    const gameplay = makeGameplay(level, crashes);
    const st = gameplay.state;
    // Park the car right on top of the slot neighbour (centers ~11 units
    // apart): the visible bodies genuinely interpenetrate.
    st.x = 720;
    st.y = 460;
    st.angle = -0.336;
    st.speed = 0;
    for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input());
    gameplay.update(1 / 60, input());
    expect(gameplay.isFailed, 'real overlap must crash').toBe(true);
    expect(crashes).toHaveLength(1);
    expect(crashes[0]!.startsWith('parked:')).toBe(true);
  });
});

describe('collider shape contracts', () => {
  it('the mesh normalises to 78x38 (full bbox, mirrors included)', () => {
    expect(CAR_2D_COLLISION_LENGTH).toBe(CAR_2D_LENGTH);
    expect(CAR_2D_COLLISION_WIDTH).toBe(CAR_2D_WIDTH);
    expect(vehicleFootprint()).toEqual({ length: 78, width: 38 });
  });

  it('the collider is the chamfered body INSIDE that mesh box', () => {
    for (const model of ['compact', 'pickup', 'sport', 'suv2', 'suv4', 'truck']) {
      const shape = vehicleBodyShape(model);
      expect(shape.halfLength, `${model} length`).toBeLessThanOrEqual(CAR_2D_LENGTH / 2);
      expect(shape.halfWidth, `${model} width`).toBeLessThanOrEqual(CAR_2D_WIDTH / 2);
      expect(shape.chamfer, `${model} chamfer`).toBeGreaterThan(0);
    }
  });

  it('an unknown garage definition falls back to the conservative default shape', () => {
    const fake = { id: 'future_wide_truck', lengthM: 9.9, widthM: 4.4 };
    // Mesh normalisation stays 78x38 for every model...
    expect(vehicleFootprint(fake)).toEqual({ length: 78, width: 38 });
    // ...and its collider falls back to the measured-safe default until a
    // profile is added (no collision-code change needed).
    expect(vehicleBodyShape('future_wide_truck')).toEqual(DEFAULT_VEHICLE_BODY_SHAPE);
  });

  it('maps every collision kind to one central i18n key', () => {
    expect(crashMessageKeyForTag('barrier')).toBe('crash.wall');
    expect(crashMessageKeyForTag('cone')).toBe('crash.cone');
    expect(crashMessageKeyForTag('vehicle')).toBe('crash.vehicle');
    expect(crashMessageKeyForTag(null)).toBe('crash.generic');
  });
});
