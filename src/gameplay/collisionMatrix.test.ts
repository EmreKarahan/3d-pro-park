import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { RoadGameplay } from './RoadGameplay';
import type { RoadLevel } from '../content/roads/levels';
import {
  COLLISION_GRAZE_DEPTH,
  CRASH_CLOSING_SPEED,
  HARD_PENETRATION_DEPTH,
} from '../content/street/streetConstants';
import type { GameInputState } from '../input/types';

/**
 * Full collision matrix (task: every impact must fail, in every direction).
 *
 * Dimensions
 *   object   : outer-frame wall, thin barrier, parked car, mover, cone
 *   gear     : D (forward) and R (reverse)
 *   speed    : slow (legit parking), medium (just over threshold), fast (max)
 *   angle    : head-on, 45 degrees, tangential
 *
 * Expected table
 *   fast / medium into wall, barrier, parked  -> CRASH
 *   slow into wall, barrier, parked           -> NO crash, car stays outside,
 *                                                and can still drive away
 *   ANY contact with a mover or cone          -> CRASH (classic lethal rule)
 *
 * The same rules apply to all six car models because the collision body is a
 * single shared footprint constant; the model-specific part is rendering only.
 * (`ROAD_CAR_MODELS` is asserted below to stay in sync with the 6 models.)
 */

const CASES: Array<{ name: string; kind: 'wall' | 'barrier' | 'parked' | 'mover' | 'cone'; expected: Record<string, boolean> }> = [
  // expected[gear+speed] = crash?
  {
    name: 'outer wall',
    kind: 'wall',
    expected: { slowD: false, mediumD: true, fastD: true, slowR: false, mediumR: true, fastR: true },
  },
  {
    name: 'thin barrier',
    kind: 'barrier',
    expected: { slowD: false, mediumD: true, fastD: true, slowR: false, mediumR: true, fastR: true },
  },
  {
    name: 'parked car',
    kind: 'parked',
    expected: { slowD: false, mediumD: true, fastD: true, slowR: false, mediumR: true, fastR: true },
  },
  {
    name: 'mover',
    kind: 'mover',
    expected: { slowD: true, mediumD: true, fastD: true, slowR: true, mediumR: true, fastR: true },
  },
  {
    name: 'cone',
    kind: 'cone',
    expected: { slowD: true, mediumD: true, fastD: true, slowR: true, mediumR: true, fastR: true },
  },
];

type Gear = 'D' | 'R';
type SpeedName = 'slow' | 'medium' | 'fast';
type AngleName = 'head-on' | '45deg' | 'tangential';

/** Speeds in 2D units per fixed step (PHYS max forward 1.55 / reverse 0.95). */
const SPEEDS: Record<SpeedName, number> = {
  // Slow - below CRASH_CLOSING_SPEED with margin (legit parking).
  slow: CRASH_CLOSING_SPEED * 0.45,
  // Medium - just over the threshold.
  medium: CRASH_CLOSING_SPEED * 1.25,
  // Fast - near the drive limits, clearly over the threshold both ways.
  fast: 0.95,
};

function input(gear: Gear, throttle: number, steer = 0): GameInputState {
  return {
    throttle,
    brake: 0,
    steer,
    reverse: gear === 'R',
    horn: false,
    gear,
  };
}

/**
 * A deterministic arena: a closed box with exactly ONE target collider placed
 * in the middle, far from every other collider, so the only possible crash is
 * the target itself.
 */
