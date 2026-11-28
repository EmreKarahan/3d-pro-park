import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { RoadGameplay } from './RoadGameplay';
import { roadLevelAt } from '../content/roads/levels';
import {
  CAR_2D_COLLISION_LENGTH,
  CAR_2D_COLLISION_WIDTH,
  CAR_2D_LENGTH,
  CAR_2D_TOUCH_IMPACT_SPEED,
  CAR_2D_WIDTH,
} from '../content/street/streetConstants';
import type { GameInputState } from '../input/types';

/**
 * Brake/ reverse light rules (task 1):
 * - brake pedal lights them immediately, releasing turns them off,
 * - P while stopped also lights them,
 * - reversing shows the white lamps,
 * - accelerating keeps them dark.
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

function makeGameplay(levelIndex = 0) {
  const calls: Array<{ brake: boolean; reverse: boolean }> = [];
  const mesh = {
    position: { set() {} },
    rotation: { y: 0 },
    userData: {} as Record<string, unknown>,
  } as unknown as THREE.Object3D;
  const level = roadLevelAt(levelIndex);
  const gameplay = new RoadGameplay({
    level,
    carMesh: mesh,
    moverMeshes: [],
    movers: level.movers,
    carLights: { setLights: (brake, reverse) => calls.push({ brake, reverse }) },
    onCollision: () => {},
    onComplete: () => {},
  });
  return { gameplay, calls };
}

describe('RoadGameplay brake lights', () => {
  it('lights on brake, clears when released', () => {
    const { gameplay, calls } = makeGameplay();
    // 60 fixed steps of throttle: lights must stay off.
    for (let i = 0; i < 60; i += 1) gameplay.update(1 / 60, input({ throttle: 1 }));
    expect(calls.every((call) => call.brake === false)).toBe(true);

    gameplay.update(1 / 60, input({ brake: 1 }));
    expect(calls.at(-1)).toEqual({ brake: true, reverse: false });

    // Brake released but still coasting: deceleration keeps them on until
    // the car settles, then they must go off.
    for (let i = 0; i < 600; i += 1) gameplay.update(1 / 60, input());
    expect(calls.at(-1)?.brake).toBe(false);
  });

  it('lights them in P while stopped and in R when reversing', () => {
    const { gameplay, calls } = makeGameplay();
    gameplay.update(1 / 60, input({ gear: 'P' }));
    expect(calls.at(-1)?.brake).toBe(true);

    for (let i = 0; i < 120; i += 1) {
      gameplay.update(1 / 60, input({ gear: 'R', reverse: true, throttle: 1 }));
    }
    expect(calls.at(-1)).toEqual({ brake: false, reverse: true });
  });
});

/**
 * Ghost-collision fix ("Hiçbir şeye değmediğim halde ÇARPTIN").
 *
 * Root cause (measured with the ?debug=1 freeze forensics, all 6 GLB models):
 * the standard reverse-park line on Level 37 touches the slot neighbour
 * corner-to-corner at 0.01-0.17 units of SAT penetration - the hitbox is
 * correctly inside the 78x38 painted body, but the collision was counted the
 * moment the BOXES kissed at epsilon depth.
 *
 * Fix: shallow wall/parked contacts stop the car at the contact pose (the
 * sub-step is rejected, so penetration never grows and the bodies keep their
 * visible gap). A crash still fires when the car ARRIVES at speed (>= 1.0,
 * above max reverse 0.95) or on mover/cone overlap.
 */
describe('RoadGameplay touch vs crash (ghost fix)', () => {
  /** Exact frozen contact pose recorded from the browser repro (Level 37). */
  const GHOST_POSE = { x: 743.1, y: 423.8, angle: -0.336 };
  const L37 = 36;

  function level37Gameplay() {
    const crashes: string[] = [];
    const mesh = {
      position: { set() {} },
      rotation: { y: 0 },
      userData: {} as Record<string, unknown>,
    } as unknown as THREE.Object3D;
    const level = roadLevelAt(L37);
    const gameplay = new RoadGameplay({
      level,
      carMesh: mesh,
      moverMeshes: [],
      movers: level.movers,
      onCollision: (kind, detail) => crashes.push(`${kind}:${detail}`),
      onComplete: () => {},
    });
    return { gameplay, crashes };
  }

  it('floor-it reverse into the parked neighbour STOPS instead of crashing', () => {
    const { gameplay, crashes } = level37Gameplay();
    const st = gameplay.state;
    st.x = GHOST_POSE.x;
    st.y = GHOST_POSE.y;
    st.angle = GHOST_POSE.angle;
    st.speed = 0;
    // Burn the 30-step spawn grace while fully stopped (the contact pose is
    // already valid; in-game the player is long past grace at this point).
    for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input());

    // Hold reverse full throttle for 4 s driving straight into the corner.
    for (let i = 0; i < 240; i += 1) {
      gameplay.update(1 / 60, input({ gear: 'R', reverse: true, throttle: 1 }));
      expect(gameplay.isFailed, `failed at step ${i}: ${crashes.join(',')}`).toBe(false);
    }
    expect(gameplay.collisionCount).toBe(0);
    expect(crashes).toEqual([]);
    // It must have actually TOUCHED (otherwise the test proves nothing) and
    // stopped near the contact pose instead of sinking through.
    expect(gameplay.lastGraze).not.toBeNull();
    expect(Math.abs(st.x - GHOST_POSE.x)).toBeLessThan(6);
  });

  it('a real high-speed impact into a barrier still fails', () => {
    const { gameplay, crashes } = level37Gameplay();
    const st = gameplay.state;
    // Near the left edge, facing the top barrier (inner face y=135), full
    // throttle. y=250 keeps a safe gap from the mover lane (y=330) so the
    // only possible failure is the wall impact itself.
    st.x = 200;
    st.y = 250;
    st.angle = -Math.PI / 2;
    st.speed = 0;
    for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input());
    let steps = 0;
    while (!gameplay.isFailed && steps < 900) {
      gameplay.update(1 / 60, input({ gear: 'D', throttle: 1 }));
      steps += 1;
    }
    expect(gameplay.isFailed, 'high-speed barrier impact must crash').toBe(true);
    expect(gameplay.collisionCount).toBe(1);
    expect(crashes.length).toBe(1);
    expect(crashes[0]).toContain('wall');
    expect(crashes[0]).toContain('@impact');
  });

  it('colliders are derived from one visible footprint (max 2-unit deviation)', () => {
    // Player box = painted body footprint minus 2 units per side...
    expect(CAR_2D_COLLISION_LENGTH).toBe(CAR_2D_LENGTH - 4);
    expect(CAR_2D_COLLISION_WIDTH).toBe(CAR_2D_WIDTH - 4);
    expect(CAR_2D_COLLISION_LENGTH).toBe(74);
    expect(CAR_2D_COLLISION_WIDTH).toBe(34);
    // ...traffic boxes (data w-2/h-2) are 1 unit inside on every side.
    expect(CAR_2D_LENGTH - 2).toBe(76);
    // Every GLB is scale-normalised to the SAME footprint constant:
    // RoadCarFactory must derive its mesh size from streetConstants, never
    // from its own literals (single source of truth for mesh + box).
    const factorySource = readFileSync(new URL('../rendering/RoadCarFactory.ts', import.meta.url), 'utf8');
    expect(factorySource).toContain('CAR_2D_LENGTH * SCALE_3D');
    expect(factorySource).toContain('CAR_2D_WIDTH * SCALE_3D');
    expect(CAR_2D_TOUCH_IMPACT_SPEED).toBeGreaterThan(0.95); // > max reverse speed
  });
});
