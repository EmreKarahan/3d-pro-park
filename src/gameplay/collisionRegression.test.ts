import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { RoadGameplay } from './RoadGameplay';
import type { RoadLevel } from '../content/roads/levels';
import { roadLevelAt } from '../content/roads/levels';
import { vehicleBodyShape } from './collisionRules';
import { getChamferedCorners, type Vec2 } from '../content/roads/geometry2d';
import { polygonDistance } from '../content/roads/planner';
import type { GameInputState } from '../input/types';

/**
 * SECTION I (physics layer) of the collision verification task: regressions
 * for the previously reported issues.
 *
 *  1. Truck slowly LEANING into the outer wall on Level 5 (user repro):
 *     creeping at 0.02 units/step must end in a crash, and at the crash pose
 *     the visible bodies must be within 0.5 units (a real touch, no ghost).
 *  2. Reverse gear into a barrier at creep and at speed: crash.
 *  3. No "freeze at contact pose" dead-end: the run ends the step the
 *     contact is detected (covered by crashFlow.test.ts; here with the
 *     exact user repro level).
 *
 * The lamp/wheel/garage/i18n regressions are covered by the existing suites
 * (npm test) and tools/verify-road.cjs — see the report.
 */

function mesh(): THREE.Object3D {
  return {
    position: { set() {} },
    rotation: { y: 0 },
    userData: {} as Record<string, unknown>,
  } as unknown as THREE.Object3D;
}

function input(partial: Partial<GameInputState> = {}): GameInputState {
  return { throttle: 0, brake: 0, steer: 0, reverse: false, horn: false, gear: 'P', ...partial };
}

function truckPoly(x: number, y: number, angle: number): Vec2[] {
  const s = vehicleBodyShape('truck');
  return getChamferedCorners(x, y, s.halfLength * 2, s.halfWidth * 2, angle, s.chamfer);
}

function wallPoly(w: { x: number; y: number; w: number; h: number }): Vec2[] {
  return getChamferedCorners(w.x + w.w / 2, w.y + w.h / 2, w.w, w.h, 0, 0);
}

