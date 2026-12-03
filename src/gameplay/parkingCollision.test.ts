import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { RoadGameplay } from './RoadGameplay';
import type { RoadLevel } from '../content/roads/levels';
import { ROAD_LEVEL_COUNT, roadLevelAt } from '../content/roads/levels';
import { vehicleBodyShape } from './collisionRules';
import { pickTrafficModel, ROAD_CAR_MODELS } from '../rendering/RoadCarFactory';
import { getChamferedCorners, getOBBOverlapDepth, type Vec2 } from '../content/roads/geometry2d';
import { polygonDistance } from '../content/roads/planner';
import type { GameInputState } from '../input/types';

/**
 * SECTION G of the collision verification task: parking success vs collision.
 *
 *  1. TARGET POSE: for every level and model, parking exactly at the target
 *     pose must be contact-free and complete the level (with the correct
 *     star count). A target pose that overlaps a neighbour for some model
 *     would make that (level, model) unwinnable — a hard failure.
 *  2. NEAR-NEIGHBOUR PARKING: shifted toward the closest neighbour so the
 *     gap is exactly 0.5 units, the park must still complete without a
 *     crash; shifted 0.2 units INTO the neighbour it must crash.
 *  3. P GEAR: a mover hitting the player while parking (before completion)
 *     is a crash (any contact rule); AFTER completion the run is over and
 *     mover contact changes nothing (documented).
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

function playerPoly(model: string, x: number, y: number, a: number): Vec2[] {
  const s = vehicleBodyShape(model);
  return getChamferedCorners(x, y, s.halfLength * 2, s.halfWidth * 2, a, s.chamfer);
}

/** Distance from the player pose to the nearest static object (0 = contact). */
function nearestGap(level: RoadLevel, model: string, x: number, y: number, a: number): {
  gap: number;
  nearest: { x: number; y: number } | null;
} {
  const car = playerPoly(model, x, y, a);
  let gap = Number.POSITIVE_INFINITY;
  let nearest: { x: number; y: number } | null = null;
  for (const w of level.walls) {
    const box = getChamferedCorners(w.x + w.w / 2, w.y + w.h / 2, w.w, w.h, 0, 0);
    const d = polygonDistance(car, box);
    if (d < gap) {
      gap = d;
      nearest = { x: w.x + w.w / 2, y: w.y + w.h / 2 };
    }
  }
  for (const p of level.parkedCars) {
    const s = vehicleBodyShape(p.model);
    const box = getChamferedCorners(p.x, p.y, s.halfLength * 2, s.halfWidth * 2, p.angle, s.chamfer);
    const d = polygonDistance(car, box);
    if (d < gap) {
      gap = d;
      nearest = { x: p.x, y: p.y };
    }
  }
  return { gap, nearest };
}

/** Runs a hold-at-pose simulation; returns the outcome. */
function holdAtPose(
  level: RoadLevel,
  model: string,
  x: number,
  y: number,
  angle: number,
): { completed: boolean; crashed: boolean; stars: number; timeMs: number } {
  let result = { completed: false, crashed: false, stars: 0, timeMs: 0 };
  const gameplay = new RoadGameplay({
    level,
    carMesh: mesh(),
    moverMeshes: level.movers.map(() => mesh()),
    movers: level.movers,
    playerModel: model,
    onCollision: () => {
      result = { ...result, crashed: true };
    },
    onComplete: (r) => {
      result = { completed: true, crashed: false, stars: r.stars, timeMs: r.timeMs };
    },
  });
  const st = gameplay.state;
  st.x = x;
  st.y = y;
  st.angle = angle;
  st.speed = 0;
  // Hold still in P: REQUIRED_PARK_TIME is 1.4 s; 3 s of steps is plenty.
  for (let i = 0; i < 180 && !gameplay.isCompleted && !gameplay.isFailed; i += 1) {
    gameplay.update(1 / 60, input());
  }
  return result;
}

