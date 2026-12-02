import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { RoadGameplay } from './RoadGameplay';
import type { RoadLevel } from '../content/roads/levels';
import {
  circlePolygonPenetration,
  getCorners,
  getChamferedCorners,
  getOBBOverlapDepth,
} from '../content/roads/geometry2d';
import { CAR_2D_LENGTH, CAR_2D_WIDTH } from '../content/street/streetConstants';
import { vehicleBodyShape } from './collisionRules';
import type { GameInputState } from '../input/types';

/**
 * Collision matrix under the zero-tolerance rule.
 *
 *   object : outer wall, thin barrier, parked car, mover, cone
 *   gear   : D, R, N, P is handled by the rule (contact is gear-agnostic)
 *   speed  : creep (0.02), slow, medium, max
 *   angle  : head-on, 45 degrees, tangential
 *
 * Any scenario where the visible bodies touch MUST crash; a parallel pass with
 * a 0.5-unit gap MUST NOT. The rule never looks at the car model: the body box
 * is the shared 78x38 visible footprint.
 */

type Kind = 'wall' | 'barrier' | 'parked' | 'mover' | 'cone';
type Gear = 'D' | 'R';

function input(gear: Gear, throttle: number, steer = 0): GameInputState {
  return { throttle, brake: 0, steer, reverse: gear === 'R', horn: false, gear };
}

function mesh(): THREE.Object3D {
  return {
    position: { set() {} },
    rotation: { y: 0 },
    userData: {} as Record<string, unknown>,
  } as unknown as THREE.Object3D;
}

function arena(kind: Kind): RoadLevel {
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
  if (kind === 'wall') level.walls.push({ x: 560, y: 170, w: 240, h: 260 });
  if (kind === 'barrier') level.walls.push({ x: 660, y: 170, w: 25, h: 260 });
  if (kind === 'parked') level.parkedCars.push({ x: 680, y: 300, w: 78, h: 38, angle: Math.PI / 2 });
  if (kind === 'mover') {
    level.movers.push({
      x: 680, y: 300, w: 78, h: 38, angle: Math.PI / 2,
      vx: 0, vy: 0, minX: 600, maxX: 760, minY: 220, maxY: 380,
    });
  }
  if (kind === 'cone') level.cones.push({ x: 680, y: 300, r: 10 });
  return level;
}

function makeGameplay(level: RoadLevel, crashes: string[]) {
  return new RoadGameplay({
    level,
    carMesh: mesh(),
    moverMeshes: level.movers.map(() => mesh()),
    movers: level.movers,
    onCollision: (kind, detail) => crashes.push(`${kind}:${detail}`),
    onComplete: () => {},
  });
}

/** Player collider polygon (chamfered body, default model). */
function carPolygon(x: number, y: number, angle: number): ReturnType<typeof getChamferedCorners> {
  const shape = vehicleBodyShape();
  return getChamferedCorners(x, y, shape.halfLength * 2, shape.halfWidth * 2, angle, shape.chamfer);
}

/** Traffic-car collider polygon (chamfered body, default model). */
function trafficPolygon(car: { x: number; y: number; angle: number }): ReturnType<typeof getChamferedCorners> {
  const shape = vehicleBodyShape();
  return getChamferedCorners(car.x, car.y, shape.halfLength * 2, shape.halfWidth * 2, car.angle, shape.chamfer);
}

/** SAT/circle overlap depth of the car at (x,y,angle) against the target. */
function depthAt(
  kind: Kind,
  target: { x: number; y: number; w: number; h: number; angle: number },
  x: number,
  y: number,
  angle: number,
): number {
  if (kind === 'cone') {
    return circlePolygonPenetration({ x: target.x, y: target.y, r: target.w / 2 }, carPolygon(x, y, angle));
  }
  if (kind === 'parked' || kind === 'mover') {
    return getOBBOverlapDepth(carPolygon(x, y, angle), trafficPolygon(target));
  }
  return getOBBOverlapDepth(
    carPolygon(x, y, angle),
    getCorners(target.x, target.y, target.w, target.h, target.angle),
  );
}

/**
 * Pose where the car overlaps the target by ~0.2 units. The car starts clear
 * on its travel line and inches in until the measured SAT depth is reached,
 * so the pose is real for every object/angle combination.
 */
function contactPose(kind: Kind, gear: Gear, angleName: 'head-on' | '45deg' | 'tangential') {
  const level = arena(kind);
  const target = targetBox(kind, level);
  const heading =
    angleName === 'head-on'
      ? gear === 'D' ? 0 : Math.PI
      : angleName === '45deg'
        ? gear === 'D' ? Math.PI / 4 : Math.PI * (5 / 4)
        : gear === 'D' ? Math.PI / 2 : -Math.PI / 2;
  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  const reach = Math.max(target.w, target.h) + CAR_2D_LENGTH + 40;
  let dist = reach;
  for (let i = 0; i < 8000; i += 1) {
    const depth = depthAt(kind, target, target.x - fx * dist, target.y - fy * dist, heading);
    if (depth >= 0.2) break;
    dist -= 0.1;
    if (dist < 0) throw new Error(`contact pose not found for ${kind}`);
  }
  return { level, x: target.x - fx * dist, y: target.y - fy * dist, angle: heading };
}

