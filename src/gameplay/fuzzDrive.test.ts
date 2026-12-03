import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { RoadGameplay } from './RoadGameplay';
import type { RoadLevel } from '../content/roads/levels';
import { ROAD_LEVEL_COUNT, roadLevelAt } from '../content/roads/levels';
import { vehicleBodyShape } from './collisionRules';
import { pickTrafficModel, ROAD_CAR_MODELS } from '../rendering/RoadCarFactory';
import {
  circlePolygonPenetration,
  getChamferedCorners,
  getCorners,
  type Vec2,
} from '../content/roads/geometry2d';
import { polygonDistance } from '../content/roads/planner';
import type { GameInputState } from '../input/types';

/**
 * SECTION B.3 of the collision verification task: seeded random driving
 * (fuzz).
 *
 * For every level, N seeded random throttle/brake/steer/gear sequences drive
 * the car around. Every crash must be a REAL visible contact: at the crash
 * pose, the distance between the player's collider and the hit object's
 * collider must be <= 0.5 units (a "ghost crash" would be > 0.5). The crash
 * distribution per object kind is reported.
 *
 * Env: FUZZ_FROM / FUZZ_TO (1-based level chunk), FUZZ_RUNS (>= 200 for the
 * full verification), FUZZ_STEPS (default 900 = 15 s per run).
 */

function mesh(): THREE.Object3D {
  return {
    position: { set() {} },
    rotation: { y: 0 },
    userData: {} as Record<string, unknown>,
  } as unknown as THREE.Object3D;
}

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

/** Deterministic 32-bit RNG (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function playerPoly(model: string, x: number, y: number, a: number): Vec2[] {
  const s = vehicleBodyShape(model);
  return getChamferedCorners(x, y, s.halfLength * 2, s.halfWidth * 2, a, s.chamfer);
}

function carPoly(model: string | undefined, x: number, y: number, a: number): Vec2[] {
  const s = vehicleBodyShape(model);
  return getChamferedCorners(x, y, s.halfLength * 2, s.halfWidth * 2, a, s.chamfer);
}

/** Visible-collider separation of the crash pose from the hit object. */
function separationAtCrash(
  level: RoadLevel,
  model: string,
  kind: string,
  index: number,
  x: number,
  y: number,
  angle: number,
): number {
  const car = playerPoly(model, x, y, angle);
  if (kind === 'wall') {
    const w = level.walls[index];
    if (!w) return Number.POSITIVE_INFINITY;
    return polygonDistance(car, getCorners(w.x + w.w / 2, w.y + w.h / 2, w.w, w.h, 0));
  }
  if (kind === 'parked') {
    const p = level.parkedCars[index];
    if (!p) return Number.POSITIVE_INFINITY;
    return polygonDistance(car, carPoly(p.model, p.x, p.y, p.angle));
  }
  if (kind === 'mover') {
    const m = level.movers[index];
    if (!m) return Number.POSITIVE_INFINITY;
    return polygonDistance(car, carPoly(m.model, m.x, m.y, m.angle));
  }
  if (kind === 'cone') {
    const c = level.cones[index];
    if (!c) return Number.POSITIVE_INFINITY;
    return -circlePolygonPenetration({ x: c.x, y: c.y, r: c.r ?? 10 }, car);
  }
  return Number.POSITIVE_INFINITY;
}

interface FuzzOutcome {
  crashed: boolean;
  kind: string | null;
  separation: number;
  steps: number;
}

/** One seeded random drive on a level. */
function fuzzRun(levelIndex: number, run: number, model: string, steps: number): FuzzOutcome {
  const level = levelWithModels(levelIndex);
  const random = rng(levelIndex * 100_000 + run * 7 + 13);
  let outcome: FuzzOutcome = { crashed: false, kind: null, separation: Number.POSITIVE_INFINITY, steps: 0 };

  const gameplay = new RoadGameplay({
    level,
    carMesh: mesh(),
    moverMeshes: level.movers.map(() => mesh()),
    movers: level.movers,
    playerModel: model,
    onCollision: (kind, detail) => {
      const match = /(\w+)#(\d+)/.exec(detail);
      const index = match ? Number(match[2]) : -1;
      const st = gameplay.state;
      outcome = {
        crashed: true,
        kind,
        separation: separationAtCrash(level, model, kind, index, st.x, st.y, st.angle),
        steps: 0,
      };
    },
    onComplete: () => {},
  });

  let state: GameInputState = {
    throttle: 0, brake: 0, steer: 0, reverse: false, horn: false, gear: 'D',
  };
  let step = 0;
  for (; step < steps; step += 1) {
    if (step % 8 === 0) {
      // New random pedal/steer/gear every ~0.13 s.
      const roll = random();
      const gearRoll = random();
      const gear = gearRoll < 0.75 ? 'D' : gearRoll < 0.95 ? 'R' : 'P';
      state = {
        throttle: roll < 0.6 ? 1 : roll < 0.75 ? 0.4 : 0,
        brake: roll > 0.9 ? 1 : 0,
        steer: (random() * 2 - 1) * (random() < 0.6 ? 1 : 0.4),
        reverse: gear === 'R',
        horn: false,
        gear,
      };
    }
    gameplay.update(1 / 60, state);
    if (gameplay.isFailed) break;
  }
  if (!outcome.crashed) outcome.steps = step;
  return outcome;
}

function chunk(): [number, number] {
  const from = Number(process.env['FUZZ_FROM'] ?? 1);
  const to = Number(process.env['FUZZ_TO'] ?? ROAD_LEVEL_COUNT);
  return [Math.max(1, from), Math.min(ROAD_LEVEL_COUNT, to)];
}

describe('random driving fuzz (section B.3)', () => {
  const [from, to] = chunk();
  const runs = Number(process.env['FUZZ_RUNS'] ?? 200);
  const steps = Number(process.env['FUZZ_STEPS'] ?? 900);

  it(`levels ${from}..${to}: ${runs} seeded runs each, every crash is a real contact`, { timeout: 3_600_000 }, () => {
    const ghosts: string[] = [];
    const perLevel: string[] = [];
    let totalCrashes = 0;

    for (let i = from - 1; i < to; i += 1) {
      const byKind = new Map<string, number>();
      let clean = 0;
      for (let run = 0; run < runs; run += 1) {
        const model = ROAD_CAR_MODELS[run % ROAD_CAR_MODELS.length]!;
        const outcome = fuzzRun(i, run, model, steps);
        if (!outcome.crashed) {
          clean += 1;
          continue;
        }
        totalCrashes += 1;
        byKind.set(outcome.kind ?? '?', (byKind.get(outcome.kind ?? '?') ?? 0) + 1);
        if (outcome.separation > 0.5) {
          ghosts.push(
            `L${i + 1} run${run} ${model}: ${outcome.kind} crash with ${outcome.separation.toFixed(2)} units of visible gap`,
          );
        }
      }
      perLevel.push(
        `L${i + 1}: ${runs - clean} crashes (${[...byKind.entries()].map(([k, v]) => `${k}:${v}`).join(' ') || '-'}) ${clean} clean`,
      );
    }

    // eslint-disable-next-line no-console
    console.info(`\n[B.3 fuzz] levels ${from}..${to}, ${runs} runs each, ${totalCrashes} crashes\n${perLevel.join('\n')}`);
    expect(ghosts, ghosts.slice(0, 10).join('\n')).toEqual([]);
    expect(totalCrashes).toBeGreaterThan(0); // the fuzz must actually drive into things
  });
});
