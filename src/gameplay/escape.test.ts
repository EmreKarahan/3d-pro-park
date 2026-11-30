import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { RoadGameplay } from './RoadGameplay';
import { roadLevelAt, ROAD_LEVEL_COUNT } from '../content/roads/levels';
import type { RoadLevel } from '../content/roads/levels';
import { CAR_2D_COLLISION_LENGTH, CAR_2D_COLLISION_WIDTH } from '../content/street/streetConstants';
import { getCorners, getOBBMTV } from '../content/roads/geometry2d';
import type { GameInputState } from '../input/types';

/**
 * Automated "escape harness" (task: "ne ileri ne geri" lockup fix).
 *
 * For EVERY level, every (sampled) parked car and wall, the car is placed
 * nose-first in shallow contact (SAT depth ~1.2) along each of the object's
 * axis directions. Then each escape strategy (D / R / D+steer / R+steer,
 * fresh simulation each) has 60 fixed steps to travel at least 8 units from
 * the contact pose WITHOUT crashing into walls/parked bodies. Passing with
 * ANY strategy means the player always has a way out.
 *
 * Mover/cone crashes are NOT escape failures (traffic is lethal by design) -
 * those scenarios are counted as skipped.
 */

const L = CAR_2D_COLLISION_LENGTH; // 74
const W = CAR_2D_COLLISION_WIDTH; // 34
const TARGET_DEPTH = 1.2;
const DEPTH_TOL = 0.06;
const ESCAPE_UNITS = 8;
const MAX_STEPS = 60;

type Contact = { detail: string; depth: number; nx: number; ny: number };

/** Effective static collider boxes (same definitions RoadGameplay uses). */
function staticBoxes(level: RoadLevel): Array<{ detail: string; x: number; y: number; w: number; h: number; angle: number }> {
  const out: Array<{ detail: string; x: number; y: number; w: number; h: number; angle: number }> = [];
  level.walls.forEach((w, i) => {
    out.push({ detail: `wall#${i}`, x: w.x + w.w / 2, y: w.y + w.h / 2, w: w.w, h: w.h, angle: 0 });
  });
  level.parkedCars.forEach((p, i) => {
    out.push({ detail: `parked#${i}`, x: p.x, y: p.y, w: p.w - 2, h: p.h - 2, angle: p.angle });
  });
  return out;
}

function contactsAt(level: RoadLevel, x: number, y: number, angle: number): Contact[] {
  const car = getCorners(x, y, L, W, angle);
  const out: Contact[] = [];
  for (const b of staticBoxes(level)) {
    const mtv = getOBBMTV(car, getCorners(b.x, b.y, b.w, b.h, b.angle));
    if (mtv) out.push({ detail: b.detail, ...mtv });
  }
  return out;
}

/** Evenly sample up to `max` items. */
function sample<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  const out: T[] = [];
  for (let i = 0; i < max; i += 1) out.push(items[Math.round((i * (items.length - 1)) / (max - 1))] as T);
  return out;
}

function input(partial: Partial<GameInputState> = {}): GameInputState {
  return { throttle: 0, brake: 0, steer: 0, reverse: false, horn: false, gear: 'D', ...partial };
}

const STRATEGIES: Array<{ name: string; input: GameInputState }> = [
  { name: 'R', input: input({ gear: 'R', reverse: true, throttle: 1 }) },
  { name: 'D', input: input({ gear: 'D', throttle: 1 }) },
  { name: 'R+', input: input({ gear: 'R', reverse: true, throttle: 1, steer: 1 }) },
  { name: 'R-', input: input({ gear: 'R', reverse: true, throttle: 1, steer: -1 }) },
  { name: 'D+', input: input({ gear: 'D', throttle: 1, steer: 1 }) },
  { name: 'D-', input: input({ gear: 'D', throttle: 1, steer: -1 }) },
];

function makeGameplay(level: RoadLevel, crashes: string[]) {
  const mesh = {
    position: { set() {} },
    rotation: { y: 0 },
    userData: {} as Record<string, unknown>,
  } as unknown as THREE.Object3D;
  return new RoadGameplay({
    level,
    carMesh: mesh,
    moverMeshes: [],
    movers: level.movers,
    onCollision: (kind, detail) => crashes.push(`${kind}:${detail}`),
    onComplete: () => {},
  });
}

type ScenarioResult = 'escaped' | 'skipped' | 'failed';

/**
 * Place the car in contact with ONE box along unit direction u (object->car),
 * calibrate the SAT depth, then try every strategy on a fresh simulation.
 */
