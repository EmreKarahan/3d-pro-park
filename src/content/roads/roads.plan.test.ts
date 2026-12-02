import { describe, expect, it } from 'vitest';
import { LEVELS } from '../street/levelsData';
import { checkCircleOBBCollision, checkOBBCollision, getCorners } from './geometry2d';
import { CAR_COLLIDER_LENGTH, CAR_COLLIDER_WIDTH, roadLevelAt } from './levels';
import type { RoadLevel } from './levels';

/**
 * Reference solvability planner, ported from `tools/plan.js`.
 *
 * Same state space (x, y, angle grid; forward/reverse; five steering locks;
 * 10 sub-steps of 1.5 units), but expanded as a target-directed DFS instead of
 * plain BFS. Plain BFS spends its budget exploring breadth and can report a
 * false negative on a long straight road; ordering primitives by remaining
 * distance reaches the same verdict for every level in milliseconds.
 *
 * Movers are ignored, exactly like the reference planner (they are transient).
 */

const WB = 52;
const MAX_STEER = 0.62;
const STEP = 1.5;
const SUB_STEPS = 10;
const MAX_STATES = 300_000;

const raw = LEVELS as unknown as RoadLevel[];

function solvable(level: RoadLevel): boolean {
  const hull = (x: number, y: number, a: number): ReturnType<typeof getCorners> =>
    getCorners(x, y, CAR_COLLIDER_LENGTH, CAR_COLLIDER_WIDTH, a);

  const wallCorners = level.walls.map((w) =>
    getCorners(w.x + w.w / 2, w.y + w.h / 2, w.w, w.h, 0),
  );
  const parkedCorners = level.parkedCars.map((p) => getCorners(p.x, p.y, p.w, p.h, p.angle));

  const free = (x: number, y: number, a: number): boolean => {
    const corners = hull(x, y, a);
    for (const wall of wallCorners) if (checkOBBCollision(corners, wall)) return false;
    for (const parked of parkedCorners) if (checkOBBCollision(corners, parked)) return false;
    for (const c of level.cones) {
      if (
        checkCircleOBBCollision(
          { x: c.x, y: c.y, r: c.r ?? 10 },
          x,
          y,
          CAR_COLLIDER_LENGTH,
          CAR_COLLIDER_WIDTH,
          a,
        )
      ) {
        return false;
      }
    }
    return true;
  };

  const key = (x: number, y: number, a: number): number => {
    const ai =
      Math.round(((((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 18))) % 36;
    return (Math.round(x / 5) * 200 + Math.round(y / 5)) * 36 + ai;
  };

  const start = level.start;
  const target = level.target;
  const seen = new Set<number>([key(start.x, start.y, start.angle)]);
  const stack: Array<[number, number, number]> = [[start.x, start.y, start.angle]];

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
        na += ((dir * STEP) / WB) * Math.tan(steer);
        nx += Math.cos(na) * dir * STEP;
        ny += Math.sin(na) * dir * STEP;
        // Check EVERY sub-step: with zero tolerance a path that grazes on an
        // intermediate node would crash in game, so it must be rejected here.
        if (!free(nx, ny, na)) {
          ok = false;
          break;
        }
      }
      if (!ok || !free(nx, ny, na)) continue;
      if (seen.has(key(nx, ny, na))) continue;
      candidates.push({ x: nx, y: ny, a: na, h: Math.hypot(nx - target.x, ny - target.y) });
    }

    // Farthest pushed first, so the nearest-to-target state is expanded next.
    candidates.sort((p, q) => q.h - p.h);
    for (const candidate of candidates) {
      const k = key(candidate.x, candidate.y, candidate.a);
      if (seen.has(k)) continue;
      seen.add(k);
      if (goal(candidate.x, candidate.y, candidate.a)) return true;
      stack.push([candidate.x, candidate.y, candidate.a]);
    }
  }
  return false;
}

describe('road levels (reference plan.js)', () => {
  it(
    'every level is reachable',
    { timeout: 300_000 },
    () => {
      const failures: string[] = [];
      raw.forEach((_source, index) => {
        const level = roadLevelAt(index);
        if (!solvable(level)) failures.push(`#${index + 1} ${level.nameKey}`);
      });
      expect(failures).toEqual([]);
    },
  );
});