describe('collision regressions (section I)', () => {
  it('truck on L5: slowly leaning into the outer wall crashes on visible contact', () => {
    // Level 5, left outer frame wall (inner face x=125, the original repro).
    const level = roadLevelAt(4);
    const outer = level.walls.find((w) => w.w <= 30 && w.h >= 300) ?? level.walls[2]!;
    const rightFace = outer.x + outer.w;
    expect(rightFace).toBe(125);
    const gameplay = new RoadGameplay({
      level,
      carMesh: mesh(),
      moverMeshes: level.movers.map(() => mesh()),
      movers: level.movers,
      playerModel: 'truck',
      onCollision: () => {},
      onComplete: () => {},
    });
    const st = gameplay.state;
    // Pose from the original repro: nose toward the wall, 3 units clear.
    st.angle = Math.PI;
    st.x = rightFace + vehicleBodyShape('truck').halfLength + 3;
    st.y = 200;
    st.speed = 0;
    for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input());
    // Creep at exactly 0.02 units/step toward the wall.
    let steps = 0;
    for (; steps < 600 && !gameplay.isFailed; steps += 1) {
      st.x -= 0.02;
      gameplay.update(1 / 60, input());
    }
    expect(gameplay.isFailed, `truck never crashed into the outer wall (${steps} steps)`).toBe(true);
    const distance = polygonDistance(truckPoly(st.x, st.y, st.angle), wallPoly(outer));
    expect(distance, `ghost crash: visible bodies ${distance.toFixed(2)} apart`).toBeLessThanOrEqual(0.5);
  });

  it('truck on L5: standing 0.5 units off the outer wall does NOT crash', () => {
    // Level 5, left outer frame wall (inner face x=125, the original repro).
    const level = roadLevelAt(4);
    const outer = level.walls.find((w) => w.w <= 30 && w.h >= 300) ?? level.walls[2]!;
    const rightFace = outer.x + outer.w;
    const gameplay = new RoadGameplay({
      level,
      carMesh: mesh(),
      moverMeshes: level.movers.map(() => mesh()),
      movers: level.movers,
      playerModel: 'truck',
      onCollision: () => {},
      onComplete: () => {},
    });
    const st = gameplay.state;
    st.angle = Math.PI;
    st.x = rightFace + vehicleBodyShape('truck').halfLength + 0.5;
    st.y = 200;
    st.speed = 0;
    for (let i = 0; i < 300; i += 1) gameplay.update(1 / 60, input());
    expect(gameplay.isFailed, '0.5-unit wall clearance must not crash').toBe(false);
  });

  it('reverse gear into a barrier: crash at creep speed and at max reverse', () => {
    const build = (): RoadLevel => ({
      nameKey: 'level.1.name',
      parTime: 60,
      start: { x: 500, y: 300, angle: 0 },
      target: { x: 1100, y: 80, angle: 0, w: 60, h: 40, tolD: 5, tolA: 0.1 },
      walls: [
        { x: 0, y: 0, w: 1200, h: 30 },
        { x: 0, y: 620, w: 1200, h: 30 },
        { x: 250, y: 100, w: 25, h: 400 },
      ],
      parkedCars: [],
      cones: [],
      movers: [],
    });

    const run = (speed: number): boolean => {
      const level = build();
      const gameplay = new RoadGameplay({
        level,
        carMesh: mesh(),
        moverMeshes: [],
        movers: [],
        playerModel: 'sport',
        onCollision: () => {},
        onComplete: () => {},
      });
      const st = gameplay.state;
      // Back toward the barrier on the left: heading +x, reverse motion -x.
      // Start ~50 units clear so even the 0.02 creep reaches it.
      st.x = 360;
      st.angle = 0;
      st.speed = 0;
      for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input());
      for (let i = 0; i < 5000 && !gameplay.isFailed; i += 1) {
        st.speed = -(speed + 0.022);
        gameplay.update(1 / 60, input({ gear: 'R', reverse: true }));
      }
      return gameplay.isFailed;
    };

    expect(run(0.02), 'reverse creep into the barrier must crash').toBe(true);
    expect(run(0.95), 'max-speed reverse into the barrier must crash').toBe(true);
  });

  it('no contact-pose freeze: the level ends on the contact step itself', () => {
    // The pre-zero-tolerance bug: the car leaned/glued against walls and the
    // run continued. Now ANY contact must fail the run at that very step.
    const level = roadLevelAt(4);
    const outer = level.walls.find((w) => w.w <= 30 && w.h >= 300) ?? level.walls[2]!;
    const rightFace = outer.x + outer.w;
    const gameplay = new RoadGameplay({
      level,
      carMesh: mesh(),
      moverMeshes: level.movers.map(() => mesh()),
      movers: level.movers,
      playerModel: 'pickup',
      onCollision: () => {},
      onComplete: () => {},
    });
    const st = gameplay.state;
    st.angle = Math.PI;
    st.x = rightFace + vehicleBodyShape('pickup').halfLength + 3;
    st.y = 200;
    st.speed = 0;
    for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input());
    let firstContactStep = -1;
    for (let step = 0; step < 600; step += 1) {
      st.x -= 0.05;
      gameplay.update(1 / 60, input());
      if (gameplay.isFailed) {
        firstContactStep = step;
        break;
      }
    }
    expect(firstContactStep).toBeGreaterThanOrEqual(0);
    // The car barely penetrated when the run ended: the collider was within
    // one creep step (0.05) plus the sub-step bound of the contact surface.
    const distance = polygonDistance(truckPoly(st.x, st.y, st.angle), wallPoly(outer));
    expect(distance).toBeLessThanOrEqual(0.5);
    // And the objective/timer stopped with it (no zombie run).
    const elapsedAtFail = gameplay.elapsed;
    for (let i = 0; i < 120; i += 1) gameplay.update(1 / 60, input());
    expect(gameplay.elapsed).toBe(elapsedAtFail);
  });
});
