import {
  checkCircleOBBCollision,
  checkOBBCollision,
  getCorners,
  getOBBOverlapDepth,
  type Vec2,
} from './geometry2d';
import type { RoadLevel } from './levels';
import { CAR_2D_LENGTH, CAR_2D_WIDTH } from '../street/streetConstants';

/**
 * Reference solvability planner (ported from `tools/plan.js`), shared by the
 * planner test and the ghost-collision detector so there is exactly ONE copy.
 *
 * Collision checks use the SAME visible 78x38 body box as the game and test
 * EVERY sub-step, so a returned path is contact-free under the zero-tolerance
 * rule.
 */

const WHEEL_BASE = 52;
const MAX_STEER = 0.62;
const STEP = 1.5;
const SUB_STEPS = 10;
const MAX_STATES = 300_000;

export interface Pose {
  x: number;
  y: number;
  a: number;
}

/** Static OBB boxes a path must avoid (walls + parked cars). */
export function staticBoxes(level: RoadLevel, clearance = 0): Vec2[][] {
  const boxes: Vec2[][] = [];
  for (const w of level.walls) {
    boxes.push(
      getCorners(w.x + w.w / 2, w.y + w.h / 2, w.w + clearance * 2, w.h + clearance * 2, 0),
    );
  }
  for (const p of level.parkedCars) {
    boxes.push(
      getCorners(p.x, p.y, p.w + clearance * 2, p.h + clearance * 2, p.angle),
    );
  }
  return boxes;
}

function carCorners(x: number, y: number, a: number): Vec2[] {
  return getCorners(x, y, CAR_2D_LENGTH, CAR_2D_WIDTH, a);
}

function isFree(
  level: RoadLevel,
  boxes: Vec2[][],
  x: number,
  y: number,
  a: number,
  clearance = 0,
): boolean {
  const corners = carCorners(x, y, a);
  for (const box of boxes) if (checkOBBCollision(corners, box)) return false;
  for (const c of level.cones) {
    if (
      checkCircleOBBCollision(
        { x: c.x, y: c.y, r: (c.r ?? 10) + clearance },
        x,
        y,
        CAR_2D_LENGTH,
        CAR_2D_WIDTH,
        a,
      )
    ) {
      return false;
    }
  }
  return true;
}

