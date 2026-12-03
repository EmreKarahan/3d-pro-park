import { describe, expect, it } from 'vitest';
import { ROAD_LEVEL_COUNT, roadLevelAt, type RoadLevel } from './levels';
import {
  minClearanceAtPathPoses,
  planPath,
  polygonDistance,
  type Pose,
} from './planner';
import {
  checkOBBCollision,
  circlePolygonPenetration,
  getChamferedCorners,
  getCorners,
  getOBBOverlapDepth,
  type Vec2,
} from './geometry2d';
import { vehicleBodyShape } from '../../gameplay/collisionRules';
import { pickTrafficModel, ROAD_CAR_MODELS } from '../../rendering/RoadCarFactory';

/**
 * SECTION B.1 + SECTION C of the collision verification task.
 *
 * B.1: every planner solution must be contact-free for EVERY player model
 * (no ghost crashes), and the visible-body gap along the path is reported
 * (min / mean / p5 per model).
 *
 * C: solvability for every (level, model) pair with the REAL chamfered
 * collision shapes (the shipped planner still uses the conservative 78x38
 * full box): a chamfered planner pass must find a path with >= 1 unit of
 * clearance. Also reports the difficulty trend (clearance + maneuver count
 * vs level index).
 *
 * Parked/mover car models are assigned exactly like the engine
 * (GameEngine.loadLevel pickTrafficModel seeds) so the shapes tested here are
 * the ones the game actually collides with.
 */

/** Levels covered by this chunk (env PLAN_FROM/PLAN_TO, 1-based, inclusive). */
function chunk(): [number, number] {
  const from = Number(process.env['PLAN_FROM'] ?? 1);
  const to = Number(process.env['PLAN_TO'] ?? ROAD_LEVEL_COUNT);
  return [Math.max(1, from), Math.min(ROAD_LEVEL_COUNT, to)];
}

/** Deep level copy with the engine's traffic-model assignment baked in. */
function levelWithModels(index: number): RoadLevel {
  const level = roadLevelAt(index);
  level.parkedCars.forEach((parked, parkedIndex) => {
    const seed =
      index * 31 +
      parkedIndex * 17 +
      Math.round(parked.x / 40) * 7 +
      Math.round(parked.y / 40) * 13;
    parked.model = pickTrafficModel(seed);
  });
  level.movers.forEach((mover, moverIndex) => {
    const seed = index * 23 + moverIndex * 41 + 5;
    mover.model = pickTrafficModel(seed);
  });
  return level;
}

/** Chamfered player polygon of a model at a pose. */
function playerPoly(model: string, x: number, y: number, a: number): Vec2[] {
  const s = vehicleBodyShape(model);
  return getChamferedCorners(x, y, s.halfLength * 2, s.halfWidth * 2, a, s.chamfer);
}

/** Real collider polygons of every static object (walls + parked cars). */
function obstaclePolys(level: RoadLevel): Array<{ poly: Vec2[]; vehicle: boolean }> {
  const out: Array<{ poly: Vec2[]; vehicle: boolean }> = [];
  for (const w of level.walls) {
    out.push({ poly: getCorners(w.x + w.w / 2, w.y + w.h / 2, w.w, w.h, 0), vehicle: false });
  }
  for (const p of level.parkedCars) {
    const s = vehicleBodyShape(p.model);
    out.push({
      poly: getChamferedCorners(p.x, p.y, s.halfLength * 2, s.halfWidth * 2, p.angle, s.chamfer),
      vehicle: true,
    });
  }
  return out;
}

/** Minimum real gap of a player pose to any static object (0 when touching). */
function poseGap(level: RoadLevel, model: string, x: number, y: number, a: number): {
  all: number;
  vehicles: number;
} {
  const car = playerPoly(model, x, y, a);
  let all = Number.POSITIVE_INFINITY;
  let vehicles = Number.POSITIVE_INFINITY;
  for (const obj of obstaclePolys(level)) {
    const d = polygonDistance(car, obj.poly);
    all = Math.min(all, d);
    if (obj.vehicle) vehicles = Math.min(vehicles, d);
  }
  for (const c of level.cones) {
    const sep = -circlePolygonPenetration({ x: c.x, y: c.y, r: c.r ?? 10 }, car);
    all = Math.min(all, sep);
  }
  return { all, vehicles };
}