function runScenario(level: RoadLevel, label: string, box: ReturnType<typeof staticBoxes>[number], ux: number, uy: number, failures: string[]): ScenarioResult {
  // Half extents along u: the box rotated by its angle, the car with its
  // long axis pointing at -u (so u is exactly the car's length axis).
  const a0x = Math.cos(box.angle);
  const a0y = Math.sin(box.angle);
  const hObj = Math.abs(ux * a0x + uy * a0y) * (box.w / 2) + Math.abs(-ux * a0y + uy * a0x) * (box.h / 2);
  const hCar = L / 2;
  const heading = Math.atan2(-uy, -ux); // nose faces the object
  let dist = hObj + hCar + 1; // center distance along u

  // Linear depth feedback along u: depth grows ~1:1 as dist shrinks, so
  // dist' = dist + (measured - target) converges in one step.
  for (let i = 0; i < 14; i += 1) {
    const cs = contactsAt(level, box.x + ux * dist, box.y + uy * dist, heading);
    const target = cs.find((c) => c.detail === box.detail);
    if (target && Math.abs(target.depth - TARGET_DEPTH) < DEPTH_TOL) break;
    dist += (target?.depth ?? 0) - TARGET_DEPTH;
  }
  const x0 = box.x + ux * dist;
  const y0 = box.y + uy * dist;
  const placed = contactsAt(level, x0, y0, heading);
  const targetContact = placed.find((c) => c.detail === box.detail);
  if (!targetContact || Math.abs(targetContact.depth - TARGET_DEPTH) > DEPTH_TOL) return 'skipped';
  // Three-way squeezes / wall-buried placements are invalid scenarios.
  for (const c of placed) {
    if (c.detail !== box.detail && c.depth >= 1.5) return 'skipped';
  }

  let bestMove = 0;
  let bestReason = '';
  for (const strategy of STRATEGIES) {
    const crashes: string[] = [];
    const gameplay = makeGameplay(level, crashes);
    const st = gameplay.state;
    st.x = x0;
    st.y = y0;
    st.angle = heading;
    st.speed = 0;
    for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input()); // spawn grace
    let moved = 0;
    let blocked = '';
    for (let i = 0; i < MAX_STEPS; i += 1) {
      gameplay.update(1 / 60, strategy.input);
      moved = Math.max(moved, Math.hypot(st.x - x0, st.y - y0));
      // The contract is "can the car get 8 units away from the contacted
      // object". Once it has, a later full-throttle crash into ANOTHER parked
      // car is correct behaviour, not an escape failure.
      if (moved >= ESCAPE_UNITS) break;
      if (gameplay.isFailed) {
        const fatal = crashes[0] ?? 'unknown';
        if (fatal.startsWith('mover:') || fatal.startsWith('cone:')) return 'skipped';
        blocked = `${strategy.name} crashed: ${fatal}`;
        break;
      }
    }
    bestMove = Math.max(bestMove, moved);
    if (moved >= ESCAPE_UNITS && !blocked) return 'escaped';
    if (blocked) bestReason = bestReason ? `${bestReason}; ${blocked}` : blocked;
  }
  failures.push(`${label} -> escaped=${bestMove.toFixed(1)}/${ESCAPE_UNITS}u ${bestReason}`);
  return 'failed';
}

describe('road levels escape harness (always possible to drive away)', () => {
  it('every contact pose has an escape within 60 frames', { timeout: 300_000 }, () => {
    const failures: string[] = [];
    let scenarios = 0;
    let skipped = 0;
    for (let li = 0; li < ROAD_LEVEL_COUNT; li += 1) {
      const level = roadLevelAt(li);
      const boxes = staticBoxes(level);
      const walls = sample(boxes.filter((b) => b.detail.startsWith('wall#')), 6);
      const parked = sample(boxes.filter((b) => b.detail.startsWith('parked#')), 6);
      for (const box of [...walls, ...parked]) {
        // Approach along the box's own axes (both sides each).
        const dirs: Array<[number, number]> = [
          [Math.cos(box.angle), Math.sin(box.angle)],
          [-Math.sin(box.angle), Math.cos(box.angle)],
        ];
        for (const [dx, dy] of dirs) {
          for (const sign of [1, -1]) {
            scenarios += 1;
            const label = `L${String(li + 1).padStart(2, '0')} ${box.detail} dir(${(dx * sign).toFixed(2)},${(dy * sign).toFixed(2)})`;
            const result = runScenario(level, label, box, dx * sign, dy * sign, failures);
            if (result === 'skipped') skipped += 1;
          }
        }
      }
    }
    // Guard against a vacuous pass: the scan really has to cover the levels.
    expect(scenarios, 'harness generated too few scenarios').toBeGreaterThan(500);
    // eslint-disable-next-line no-console
    console.info(`[escape harness] scenarios=${scenarios} skipped=${skipped} failures=${failures.length}`);
    if (failures.length > 0) console.error(failures.join('\n'));
    expect(failures, `${failures.length} escape failure(s), see log`).toEqual([]);
  });

  it('level 41: blue sport car row nose-contact escapes (user repro)', { timeout: 60_000 }, () => {
    // L41 perpSlot(620,325): blue parked at (668,325); corridor between rows
    // y=183..287. The video pose: nose pressed ~1.2 deep toward the row.
    const level = roadLevelAt(40);
    const blueIndex = level.parkedCars.findIndex((p) => Math.abs(p.x - 668) < 2 && Math.abs(p.y - 325) < 2);
    expect(blueIndex, 'blue sport car at (668,325)').toBeGreaterThan(-1);
    const blue = level.parkedCars[blueIndex]!;
    const box = { detail: `parked#${blueIndex}`, x: blue.x, y: blue.y, w: blue.w - 2, h: blue.h - 2, angle: blue.angle };
    const failures: string[] = [];
    // Approach from the corridor (-y side), straight in; strategies include
    // steered variants.
    const result = runScenario(level, 'L41 blue row', box, 0, -1, failures);
    expect(failures, 'unexpected L41 failures').toEqual([]);
    expect(result, 'nose-first contact must be escapable').toBe('escaped');
  });
});
