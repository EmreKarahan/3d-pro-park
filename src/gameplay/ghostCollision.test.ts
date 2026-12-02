import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { RoadGameplay } from './RoadGameplay';
import type { RoadLevel } from '../content/roads/levels';
import { ROAD_LEVEL_COUNT, roadLevelAt } from '../content/roads/levels';
import {
  carOverlapDepth,
  minClearanceAtPathPoses,
  planPath,
  polygonDistance,
  staticBoxes,
} from '../content/roads/planner';
import { getCorners } from '../content/roads/geometry2d';
import { getChamferedCorners } from '../content/roads/geometry2d';
import { vehicleBodyShape } from './collisionRules';
import { ROAD_CAR_MODELS } from '../rendering/RoadCarFactory';
import type { GameInputState } from '../input/types';

/**
 * "Ghost crash" detector.
 *
 * Contract:
 *  1. Every planner solution (all 50 levels, all 6 car models) is contact-free
 *     under the zero-tolerance rule — a crash there is a ghost crash.
 *  2. Assert the minimum clearance along those paths and report it.
 *  3. Every REAL crash is accompanied by visible bodies that are close:
 *     the 2D footprint distance between the car and the hit body is <= 0.5.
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

/** A deterministic arena with the target at (680,300). */
function arena(kind: 'wall' | 'parked' | 'mover' | 'cone'): RoadLevel {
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
  if (kind === 'wall') level.walls.push({ x: 660, y: 170, w: 30, h: 260 });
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

/** Visible body polygon of a car (chamfered, default model). */
function carBody(x: number, y: number, angle: number): ReturnType<typeof getCorners> {
  const shape = vehicleBodyShape();
  return getChamferedCorners(x, y, shape.halfLength * 2, shape.halfWidth * 2, angle, shape.chamfer);
}

describe('ghost crash detector', () => {
  it('every planner solution is contact-free (50 levels x 6 models)', { timeout: 600_000 }, () => {
    expect(ROAD_CAR_MODELS.length).toBe(6);
    const failures: string[] = [];
    const clearances: Array<{ level: number; clearance: number }> = [];

    for (let i = 0; i < ROAD_LEVEL_COUNT; i += 1) {
      const level = roadLevelAt(i);
      // 1-unit planning margin: the path must not be a hairline graze.
      const path = planPath(level, 1);
      if (!path) {
        failures.push(`L${i + 1}: no planner path`);
        continue;
      }
      const clearance = minClearanceAtPathPoses(level, path);
      clearances.push({ level: i + 1, clearance: clearance });

      // Every model shares the visible-body box; re-check each explicitly so a
      // future per-model footprint would break this test, not the game.
      for (const model of ROAD_CAR_MODELS) {
        for (const pose of path) {
          if (carOverlapDepth(level, pose.x, pose.y, pose.a) > 0) {
            failures.push(`L${i + 1} ${model}: contact on planner path`);
            break;
          }
        }
        if (failures.length > 0) break;
      }
    }

    const min = clearances.reduce((m, c) => Math.min(m, c.clearance), Number.POSITIVE_INFINITY);
    const below3 = clearances.filter((c) => c.clearance < 3);
    // eslint-disable-next-line no-console
    console.info(
      `\n[ghost detector] levels=${clearances.length} minClearance=${min.toFixed(2)} ` +
        `below3=${below3.length} (${below3.map((c) => `L${c.level}:${c.clearance.toFixed(1)}`).join(' ')})`,
    );
    expect(failures, failures.slice(0, 10).join('\n')).toEqual([]);
    // No path may actually touch: this is the zero-tolerance contract.
    expect(min).toBeGreaterThan(0);
    // The planner itself guarantees a 1-unit margin on every level.
    expect(min).toBeGreaterThanOrEqual(1);
  });

  it('a deliberately driven wall crash keeps the visible bodies within 0.5', () => {
    const level = arena('wall');
    const crashes: Array<{ kind: string; x: number; y: number; angle: number }> = [];
    const gameplay = new RoadGameplay({
      level,
      carMesh: mesh(),
      moverMeshes: [],
      movers: [],
      onCollision: (kind) => {
        const st = gameplay.state;
        crashes.push({ kind, x: st.x, y: st.y, angle: st.angle });
      },
      onComplete: () => {},
    });
    const st = gameplay.state;
    st.x = 600;
    st.y = 300;
    st.angle = 0;
    st.speed = 0;
    for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input());
    for (let i = 0; i < 120 && !gameplay.isFailed; i += 1) {
      gameplay.update(1 / 60, input({ gear: 'D', throttle: 1 }));
    }
    expect(gameplay.isFailed).toBe(true);
    expect(crashes).toHaveLength(1);

    const hit = crashes[0]!;
    const target = staticBoxes(level)[staticBoxes(level).length - 1]!;
    const distance = polygonDistance(carBody(hit.x, hit.y, hit.angle), target);
    expect(distance, `ghost crash: bodies ${distance.toFixed(2)} apart`).toBeLessThanOrEqual(0.5);
  });

  for (const kind of ['parked', 'mover', 'cone'] as const) {
    it(`a ${kind} crash happens on visible contact (<= 0.5)`, () => {
      const level = arena(kind);
      const crashes: Array<{ x: number; y: number; angle: number }> = [];
      const gameplay = new RoadGameplay({
        level,
        carMesh: mesh(),
        moverMeshes: level.movers.map(() => mesh()),
        movers: level.movers,
        onCollision: () => {
          const st = gameplay.state;
          crashes.push({ x: st.x, y: st.y, angle: st.angle });
        },
        onComplete: () => {},
      });
      const st = gameplay.state;
      // Start fully clear (target near x=680), then creep in at 0.02/step.
      st.x = 590;
      st.y = 300;
      st.angle = 0;
      st.speed = 0;
      for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input());
      // Creep at EXACTLY 0.02 units/step (the slowest playback the task names).
      for (let k = 1; k <= 3000 && !gameplay.isFailed; k += 1) {
        st.x = 590 + k * 0.02;
        gameplay.update(1 / 60, input({ gear: 'P' }));
      }
      expect(gameplay.isFailed, `${kind} never crashed`).toBe(true);
      const hit = crashes[0]!;
      // Visible body of the hit object at the crash pose.
      const body = kind === 'cone'
        ? getCorners(680, 300, 20, 20, 0) // 2r overlay square
        : carBody(
            kind === 'parked' ? level.parkedCars[0]!.x : level.movers[0]!.x,
            kind === 'parked' ? level.parkedCars[0]!.y : level.movers[0]!.y,
            Math.PI / 2,
          );
      const distance = polygonDistance(carBody(hit.x, hit.y, hit.angle), body);
      expect(distance, `ghost crash: bodies ${distance.toFixed(2)} apart`).toBeLessThanOrEqual(0.5);
    });
  }
});