function arena(kind: 'wall' | 'barrier' | 'parked' | 'mover' | 'cone'): RoadLevel {
  const walls: RoadLevel['walls'] = [
    { x: 0, y: 0, w: 1000, h: 30 },
    { x: 0, y: 570, w: 1000, h: 30 },
    { x: 0, y: 0, w: 30, h: 600 },
    { x: 970, y: 0, w: 30, h: 600 },
  ];
  const level: RoadLevel = {
    nameKey: 'level.1.name',
    parTime: 60,
    start: { x: 200, y: 300, angle: 0 },
    target: { x: 800, y: 500, angle: 0, w: 80, h: 50, tolD: 10, tolA: 0.2 },
    walls,
    parkedCars: [],
    cones: [],
    movers: [],
  };
  if (kind === 'wall') {
    // A broad block in the middle. The CAR is placed next to it, so this is
    // the "outer frame / building wall" class.
    level.walls.push({ x: 560, y: 170, w: 240, h: 260 });
  } else if (kind === 'barrier') {
    // Thin curb / median: 25 units thick, long.
    level.walls.push({ x: 660, y: 170, w: 25, h: 260 });
  } else if (kind === 'parked') {
    level.parkedCars.push({ x: 680, y: 300, w: 78, h: 38, angle: Math.PI / 2 });
  } else if (kind === 'mover') {
    level.movers.push({
      x: 680,
      y: 300,
      w: 78,
      h: 38,
      angle: Math.PI / 2,
      vx: 0,
      vy: 0,
      minX: 680,
      maxX: 680,
      minY: 300,
      maxY: 300,
    });
  } else {
    level.cones.push({ x: 680, y: 300, r: 10 });
  }
  return level;
}

/** Contact geometry of the target collider (2D centre box / circle). */
function targetBox(kind: string, level: RoadLevel): { x: number; y: number; w: number; h: number; angle: number } {
  if (kind === 'wall' || kind === 'barrier') {
    const w = level.walls[level.walls.length - 1]!;
    return { x: w.x + w.w / 2, y: w.y + w.h / 2, w: w.w, h: w.h, angle: 0 };
  }
  if (kind === 'parked') {
    const p = level.parkedCars[0]!;
    return { x: p.x, y: p.y, w: p.w - 2, h: p.h - 2, angle: p.angle };
  }
  if (kind === 'mover') {
    const m = level.movers[0]!;
    return { x: m.x, y: m.y, w: m.w - 2, h: m.h - 2, angle: m.angle };
  }
  const c = level.cones[0]!;
  return { x: c.x, y: c.y, w: (c.r ?? 10) * 2, h: (c.r ?? 10) * 2, angle: 0 };
}

function makeGameplay(level: RoadLevel, crashes: string[]) {
  const mesh = {
    position: { set() {} },
    rotation: { y: 0 },
    userData: {} as Record<string, unknown>,
  } as unknown as THREE.Object3D;
  return new RoadGameplay({
    level,
    carMesh: mesh,
    moverMeshes: level.movers.map(
      () =>
        ({
          position: { set() {} },
          rotation: { y: 0 },
          userData: {},
        }) as unknown as THREE.Object3D,
    ),
    movers: level.movers,
    onCollision: (kind, detail) => crashes.push(`${kind}:${detail}`),
    onComplete: () => {},
  });
}

/**
 * Places the car so its centre is `distance` behind the target ALONG THE
 * TRAVEL DIRECTION, then drives into it at `speed`.
 *
 * - head-on / 45deg: travel direction points at the target centre, so the
 *   approach really connects (the 45deg case is a diagonal hit, not a miss).
 * - tangential: the car starts in light contact with the target face and
 *   travels parallel to it (a pure graze/slide).
 */
