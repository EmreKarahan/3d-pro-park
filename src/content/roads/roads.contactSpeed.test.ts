import { describe, expect, it } from 'vitest';
import { LEVELS } from '../street/levelsData';
import {
  checkCircleOBBCollision,
  checkOBBCollision,
  getCorners,
  getOBBMTV,
} from './geometry2d';
import { CAR_COLLIDER_LENGTH, CAR_COLLIDER_WIDTH, roadLevelAt } from './levels';
import type { RoadLevel } from './levels';
import {
  COLLISION_GRAZE_DEPTH,
  CRASH_CLOSING_SPEED,
} from '../street/streetConstants';

/**
 * Crash-threshold evidence (task: reverse collisions must fail the level).
 *
 * The crash rule uses the CLOSING speed (velocity component into the surface).
 * This suite measures the contacts that a legitimate planner solution makes
 * across all 50 levels and proves the chosen `CRASH_CLOSING_SPEED` sits above
 * them:
 *   - every legit contact is SHALLOW (penetration < COLLISION_GRAZE_DEPTH);
 *   - the closing fraction (share of the travel direction pointing into the
 *     surface) has p99 < 0.2 and is mostly near zero (leaning/graze);
 *   - even driven at FULL forward speed, the p99 implied closing speed stays
 *     below the crash threshold, so a parked solution never fails;
 *   - both direction maxima (0.95 reverse, 1.55 forward) are ABOVE the
 *     threshold, so a committed ram fails in reverse as well as forward.
 *
 * The planner also re-verifies that all 50 levels stay solvable.
 */

const WB = 52;
const MAX_STEER = 0.62;
const STEP = 1.5;
const SUB_STEPS = 10;
const MAX_STATES = 300_000;

const raw = LEVELS as unknown as RoadLevel[];

interface Pose {
  x: number;
  y: number;
  a: number;
}