// ---------------------------------------------------------------------------
// C: chamfered planner (the real collision shapes; obstacles kept as grown
// boxes, which is conservative — a chamfered obstacle is a subset of its box).
// ---------------------------------------------------------------------------

const WHEEL_BASE = 52;
const MAX_STEER = 0.62;
const STEP = 1.5;
const SUB_STEPS = 10;
const MAX_STATES = 300_000;

function chamferedIsFree(
  level: RoadLevel,
  boxes: Vec2[][],
  model: string,
  x: number,
  y: number,
  a: number,
): boolean {
  const corners = playerPoly(model, x, y, a);
  for (const box of boxes) if (checkOBBCollision(corners, box)) return false;
  for (const c of level.cones) {
    if (circlePolygonPenetration({ x: c.x, y: c.y, r: (c.r ?? 10) + 1 }, corners) > 0) return false;
  }
  return true;
}

/** planPath with the player's REAL chamfered body shape (clearance 1). */
function chamferedPlanPath(level: RoadLevel, model: string): Pose[] | null {
  // Obstacles: walls + parked cars as boxes grown by the 1-unit margin.
  const boxes: Vec2[][] = [];
  for (const w of level.walls) {
    boxes.push(getCorners(w.x + w.w / 2, w.y + w.h / 2, w.w + 2, w.h + 2, 0));
  }
  for (const p of level.parkedCars) {
    boxes.push(getCorners(p.x, p.y, p.w + 2, p.h + 2, p.angle));
  }
  const start = level.start;
  const target = level.target;
  if (!chamferedIsFree(level, boxes, model, start.x, start.y, start.angle)) return null;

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

  const stateKey = (x: number, y: number, a: number): number =>
    (Math.round(x / 5) * 200 + Math.round(y / 5)) * 36 +
    (Math.round((((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 18)) % 36);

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
        if (!chamferedIsFree(level, boxes, model, nx, ny, na)) {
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

/** Maneuver count of a path: travel-direction sign changes between poses. */
function maneuverCount(path: Pose[]): number {
  let last = 0;
  let changes = 0;
  for (let i = 1; i < path.length; i += 1) {
    const prev = path[i - 1]!;
    const pose = path[i]!;
    const dx = pose.x - prev.x;
    const dy = pose.y - prev.y;
    const dir = Math.sign(dx * Math.cos(prev.a) + dy * Math.sin(prev.a));
    if (dir !== 0 && last !== 0 && dir !== last) changes += 1;
    if (dir !== 0) last = dir;
  }
  return changes;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return Number.POSITIVE_INFINITY;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1))));
  return sorted[idx]!;
}

function spearman(a: number[], b: number[]): number {
  const n = a.length;
  const rank = (v: number[]): number[] => {
    const idx = v.map((value, i) => ({ value, i })).sort((x, y) => x.value - y.value);
    const r = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i += 1) r[idx[i]!.i] = i + 1;
    return r;
  };
  const ra = rank(a);
  const rb = rank(b);
  const meanA = ra.reduce((s, v) => s + v, 0) / n;
  const meanB = rb.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i += 1) {
    num += (ra[i]! - meanA) * (rb[i]! - meanB);
    da += (ra[i]! - meanA) ** 2;
    db += (rb[i]! - meanB) ** 2;
  }
  return num / Math.sqrt(da * db);
}