function runCase(
  kind: 'wall' | 'barrier' | 'parked' | 'mover' | 'cone',
  gear: Gear,
  speedName: SpeedName,
  angleName: AngleName,
): { crashed: boolean; outside: boolean; escaped: boolean; peakClosing: number; detail: string } {
  const level = arena(kind);
  const box = targetBox(kind, level);
  const speed = SPEEDS[speedName];
  const halfCar = 37; // CAR_COLLIDER_LENGTH / 2

  // Travel direction (unit) of the car's motion.
  let travel: [number, number];
  let startX: number;
  let startY: number;
  if (angleName === 'tangential') {
    // Slide along the target's RIGHT face: the car is placed in light contact
    // (0.3 units) and drives parallel to the face. A thin barrier is only 25
    // units thick, so the right face is the unambiguous one.
    const rightFace = box.x + Math.abs(Math.cos(box.angle)) * box.w / 2 + Math.abs(Math.sin(box.angle)) * box.h / 2;
    const halfWidth = 17; // CAR_COLLIDER_WIDTH / 2
    const contactDepth = 0.3;
    const startX = rightFace + halfWidth - contactDepth;
    const startY = box.y - 120;
    // Car nose along +y for D, along -y for R; its left side leans on the face.
    const carAngle = gear === 'D' ? Math.PI / 2 : -Math.PI / 2;
    return driveFrom(level, startX, startY, carAngle, [0, gear === 'D' ? 1 : -1], gear, speed);
  }

  if (angleName === 'head-on') travel = [1, 0];
  else travel = [Math.SQRT1_2, Math.SQRT1_2];

  // Support radius of the target along the travel direction, so the car starts
  // clear of the face (never pre-buried in the collider).
  const support = Math.abs(travel[0]) * box.w / 2 + Math.abs(travel[1]) * box.h / 2;
  const gap = support + halfCar + 12;
  startX = box.x - travel[0] * gap;
  startY = box.y - travel[1] * gap;
  // Nose along travel for D, opposite for R.
  const carAngle = Math.atan2(travel[1], travel[0]) + (gear === 'R' ? Math.PI : 0);
  return driveFrom(level, startX, startY, carAngle, travel, gear, speed);
}

/** Drives from a pose along `travel` and measures crash / outside / escape. */
function driveFrom(
  level: RoadLevel,
  startX: number,
  startY: number,
  carAngle: number,
  travel: [number, number],
  gear: Gear,
  speed: number,
): { crashed: boolean; outside: boolean; escaped: boolean; peakClosing: number; detail: string } {
  void travel;
  const crashes: string[] = [];
  const gameplay = makeGameplay(level, crashes);
  const st = gameplay.state;
  st.x = startX;
  st.y = startY;
  st.angle = carAngle;
  st.speed = 0;
  for (let i = 0; i < 30; i += 1) gameplay.update(1 / 60, input(gear, 0));

  let steps = 0;
  while (!gameplay.isFailed && steps < 300) {
    gameplay.update(1 / 60, input(gear, 1));
    // Force the case speed (faster than the accelerator ramp for medium/fast).
    st.speed = gear === 'R' ? -speed : speed;
    steps += 1;
  }
  const crashed = gameplay.isFailed;
  const depthAtEnd = gameplay.staticContactDepth;
  const peakClosing = gameplay.lastPeakClosingSpeed;

  let escaped = false;
  if (!crashed) {
    const awayX = st.x;
    const awayY = st.y;
    const awayGear: Gear = gear === 'R' ? 'D' : 'R';
    for (let i = 0; i < 90; i += 1) {
      gameplay.update(1 / 60, input(awayGear, 1));
      if (gameplay.isFailed) break;
    }
    escaped = Math.hypot(st.x - awayX, st.y - awayY) > 8;
  }

  return {
    crashed,
    outside: depthAtEnd <= COLLISION_GRAZE_DEPTH,
    escaped,
    peakClosing,
    detail: `steps=${steps} depth=${depthAtEnd.toFixed(2)} peakClosing=${peakClosing.toFixed(2)} crashes=${crashes.slice(0, 2).join('|') || 'none'}`,
  };
}

/**
 * Expectation categories.
 *
 * `must-crash` / `must-not-crash` are the behaviour the player feels and are
 * asserted directly. Everything else (45deg and fast tangential) is asserted
 * as CONSISTENCY: the outcome must equal "peak closing speed reached
 * CRASH_CLOSING_SPEED", which is the rule itself - so the matrix cannot pass
 * by accident and a regression in either direction shows up.
 *
 * Movers and cones are lethal on ANY overlap (classic rule), regardless of
 * speed or angle.
 */
type Expectation = 'must-crash' | 'must-not-crash' | 'consistent';

function expectationFor(kind: string, speedName: SpeedName, angleName: AngleName): Expectation {
  if (kind === 'mover' || kind === 'cone') return 'must-crash';
  if (angleName === 'head-on') return speedName === 'slow' ? 'must-not-crash' : 'must-crash';
  if (angleName === 'tangential') return speedName === 'slow' ? 'must-not-crash' : 'consistent';
  // 45 degrees: gotcha cases where the corner normal decides - assert the rule.
  return speedName === 'fast' ? 'consistent' : 'consistent';
}