describe('parking vs collision (section G)', () => {
  it('every level target pose is contact-free and completes for every model', { timeout: 600_000 }, () => {
    const failures: string[] = [];
    const tight: string[] = [];
    for (let i = 0; i < ROAD_LEVEL_COUNT; i += 1) {
      const level = levelWithModels(i);
      for (const model of ROAD_CAR_MODELS) {
        const t = level.target;
        const { gap } = nearestGap(level, model, t.x, t.y, t.angle);
        if (gap <= 0) {
          failures.push(`L${i + 1} ${model}: target pose overlaps a neighbour (gap ${gap.toFixed(2)})`);
          continue;
        }
        if (gap < 0.5) {
          tight.push(`L${i + 1} ${model}: target gap ${gap.toFixed(2)} < 0.5`);
        }
        const outcome = holdAtPose(level, model, t.x, t.y, t.angle);
        if (outcome.crashed) {
          failures.push(`L${i + 1} ${model}: crashed while parked at the target`);
        } else if (!outcome.completed) {
          failures.push(`L${i + 1} ${model}: target hold did not complete`);
        } else if (outcome.stars !== 3) {
          failures.push(`L${i + 1} ${model}: expected 3 stars for a ${outcome.timeMs.toFixed(0)} ms park, got ${outcome.stars}`);
        }
      }
    }
    // eslint-disable-next-line no-console
    console.info(`\n[G target poses] tight (< 0.5 gap but contact-free): ${tight.join(' ') || 'none'}`);
    expect(failures, failures.join('\n')).toEqual([]);
  });

  it('0.5-unit neighbour gap still parks; 0.2-unit overlap crashes', () => {
    // Real level data first: report how close any target pose gets to a
    // parked neighbour (every shipped bay is roomy — see the report).
    let minReal = Number.POSITIVE_INFINITY;
    for (let i = 0; i < ROAD_LEVEL_COUNT; i += 1) {
      const level = levelWithModels(i);
      const t = level.target;
      for (const model of ROAD_CAR_MODELS) {
        const { gap } = nearestGap(level, model, t.x, t.y, t.angle);
        minReal = Math.min(minReal, gap);
      }
    }
    expect(minReal, 'every shipped target pose keeps >= 0.5 clearance').toBeGreaterThan(0.5);
    // eslint-disable-next-line no-console
    console.info(`\n[G target bays] closest any model gets to a neighbour at the target: ${minReal.toFixed(2)} units`);

    // Synthetic tight bay: a neighbour 0.5 units from the shifted park pose
    // (no shipped level has a neighbour within 12 units of the target).
    const build = (neighbourOffset: number): RoadLevel => ({
      nameKey: 'level.1.name',
      parTime: 60,
      start: { x: 400, y: 300, angle: 0 },
      // tolD is wide enough that the shifted pose is still "inside".
      target: { x: 400, y: 300, angle: 0, w: 120, h: 60, tolD: 25, tolA: 0.3 },
      walls: [
        { x: 0, y: 0, w: 1200, h: 30 },
        { x: 0, y: 620, w: 1200, h: 30 },
      ],
      parkedCars: [
        // Neighbour to the right, parallel; offset so the flank gap is the
        // desired value (halfWidth 15.5 + halfWidth 15.5 = 31 between centres).
        { x: 400, y: 300 + 31 + neighbourOffset, w: 78, h: 38, angle: 0, model: 'compact' },
      ],
      cones: [],
      movers: [],
    });

    // 0.5-unit flank gap: completes, no crash.
    const nearOutcome = holdAtPose(build(0.5), 'compact', 400, 300, 0);
    expect(nearOutcome.crashed, '0.5-unit neighbour gap must not crash').toBe(false);
    expect(nearOutcome.completed, '0.5-unit neighbour gap must still complete').toBe(true);
    expect(nearOutcome.stars).toBe(3);

    // 0.2-unit overlap: crash, no completion.
    const intoOutcome = holdAtPose(build(-0.2), 'compact', 400, 300, 0);
    expect(intoOutcome.crashed, 'overlapping the neighbour must crash').toBe(true);
    expect(intoOutcome.completed).toBe(false);
  });

  it('P gear: a mover hitting the parking player is a crash; after completion nothing happens', () => {
    // Bay in the middle of a mover lane: the player parks (inside, slow) but
    // has not yet held the 1.4 s when the mover arrives.
    const level: RoadLevel = {
      nameKey: 'level.1.name',
      parTime: 60,
      start: { x: 400, y: 300, angle: 0 },
      target: { x: 400, y: 300, angle: 0, w: 86, h: 50, tolD: 20, tolA: 0.4 },
      walls: [
        { x: 0, y: 0, w: 1200, h: 30 },
        { x: 0, y: 620, w: 1200, h: 30 },
      ],
      parkedCars: [],
      cones: [],
      movers: [
        {
          // Arrives at the parking player after ~0.7 s — before the 1.4 s
          // hold completes.
          x: 520, y: 300, w: 78, h: 38, angle: Math.PI, model: 'compact',
          vx: -1.0, vy: 0, minX: 200, maxX: 900, minY: 250, maxY: 350,
        },
      ],
    };
    let completedAt = -1;
    const gameplay = new RoadGameplay({
      level,
      carMesh: mesh(),
      moverMeshes: [mesh()],
      movers: level.movers,
      playerModel: 'compact',
      onCollision: () => {},
      onComplete: () => {
        completedAt = gameplay.elapsed;
      },
    });
    for (let i = 0; i < 600 && !gameplay.isFailed && !gameplay.isCompleted; i += 1) {
      gameplay.update(1 / 60, input());
    }
    // The mover reaches the parking spot after ~0.7 s, well before the 1.4 s
    // hold completes: the crash wins.
    expect(gameplay.isFailed, 'mover must hit the parking player').toBe(true);
    expect(completedAt).toBe(-1);

    // Control: same setup without the mover -> completes in P.
    const calm: RoadLevel = { ...level, movers: [] };
    let done = false;
    const calmGame = new RoadGameplay({
      level: calm,
      carMesh: mesh(),
      moverMeshes: [],
      movers: [],
      playerModel: 'compact',
      onCollision: () => {},
      onComplete: () => {
        done = true;
      },
    });
    for (let i = 0; i < 300 && !calmGame.isCompleted; i += 1) calmGame.update(1 / 60, input());
    expect(done, 'parking in P completes without movers').toBe(true);

    // After completion the run is over: a mover passing through the parked
    // car neither crashes nor un-completes it (update() returns early).
    const post: RoadLevel = {
      ...calm,
      movers: [
        {
          x: 700, y: 300, w: 78, h: 38, angle: Math.PI, model: 'compact',
          vx: -1.0, vy: 0, minX: 200, maxX: 900, minY: 250, maxY: 350,
        },
      ],
    };
    let postCrash = false;
    let stillCompleted = false;
    const postGame = new RoadGameplay({
      level: post,
      carMesh: mesh(),
      moverMeshes: [mesh()],
      movers: post.movers,
      playerModel: 'compact',
      onCollision: () => {
        postCrash = true;
      },
      onComplete: () => {
        stillCompleted = true;
      },
    });
    for (let i = 0; i < 300 && !postGame.isCompleted; i += 1) postGame.update(1 / 60, input());
    expect(stillCompleted).toBe(true);
    for (let i = 0; i < 600; i += 1) postGame.update(1 / 60, input()); // mover sweeps through
    expect(postCrash, 'no crash event after completion').toBe(false);
    expect(postGame.isCompleted).toBe(true);
  });
});