/** Target-directed DFS planner (same state space as the reference plan.js). */
function solve(level: RoadLevel): Pose[] | null {
  const hull = (x: number, y: number, a: number): ReturnType<typeof getCorners> =>
    getCorners(x, y, CAR_COLLIDER_LENGTH, CAR_COLLIDER_WIDTH, a);

  const wallCorners = level.walls.map((w) =>
    getCorners(w.x + w.w / 2, w.y + w.h / 2, w.w, w.h, 0),
  );
  const parkedCorners = level.parkedCars.map((p) => getCorners(p.x, p.y, p.w - 2, p.h - 2, p.angle));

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
  const parent = new Map<number, Pose>();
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
        // Check EVERY sub-step: the reference checks every 3rd, which lets a
        // linear interpolation between nodes clip a parked-car corner.
        if (!free(nx, ny, na)) {
          ok = false;
          break;
        }
      }
      if (!ok || !free(nx, ny, na)) continue;
      if (seen.has(key(nx, ny, na))) continue;
      candidates.push({ x: nx, y: ny, a: na, h: Math.hypot(nx - target.x, ny - target.y) });
    }

    candidates.sort((p, q) => q.h - p.h);
    for (const candidate of candidates) {
      const k = key(candidate.x, candidate.y, candidate.a);
      if (seen.has(k)) continue;
      seen.add(k);
      parent.set(k, { x, y, a });
      if (goal(candidate.x, candidate.y, candidate.a)) {
        const path: Pose[] = [{ x: candidate.x, y: candidate.y, a: candidate.a }];
        let cur: Pose = { x, y, a };
        for (let guard = 0; guard < 20_000; guard += 1) {
          path.push(cur);
          const p = parent.get(key(cur.x, cur.y, cur.a));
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

interface ContactSample {
  level: number;
  frac: number;
  depth: number;
}

describe('road levels: planner solutions stay crash-free at the new threshold', () => {
  it('all 50 are solvable and their legit contacts sit below CRASH_CLOSING_SPEED', { timeout: 600_000 }, () => {
    const unsolvable: string[] = [];
    const samples: ContactSample[] = [];

    for (let i = 0; i < raw.length; i += 1) {
      const level = roadLevelAt(i);
      const path = solve(level);
      if (!path) {
        unsolvable.push(`#${i + 1} ${level.nameKey}`);
        continue;
      }
      const boxes: Array<{ x: number; y: number; w: number; h: number; angle: number }> = [];
      level.walls.forEach((w) =>
        boxes.push({ x: w.x + w.w / 2, y: w.y + w.h / 2, w: w.w, h: w.h, angle: 0 }),
      );
      level.parkedCars.forEach((p) =>
        boxes.push({ x: p.x, y: p.y, w: p.w - 2, h: p.h - 2, angle: p.angle }),
      );

      for (let s = 1; s < path.length; s += 1) {
        const prev = path[s - 1]!;
        const cur = path[s]!;
        const dx = cur.x - prev.x;
        const dy = cur.y - prev.y;
        const len = Math.hypot(dx, dy);
        if (len < 1e-9) continue;
        const ux = dx / len;
        const uy = dy / len;
        const steps = Math.max(1, Math.ceil(len / 0.2));
        for (let k = 1; k <= steps; k += 1) {
          const t = k / steps;
          const x = prev.x + dx * t;
          const y = prev.y + dy * t;
          const a = prev.a + (cur.a - prev.a) * t;
          const car = getCorners(x, y, CAR_COLLIDER_LENGTH, CAR_COLLIDER_WIDTH, a);
          for (const box of boxes) {
            const mtv = getOBBMTV(car, getCorners(box.x, box.y, box.w, box.h, box.angle));
            if (!mtv) continue;
            samples.push({
              level: i + 1,
              frac: Math.max(0, -(ux * mtv.nx + uy * mtv.ny)),
              depth: mtv.depth,
            });
          }
        }
      }
    }

    expect(unsolvable, 'every level must stay solvable').toEqual([]);
    // Guard against a vacuous pass: the scan must actually produce contacts.
    expect(samples.length).toBeGreaterThan(200);

    const fracs = samples.map((s) => s.frac).sort((a, b) => a - b);
    const depths = samples.map((s) => s.depth).sort((a, b) => a - b);
    const quantile = (sorted: number[], q: number): number =>
      sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;

    // 1. Legit contacts are shallow touches, never deep overlaps.
    expect(depths.at(-1) ?? 0, 'legit contact depth').toBeLessThan(COLLISION_GRAZE_DEPTH);

    // 2. Closing is overwhelmingly tangential (leaning/graze).
    expect(quantile(fracs, 0.99), 'legit closing fraction p99').toBeLessThan(0.2);

    // 3. Even driving a solution at FULL forward speed, the p99 implied
    //    closing speed stays under the crash threshold.
    const MAX_FORWARD = 1.55;
    const MAX_REVERSE = 0.95;
    expect(quantile(fracs, 0.99) * MAX_FORWARD).toBeLessThan(CRASH_CLOSING_SPEED);

    // 4. A committed ram fails in BOTH directions.
    expect(MAX_FORWARD, 'forward ram above threshold').toBeGreaterThan(CRASH_CLOSING_SPEED);
    expect(MAX_REVERSE, 'reverse ram above threshold').toBeGreaterThan(CRASH_CLOSING_SPEED);
    // ... with a clear margin, not a hairline (>= 25% above).
    expect(MAX_REVERSE / CRASH_CLOSING_SPEED).toBeGreaterThan(1.25);

    // eslint-disable-next-line no-console
    console.info(
      `[contact speeds] samples=${samples.length} frac p50=${quantile(fracs, 0.5).toFixed(3)} ` +
        `p90=${quantile(fracs, 0.9).toFixed(3)} p99=${quantile(fracs, 0.99).toFixed(3)} ` +
        `max=${(fracs.at(-1) ?? 0).toFixed(3)} depth p99=${quantile(depths, 0.99).toFixed(3)} ` +
        `max=${(depths.at(-1) ?? 0).toFixed(3)} threshold=${CRASH_CLOSING_SPEED}`,
    );
  });
});
