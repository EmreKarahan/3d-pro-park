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
 * Ghost-collision fix ("Hiçbir şeye değmediğim halde ÇARPTIN") + the slide
 * escape policy that replaced the original stop-at-contact response.
 *
 * Root cause (measured with the ?debug=1 freeze forensics, all 6 GLB models):
 * the standard reverse-park line on Level 37 touches the slot neighbour
 * corner-to-corner at 0.01-0.17 units of SAT penetration - the hitbox is
 * correctly inside the 78x38 painted body, but the collision was counted the
 * moment the BOXES kissed at epsilon depth.
 *
 * Policy: shallow wall/parked contacts NEVER fail the run. The response is a
 * SLIDE: only the velocity component that presses into the collider is
 * cancelled, the car leans and slides along bodies, and a soft per-frame
 * de-penetration keeps the overlap bounded. A crash still fires when the car
 * ARRIVES at speed (>= CAR_2D_TOUCH_IMPACT_SPEED, above max reverse 0.95) or
 * on mover/cone overlap or deep (> COLLISION_GRAZE_DEPTH) impacts.
 */
describe('RoadGameplay touch vs crash (ghost fix)', () => {
  /** Exact frozen contact pose recorded from the browser repro (Level 37). */
  const GHOST_POSE = { x: 743.1, y: 423.8, angle: -0.336 };
  const L37 = 36;

  function level37Gameplay() {
    const crashes: string[] = [];
    const stuckHints: string[] = [];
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
      onStuck: (hint) => stuckHints.push(hint),
    });
    return { gameplay, crashes, stuckHints };
  }

  it('a slow reverse touch into the parked neighbour never crashes', () => {
    const { gameplay, crashes } = level37Gameplay();
    const st = gameplay.state;
    st.x = GHOST_POSE.x;
    st.y = GHOST_POSE.y;
    st.angle = GHOST_POSE.angle;
    st.speed = 0;
    // Burn the 30-step spawn grace while fully stopped (the contact pose is
    // already valid; in-game the player is long past grace at this point).
    for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input());

    // A PARKING-speed reverse press for 1.5 s: speed peaks at ~0.35 units/step,
    // far below CRASH_CLOSING_SPEED (0.62). A touch/lean must never fail.
    for (let i = 0; i < 90; i += 1) {
      gameplay.update(1 / 60, input({ gear: 'R', reverse: true, throttle: 0.1 }));
      expect(Math.abs(st.speed)).toBeLessThan(0.45);
      expect(gameplay.isFailed, `failed at step ${i}: ${crashes.join(',')}`).toBe(false);
      // Slide + de-penetration keep the overlap bounded.
      expect(gameplay.staticContactDepth, `sank at step ${i}`).toBeLessThan(1.5);
    }
    expect(gameplay.collisionCount).toBe(0);
    expect(crashes).toEqual([]);
    // It must have actually TOUCHED (otherwise the test proves nothing).
    expect(gameplay.lastGraze).not.toBeNull();
  });

  it('a floor-it REVERSE ram into the parked row IS a crash', () => {
    // The old stop-at-contact policy could never fail in reverse (reverse max
    // 0.95 < the old 1.0 absolute-speed threshold). Closing speed fixes that:
    // reverse max is 65% above CRASH_CLOSING_SPEED.
    const { gameplay, crashes } = level37Gameplay();
    const st = gameplay.state;
    // Clear of the slot neighbour, nose along +x, then reverse hard into the
    // parked row at y=470 (approach from y=430).
    st.x = 550;
    st.y = 425;
    st.angle = -Math.PI / 2; // nose toward -y, tail toward the row
    st.speed = 0;
    for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input());
    let steps = 0;
    while (!gameplay.isFailed && steps < 600) {
      gameplay.update(1 / 60, input({ gear: 'R', reverse: true, throttle: 1 }));
      steps += 1;
    }
    expect(gameplay.isFailed, 'full-throttle reverse ram must crash').toBe(true);
    expect(crashes.length).toBe(1);
    expect(crashes[0]).toContain('parked');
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

/**
 * "Ne ileri ne geri" lockup fix: a car resting in shallow contact MUST be
 * able to drive away. The response is slide + soft de-penetration, so the
 * escaping motion is never rejected. These tests use a small deterministic
 * level (no movers - real-level scanning lives in escape.test.ts) and put
 * the car nose-first into a parked body at two depths (epsilon 0.05 and
 * deep graze 1.2), asserting:
 *   - reversing away MOVES the car and frees it within 60 frames,
 *   - pressing INTO the body cannot deepen the overlap or fail the run,
 *   - a wedged car (wall both sides) trips the 1.5 s stuck safety net
 *     (escape push + "Sıkıştın, ters yöne git" toast).
 */
describe('RoadGameplay escape from contact (slide policy)', () => {
  /** Open 800x600 box with one parked car in the middle + a 73-unit slot. */
  function syntheticLevel(): any {
    const t = 25;
    return {
      name: 'test',
      parTime: 60,
      start: { x: 150, y: 520, angle: 0 },
      target: { x: 740, y: 560, angle: 0, w: 90, h: 50, tolD: 8, tolA: 0.12 },
      walls: [
        { x: 0, y: 0, w: 800, h: t },
        { x: 0, y: 575, w: 800, h: t },
        { x: 0, y: 0, w: t, h: 600 },
        { x: 775, y: 0, w: t, h: 600 },
        // Horizontal squeeze slot: faces at y=286 and y=359 (73 apart).
        { x: 100, y: 213, w: 300, h: 73 },
        { x: 100, y: 359, w: 300, h: 73 },
      ],
      parkedCars: [{ x: 550, y: 450, w: 78, h: 38, angle: 0 }],
      cones: [],
      movers: [],
    };
  }

  function makeGameplay(stuckHints: string[]) {
    const mesh = {
      position: { set() {} },
      rotation: { y: 0 },
      userData: {} as Record<string, unknown>,
    } as unknown as THREE.Object3D;
    const gameplay = new RoadGameplay({
      level: syntheticLevel(),
      carMesh: mesh,
      moverMeshes: [],
      movers: [],
      onCollision: () => {},
      onComplete: () => {},
      onStuck: (hint) => stuckHints.push(hint),
    });
    return gameplay;
  }

  /**
   * Rest the car nose-first (+y heading) on the top face of the parked body
   * at (550,450): face y = 450-18 = 432; slide until measured depth matches.
   */
  function pressIntoParked(gameplay: RoadGameplay, targetDepth: number) {
    const st = gameplay.state;
    st.angle = Math.PI / 2;
    st.speed = 0;
    st.x = 550;
    st.y = 432 - 37 + targetDepth;
    for (let i = 0; i < 25; i += 1) {
      const d = gameplay.staticContactDepth;
      if (Math.abs(d - targetDepth) < 0.01) break;
      st.y += targetDepth - d;
    }
    expect(gameplay.staticContactDepth).toBeGreaterThan(0);
    // Burn spawn grace while resting in the contact pose.
    for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input());
    return { startX: st.x, startY: st.y };
  }

  for (const depth of [0.05, 1.2]) {
    it(`depth ${depth}: reversing away escapes within 60 frames`, () => {
      const gameplay = makeGameplay([]);
      const { startX, startY } = pressIntoParked(gameplay, depth);
      const st = gameplay.state;
      for (let i = 0; i < 60 && Math.hypot(st.x - startX, st.y - startY) < 8; i += 1) {
        gameplay.update(1 / 60, input({ gear: 'R', reverse: true, throttle: 1 }));
      }
      expect(gameplay.isFailed).toBe(false);
      expect(Math.hypot(st.x - startX, st.y - startY), 'did not move').toBeGreaterThanOrEqual(8);
      expect(gameplay.staticContactDepth).toBe(0);
    });

    it(`depth ${depth}: steering-away drive escapes too`, () => {
      const gameplay = makeGameplay([]);
      const { startX, startY } = pressIntoParked(gameplay, depth);
      const st = gameplay.state;
      for (let i = 0; i < 60 && Math.hypot(st.x - startX, st.y - startY) < 8; i += 1) {
        gameplay.update(1 / 60, input({ gear: 'R', reverse: true, throttle: 1, steer: 0.6 }));
      }
      expect(gameplay.isFailed).toBe(false);
      expect(Math.hypot(st.x - startX, st.y - startY), 'did not move').toBeGreaterThanOrEqual(8);
    });

    it(`depth ${depth}: pressing INTO the body is blocked but never fails`, () => {
      const gameplay = makeGameplay([]);
      pressIntoParked(gameplay, depth);
      const st = gameplay.state;
      for (let i = 0; i < 240; i += 1) {
        gameplay.update(1 / 60, input({ gear: 'D', throttle: 0.5 }));
        expect(gameplay.isFailed, `failed at step ${i}`).toBe(false);
        // The car can lean/slide but never sink deep enough to be a crash.
        expect(gameplay.staticContactDepth).toBeLessThan(1.5);
        expect(st.y, 'passed through the parked body').toBeLessThan(450);
      }
    });
  }

  it('wedged in a tight slot: 1.5 s stuck net fires escape push + toast', () => {
    const stuckHints: string[] = [];
    const gameplay = makeGameplay(stuckHints);
    const st = gameplay.state;
    // 73-unit slot, 74-long car: 0.5 deep on the nose wall AND the tail wall.
    st.x = 250;
    st.y = 322.5;
    st.angle = Math.PI / 2;
    st.speed = 0;
    expect(gameplay.staticContactDepth).toBeGreaterThan(0.4);
    for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input());
    const before = { x: st.x, y: st.y };
    let maxDisplacement = 0;
    for (let i = 0; i < 150; i += 1) {
      gameplay.update(1 / 60, input({ gear: 'D', throttle: 1 }));
      expect(gameplay.isFailed, `failed at step ${i}`).toBe(false);
      maxDisplacement = Math.max(maxDisplacement, Math.hypot(st.x - before.x, st.y - before.y));
    }
    // Throttle held in contact for 2.5 s without moving: the net MUST fire.
    expect(stuckHints.length, 'stuck safety net never fired').toBeGreaterThanOrEqual(1);
    // Gameplay now reports a translation KEY, never copy.
    expect(stuckHints[0]).toBe('road.stuckHint');
    // The escape push actually displaced the car (it may oscillate back
    // afterwards, so measure the largest excursion during the run).
    expect(maxDisplacement).toBeGreaterThan(0.5);
  });

  it('broad escape harness exists as a separate suite', () => {
    // Guard: the 50-level automated escape scan lives in escape.test.ts so
    // it can be timed and reported on its own.
    const source = readFileSync(new URL('./escape.test.ts', import.meta.url), 'utf8');
    expect(source).toContain('escape harness');
  });
});