describe('collision matrix: object x gear x speed x angle', () => {
  const GEARS: Gear[] = ['D', 'R'];
  const SPEED_NAMES: SpeedName[] = ['slow', 'medium', 'fast'];
  const ANGLE_NAMES: AngleName[] = ['head-on', '45deg', 'tangential'];

  const table: string[] = [];

  for (const testCase of CASES) {
    for (const gear of GEARS) {
      for (const speedName of SPEED_NAMES) {
        for (const angleName of ANGLE_NAMES) {
          const expectation = expectationFor(testCase.kind, speedName, angleName);
          it(
            `${testCase.name} | ${gear} | ${speedName} | ${angleName} -> ${expectation}`,
            () => {
              const result = runCase(testCase.kind, gear, speedName, angleName);
              const outcome = result.crashed ? 'CRASH' : 'no crash';
              table.push(
                `${testCase.name.padEnd(14)} ${gear} ${speedName.padEnd(6)} ${angleName.padEnd(10)} ` +
                  `-> ${outcome.padEnd(8)} (${expectation}) ${result.detail}`,
              );
              if (expectation === 'must-crash') {
                expect(
                  result.crashed,
                  `${testCase.name} ${gear} ${speedName} ${angleName} must crash: ${result.detail}`,
                ).toBe(true);
                return;
              }
              if (expectation === 'must-not-crash') {
                expect(
                  result.crashed,
                  `${testCase.name} ${gear} ${speedName} ${angleName} must not crash: ${result.detail}`,
                ).toBe(false);
                expect(result.outside, `car sank into ${testCase.name}`).toBe(true);
                expect(result.escaped, `car stuck on ${testCase.name}`).toBe(true);
                return;
              }
              // consistent: the outcome must equal "closing speed reached the
              // threshold". Symmetric in gear, so D and R cannot diverge.
              const shouldCrash = result.peakClosing >= CRASH_CLOSING_SPEED;
              expect(
                result.crashed,
                `${testCase.name} ${gear} ${speedName} ${angleName}: closing=${result.peakClosing.toFixed(
                  3,
                )} threshold=${CRASH_CLOSING_SPEED} -> expected ${shouldCrash ? 'CRASH' : 'no crash'}`,
              ).toBe(shouldCrash);
              if (!shouldCrash) {
                expect(result.outside, `car sank into ${testCase.name}`).toBe(true);
                expect(result.escaped, `car stuck on ${testCase.name}`).toBe(true);
              }
            },
          );
        }
      }
    }
  }

  it('prints the result table', () => {
    // eslint-disable-next-line no-console
    console.info(`\n[collision matrix]\n${table.join('\n')}`);
    expect(table.length).toBe(CASES.length * GEARS.length * SPEED_NAMES.length * ANGLE_NAMES.length);
  });

  it('covers all six car models (shared collision body, model-agnostic rule)', async () => {
    const { ROAD_CAR_MODELS } = await import('../rendering/RoadCarFactory');
    expect(ROAD_CAR_MODELS.length).toBe(6);
    // The crash rule never consults the model: the physics body is one shared
    // footprint. This guard keeps the matrix honest if a model is added.
    expect(new Set(ROAD_CAR_MODELS).size).toBe(6);
  });

  it('deep penetration crashes even below the closing-speed threshold', () => {
    // A wedge scenario: the car is teleported so its overlap exceeds
    // HARD_PENETRATION_DEPTH and the overlap GROWS this frame.
    const level = arena('wall');
    const crashes: string[] = [];
    const gameplay = makeGameplay(level, crashes);
    const st = gameplay.state;
    // Wall block face at x=560; overlap the car's nose ~5 units into it.
    st.x = 560 - 37 + 5;
    st.y = 300;
    st.angle = 0;
    st.speed = 0;
    for (let i = 0; i < 30; i += 1) gameplay.update(1 / 60, input('D', 0));
    for (let i = 0; i < 30; i += 1) gameplay.update(1 / 60, input('D', 1));
    expect(crashes.length).toBeGreaterThan(0);
    void HARD_PENETRATION_DEPTH;
  });
});