function targetBox(kind: Kind, level: RoadLevel): { x: number; y: number; w: number; h: number; angle: number } {
  if (kind === 'wall' || kind === 'barrier') {
    const w = level.walls[level.walls.length - 1]!;
    return { x: w.x + w.w / 2, y: w.y + w.h / 2, w: w.w, h: w.h, angle: 0 };
  }
  if (kind === 'parked') {
    const p = level.parkedCars[0]!;
    return { x: p.x, y: p.y, w: p.w, h: p.h, angle: p.angle };
  }
  if (kind === 'mover') {
    const m = level.movers[0]!;
    return { x: m.x, y: m.y, w: m.w, h: m.h, angle: m.angle };
  }
  const c = level.cones[0]!;
  return { x: c.x, y: c.y, w: (c.r ?? 10) * 2, h: (c.r ?? 10) * 2, angle: 0 };
}

function runContact(kind: Kind, gear: Gear, speed: number, angleName: 'head-on' | '45deg' | 'tangential') {
  const pose = contactPose(kind, gear, angleName);
  const crashes: string[] = [];
  const gameplay = makeGameplay(pose.level, crashes);
  const st = gameplay.state;
  st.x = pose.x;
  st.y = pose.y;
  st.angle = pose.angle;
  st.speed = 0;
  // Burn spawn grace parked (no motion), then set the case speed and step.
  for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input(gear, 0));
  st.speed = gear === 'R' ? -speed : speed;
  gameplay.update(1 / 60, input(gear, 1));
  return { crashed: gameplay.isFailed, crashes, detail: `speed=${speed}` };
}

/** Car drives parallel to the target's face with a 0.5-unit gap. */
function runClosePass(kind: Kind): { crashed: boolean; detail: string } {
  const level = arena(kind);
  const target = targetBox(kind, level);
  const crashes: string[] = [];
  const gameplay = makeGameplay(level, crashes);
  const st = gameplay.state;
  // Long axis along y; left flank 0.5 units from the target's right face.
  // Vehicle targets use their chamfered body polygon (rightmost vertex).
  const shape = vehicleBodyShape();
  const rightFace =
    kind === 'parked' || kind === 'mover'
      ? Math.max(...trafficPolygon(target).map((p) => p.x))
      : target.x + Math.abs(Math.cos(target.angle)) * target.w / 2 + Math.abs(Math.sin(target.angle)) * target.h / 2;
  st.angle = Math.PI / 2;
  st.x = rightFace + 0.5 + shape.halfWidth;
  st.y = target.y - 160;
  st.speed = 0;
  for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input('D', 0));
  for (let i = 0; i < 240; i += 1) {
    gameplay.update(1 / 60, input('D', 1));
    if (gameplay.isFailed) break;
  }
  return { crashed: gameplay.isFailed, detail: crashes.join(',') || 'clear' };
}

const KINDS: Kind[] = ['wall', 'barrier', 'parked', 'mover', 'cone'];
const GEARS: Gear[] = ['D', 'R'];
const SPEEDS = [0.02, 0.3, 0.95, 1.55];
const ANGLES: Array<'head-on' | '45deg' | 'tangential'> = ['head-on', '45deg', 'tangential'];

describe('collision matrix: any contact is a crash', () => {
  for (const kind of KINDS) {
    for (const gear of GEARS) {
      for (const speed of SPEEDS) {
        for (const angleName of ANGLES) {
          it(`${kind} | ${gear} | speed ${speed} | ${angleName} -> CRASH`, () => {
            const result = runContact(kind, gear, speed, angleName);
            expect(result.crashed, `no crash: ${result.detail}`).toBe(true);
            expect(result.crashes).toHaveLength(1);
          });
        }
      }
    }
  }

  for (const kind of KINDS) {
    it(`${kind}: a parallel pass with a 0.5-unit gap does NOT crash`, () => {
      const result = runClosePass(kind);
      expect(result.crashed, result.detail).toBe(false);
    });
  }

  it('the collider is the chamfered visible body, inside the 78x38 mesh box', () => {
    const shape = vehicleBodyShape();
    const corners = carPolygon(0, 0, 0);
    expect(corners).toHaveLength(8);
    // The body collider is strictly inside the normalised mesh bounding box.
    expect(shape.halfLength).toBeLessThanOrEqual(CAR_2D_LENGTH / 2);
    expect(shape.halfWidth).toBeLessThanOrEqual(CAR_2D_WIDTH / 2);
    expect(CAR_2D_LENGTH).toBe(78);
    expect(CAR_2D_WIDTH).toBe(38);
  });
});