function stateKey(x: number, y: number, a: number): number {
  const ai =
    Math.round((((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 18)) % 36;
  return (Math.round(x / 5) * 200 + Math.round(y / 5)) * 36 + ai;
}

/**
 * A contact-free path from the spawn to the target bay, or `null`.
 * Movers are ignored, exactly like the reference planner (they are transient).
 */
export function planPath(level: RoadLevel, clearance = 0): Pose[] | null {
  const boxes = staticBoxes(level, clearance);
  const start = level.start;
  const target = level.target;
  if (!isFree(level, boxes, start.x, start.y, start.angle, clearance)) return null;

  const tolD = target.tolD * 0.85;
  const tolA = target.tolA * 0.85;
  const goal = (x: number, y: number, a: number): boolean => {
    if (Math.hypot(x - target.x, y - target.y) >= tolD) return false;
    const diff = Math.abs((((a - target.angle) % Math.PI) + Math.PI) % Math.PI);
    return Math.min(diff, Math.PI - diff) < tolA;
  };

  const primitives: Array<[number, number]> = [];
  for (const dir of [1, -1]) {
    for (const steer of [-MAX_STEER, -MAX_STEER / 2, 0, MAX_STEER / 2, MAX_STEER]) {
      primitives.push([dir, steer]);
    }
  }

  const parent = new Map<number, Pose>();
  const seen = new Set<number>([stateKey(start.x, start.y, start.angle)]);
  const stack: Array<[number, number, number]> = [[start.x, start.y, start.angle]];
  let expanded = 0;

  while (stack.length > 0 && expanded < MAX_STATES) {
    const [x, y, a] = stack.pop() as [number, number, number];
    expanded += 1;
    const candidates: Array<{ x: number; y: number; a: number; h: number }> = [];
    for (const [dir, steer] of primitives) {
      let nx = x;
      let ny = y;
      let na = a;
      let ok = true;
      for (let step = 0; step < SUB_STEPS; step += 1) {
        na += ((dir * STEP) / WHEEL_BASE) * Math.tan(steer);
        nx += Math.cos(na) * dir * STEP;
        ny += Math.sin(na) * dir * STEP;
        // EVERY sub-step: with zero tolerance a path that grazes an
        // intermediate node would crash in game, so it must be rejected.
        if (!isFree(level, boxes, nx, ny, na, clearance)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      if (seen.has(stateKey(nx, ny, na))) continue;
      candidates.push({ x: nx, y: ny, a: na, h: Math.hypot(nx - target.x, ny - target.y) });
    }
    candidates.sort((p, q) => q.h - p.h);
    for (const candidate of candidates) {
      const k = stateKey(candidate.x, candidate.y, candidate.a);
      if (seen.has(k)) continue;
      seen.add(k);
      parent.set(k, { x, y, a });
      if (goal(candidate.x, candidate.y, candidate.a)) {
        const path: Pose[] = [{ x: candidate.x, y: candidate.y, a: candidate.a }];
        let cur: Pose = { x, y, a };
        for (let guard = 0; guard < 20_000; guard += 1) {
          path.push(cur);
          const p = parent.get(stateKey(cur.x, cur.y, cur.a));
          if (!p) break;
          cur = p;
        }
        return path.reverse();
      }
      stack.push([candidate.x, candidate.y, candidate.a]);
    }
  }
  return null;
}

/** Point-to-segment distance. */
function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Shortest distance between two convex polygons (0 when they overlap). */
export function polygonDistance(a: Vec2[], b: Vec2[]): number {
  if (checkOBBCollision(a, b)) return 0;
  let min = Number.POSITIVE_INFINITY;
  for (const p of a) {
    for (let i = 0; i < b.length; i += 1) {
      const q1 = b[i]!;
      const q2 = b[(i + 1) % b.length]!;
      min = Math.min(min, segmentDistance(p.x, p.y, q1.x, q1.y, q2.x, q2.y));
    }
  }
  for (const p of b) {
    for (let i = 0; i < a.length; i += 1) {
      const q1 = a[i]!;
      const q2 = a[(i + 1) % a.length]!;
      min = Math.min(min, segmentDistance(p.x, p.y, q1.x, q1.y, q2.x, q2.y));
    }
  }
  return min;
}

/** Signed overlap depth of the car pose against every static box (0 = clear). */
export function carOverlapDepth(level: RoadLevel, x: number, y: number, a: number): number {
  const car = carCorners(x, y, a);
  let depth = 0;
  for (const box of staticBoxes(level)) {
    depth = Math.max(depth, getOBBOverlapDepth(car, box));
  }
  for (const c of level.cones) {
    if (
      checkCircleOBBCollision(
        { x: c.x, y: c.y, r: c.r ?? 10 },
        x,
        y,
        CAR_2D_LENGTH,
        CAR_2D_WIDTH,
        a,
      )
    ) {
      return Math.max(depth, 1);
    }
  }
  return depth;
}

/**
 * Minimum clearance (distance from the car body to the nearest static body) at
 * the planner's own simulated poses. The planner validates every sub-step of
 * its motion, so these poses are exactly what the game would drive through;
 * interpolating between them linearly would curve differently and is not a
 * valid measurement.
 */
export function minClearanceAtPathPoses(level: RoadLevel, path: Pose[]): number {
  const boxes = staticBoxes(level);
  let min = Number.POSITIVE_INFINITY;
  for (const pose of path) {
    const car = carCorners(pose.x, pose.y, pose.a);
    for (const box of boxes) min = Math.min(min, polygonDistance(car, box));
    for (const c of level.cones) {
      const cos = Math.cos(-pose.a);
      const sin = Math.sin(-pose.a);
      const dx = c.x - pose.x;
      const dy = c.y - pose.y;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      const qx = Math.max(-CAR_2D_LENGTH / 2, Math.min(CAR_2D_LENGTH / 2, lx));
      const qy = Math.max(-CAR_2D_WIDTH / 2, Math.min(CAR_2D_WIDTH / 2, ly));
      min = Math.min(min, Math.hypot(lx - qx, ly - qy) - (c.r ?? 10));
    }
  }
  return min;
}