describe('planner vs real collision shapes (B.1 ghost-free + C solvable, clearance >= 1)', () => {
  const [from, to] = chunk();
  const models = ROAD_CAR_MODELS;

  it(`levels ${from}..${to}: every model has a chamfered-planner path with >= 1 unit clearance`, { timeout: 3_600_000 }, () => {
    const failures: string[] = [];
    const boxClearances: Array<{ level: number; clearance: number; maneuvers: number }> = [];
    const gapStats = new Map<string, number[]>();
    const vehicleStats = new Map<string, number[]>();

    for (let i = from - 1; i < to; i += 1) {
      const level = levelWithModels(i);
      // Shipped planner (full 78x38 box, 1-unit margin): the reference.
      const boxPath = planPath(level, 1);
      if (!boxPath) {
        failures.push(`L${i + 1}: shipped (box) planner found no path`);
        continue;
      }
      const clearance = minClearanceAtPathPoses(level, boxPath);
      boxClearances.push({ level: i + 1, clearance, maneuvers: maneuverCount(boxPath) });

      // B.1: the box path must be contact-free for every model's REAL shape
      // and the visible gap statistics are collected.
      for (const model of models) {
        const gaps: number[] = [];
        const vehicleGaps: number[] = [];
        for (const pose of boxPath) {
          const car = playerPoly(model, pose.x, pose.y, pose.a);
          for (const obj of obstaclePolys(level)) {
            const depth = getOBBOverlapDepth(car, obj.poly);
            if (depth > 0) {
              failures.push(`L${i + 1} ${model}: contact (depth ${depth.toFixed(2)}) on the planner path`);
              break;
            }
          }
          const gap = poseGap(level, model, pose.x, pose.y, pose.a);
          gaps.push(gap.all);
          if (gap.vehicles !== Number.POSITIVE_INFINITY) vehicleGaps.push(gap.vehicles);
        }
        gapStats.set(model, (gapStats.get(model) ?? []).concat(gaps));
        vehicleStats.set(model, (vehicleStats.get(model) ?? []).concat(vehicleGaps));

        // C: the chamfered planner must ALSO solve the level for this model.
        const path = chamferedPlanPath(level, model);
        if (!path) {
          failures.push(`L${i + 1} ${model}: chamfered planner found no path`);
          continue;
        }
        let minReal = Number.POSITIVE_INFINITY;
        for (const pose of path) {
          minReal = Math.min(minReal, poseGap(level, model, pose.x, pose.y, pose.a).all);
        }
        if (minReal < 1) {
          failures.push(`L${i + 1} ${model}: chamfered path clearance ${minReal.toFixed(2)} < 1`);
        }
      }
    }

    // B.1 report: per-model gap statistics over all path poses (all objects
    // and vehicle-to-vehicle only).
    const report = models.map((model) => {
      const gaps = gapStats.get(model) ?? [];
      const vehicles = vehicleStats.get(model) ?? [];
      const fmt = (values: number[]): string =>
        values.length === 0
          ? 'n/a'
          : `min=${Math.min(...values).toFixed(2)} p5=${percentile(values, 5).toFixed(2)} ` +
            `mean=${(values.reduce((s, v) => s + v, 0) / values.length).toFixed(2)}`;
      return `${model.padEnd(8)} all: ${fmt(gaps)} | vehicles-only: ${fmt(vehicles)}`;
    });
    // eslint-disable-next-line no-console
    console.info(`\n[B.1 planner-path gaps] levels ${from}..${to}\n${report.join('\n')}`);

    // C report: difficulty trend.
    const indices = boxClearances.map((c) => c.level);
    const corrClearance = spearman(indices, boxClearances.map((c) => c.clearance));
    const corrManeuver = spearman(indices, boxClearances.map((c) => c.maneuvers));
    const tightest = [...boxClearances].sort((a, b) => a.clearance - b.clearance).slice(0, 8);
    const mostManeuvers = [...boxClearances].sort((a, b) => b.maneuvers - a.maneuvers).slice(0, 8);
    // eslint-disable-next-line no-console
    console.info(
      `\n[C difficulty trend] levels ${from}..${to}: spearman(level, clearance)=${corrClearance.toFixed(2)} ` +
        `spearman(level, maneuvers)=${corrManeuver.toFixed(2)}\n` +
        `tightest: ${tightest.map((c) => `L${c.level}:${c.clearance.toFixed(1)}`).join(' ')}\n` +
        `most maneuvers: ${mostManeuvers.map((c) => `L${c.level}:${c.maneuvers}`).join(' ')}`,
    );

    expect(failures, failures.slice(0, 12).join('\n')).toEqual([]);
    expect(boxClearances.length).toBe(to - from + 1);
  });

  it('the shipped planner boxes are the conservative superset of the real shapes', () => {
    // Every real collider must sit inside its level-data box (w x h), so the
    // box planner's clearance guarantee carries over to the real shapes.
    for (let i = 0; i < ROAD_LEVEL_COUNT; i += 1) {
      const level = levelWithModels(i);
      for (const p of level.parkedCars) {
        const s = vehicleBodyShape(p.model);
        expect(s.halfLength * 2, `L${i + 1} parked model ${p.model}`).toBeLessThanOrEqual(p.w);
        expect(s.halfWidth * 2, `L${i + 1} parked model ${p.model}`).toBeLessThanOrEqual(p.h);
      }
    }
  });
});

// ---------------------------------------------------------------------------
