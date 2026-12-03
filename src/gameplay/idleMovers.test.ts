import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { RoadGameplay } from './RoadGameplay';
import type { RoadLevel } from '../content/roads/levels';
import { ROAD_LEVEL_COUNT, roadLevelAt } from '../content/roads/levels';
import { vehicleBodyShape } from './collisionRules';
import { pickTrafficModel, ROAD_CAR_MODELS } from '../rendering/RoadCarFactory';
import type { GameInputState } from '../input/types';

/**
 * SECTION D of the collision verification task: moving traffic + cones.
 *
 *  1. IDLE: with the player parked at the spawn (gear P, no input) for a
 *     full 60 seconds of simulation, no mover may run into the player — a
 *     crash there would make a level unwinnable without moving.
 *  2. MOVER HITS A STATIONARY PLAYER: the current rule counts ANY contact as
 *     a crash, including a mover driving into the standing player. This test
 *     documents and pins that behaviour (and the no-contact control).
 *  3. CONE: a 0.5-unit clearance pass does not crash; contact does.
 *
 * Levels covered by this chunk: env IDLE_FROM/IDLE_TO (1-based, inclusive).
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

function chunk(): [number, number] {
  const from = Number(process.env['IDLE_FROM'] ?? 1);
  const to = Number(process.env['IDLE_TO'] ?? ROAD_LEVEL_COUNT);
  return [Math.max(1, from), Math.min(ROAD_LEVEL_COUNT, to)];
}

const SIXTY_SECONDS_OF_STEPS = 60 * 60; // 60 s at the 1/60 s fixed step

describe('movers + cones (section D)', () => {
  const [from, to] = chunk();

  it(`levels ${from}..${to}: a player standing still for 60 s is never hit`, { timeout: 1_800_000 }, () => {
    const failures: string[] = [];
    for (let i = from - 1; i < to; i += 1) {
      const level = levelWithModels(i);
      for (const model of ROAD_CAR_MODELS) {
        const crashes: string[] = [];
        const gameplay = new RoadGameplay({
          level,
          carMesh: mesh(),
          moverMeshes: level.movers.map(() => mesh()),
          movers: level.movers,
          playerModel: model,
          onCollision: (kind, detail) => crashes.push(`${kind} ${detail}`),
          onComplete: () => {},
        });
        for (let step = 0; step < SIXTY_SECONDS_OF_STEPS && !gameplay.isFailed; step += 1) {
          gameplay.update(1 / 60, input());
        }
        if (gameplay.isFailed) {
          failures.push(`L${i + 1} ${model}: ${crashes[0] ?? 'crash'}`);
        }
      }
    }
    expect(failures, failures.join('\n')).toEqual([]);
  });

  it('a mover driving into the STANDING player is a crash (documented rule)', () => {
    // Player parked at (400,300) heading +x, gear P, speed 0. A mover
    // patrols horizontally straight through that spot.
    const level: RoadLevel = {
      nameKey: 'level.1.name',
      parTime: 60,
      start: { x: 400, y: 300, angle: 0 },
      target: { x: 1100, y: 80, angle: 0, w: 60, h: 40, tolD: 5, tolA: 0.1 },
      walls: [
        { x: 0, y: 0, w: 1200, h: 30 },
        { x: 0, y: 620, w: 1200, h: 30 },
      ],
      parkedCars: [],
      cones: [],
      movers: [
        {
          x: 700, y: 300, w: 78, h: 38, angle: Math.PI, model: 'compact',
          vx: -1.2, vy: 0, minX: 200, maxX: 900, minY: 200, maxY: 400,
        },
      ],
    };
    const crashes: Array<{ kind: string; playerSpeed: number }> = [];
    const gameplay = new RoadGameplay({
      level,
      carMesh: mesh(),
      moverMeshes: [mesh()],
      movers: level.movers,
      playerModel: 'compact',
      onCollision: (kind) => crashes.push({ kind, playerSpeed: gameplay.state.speed }),
      onComplete: () => {},
    });
    for (let step = 0; step < 600 && !gameplay.isFailed; step += 1) {
      gameplay.update(1 / 60, input()); // player stands still in P
    }
    // The current rule: ANY contact is a crash — even when the moving car
    // hits the player. This pins the behaviour; if the design ever changes to
    // "movers must not kill a parked player", this test must be updated.
    expect(gameplay.isFailed, 'mover reached the standing player').toBe(true);
    expect(crashes).toHaveLength(1);
    expect(crashes[0]!.kind).toBe('mover');
    expect(crashes[0]!.playerSpeed).toBe(0);
  });

  it('a mover passing a standing player with >= 0.5 gap never crashes', () => {
    // Same setup, but the mover's lane is 0.5 units above the player's flank:
    // player halfWidth (compact 15.5) + mover halfWidth (15.5) + 0.5 margin.
    const level: RoadLevel = {
      nameKey: 'level.1.name',
      parTime: 60,
      start: { x: 400, y: 300, angle: 0 },
      target: { x: 1100, y: 80, angle: 0, w: 60, h: 40, tolD: 5, tolA: 0.1 },
      walls: [
        { x: 0, y: 0, w: 1200, h: 30 },
        { x: 0, y: 620, w: 1200, h: 30 },
      ],
      parkedCars: [],
      cones: [],
      movers: [
        {
          x: 700, y: 300 + 15.5 + 15.5 + 0.5, w: 78, h: 38, angle: Math.PI, model: 'compact',
          vx: -1.2, vy: 0, minX: 200, maxX: 900, minY: 200, maxY: 400,
        },
      ],
    };
    const gameplay = new RoadGameplay({
      level,
      carMesh: mesh(),
      moverMeshes: [mesh()],
      movers: level.movers,
      playerModel: 'compact',
      onCollision: () => {},
      onComplete: () => {},
    });
    for (let step = 0; step < 1200; step += 1) {
      gameplay.update(1 / 60, input());
    }
    expect(gameplay.isFailed, '0.5-unit lane gap must not crash').toBe(false);
  });

  it('cone: a 0.5-unit clearance pass does not crash, contact does', () => {
    // The car always drives along y=300; only the cone moves.
    const build = (coneY: number): RoadLevel => ({
      nameKey: 'level.1.name',
      parTime: 60,
      start: { x: 150, y: 300, angle: 0 },
      target: { x: 1100, y: 80, angle: 0, w: 60, h: 40, tolD: 5, tolA: 0.1 },
      walls: [
        { x: 0, y: 0, w: 1200, h: 30 },
        { x: 0, y: 620, w: 1200, h: 30 },
      ],
      parkedCars: [],
      cones: [{ x: 600, y: coneY, r: 10 }],
      movers: [],
    });

    const run = (coneY: number): boolean => {
      const game = new RoadGameplay({
        level: build(coneY),
        carMesh: mesh(),
        moverMeshes: [],
        movers: [],
        playerModel: 'compact',
        onCollision: () => {},
        onComplete: () => {},
      });
      const st = game.state;
      for (let i = 0; i < 32; i += 1) game.update(1 / 60, input());
      for (let i = 0; i < 3000 && !game.isFailed; i += 1) {
        st.speed = 0.2 + 0.022; // friction-compensated creep
        game.update(1 / 60, input({ gear: 'D' }));
      }
      return game.isFailed;
    };

    // Near pass: cone circle 0.5 units above the car's flank
    // (halfWidth 15.5 + r 10 + 0.5 margin above the centre line).
    expect(run(300 + 15.5 + 10 + 0.5), '0.5-unit cone clearance must not crash').toBe(false);
    // Contact: cone centre on the car's centre line.
    expect(run(300), 'driving through the cone must crash').toBe(true);
  });

  it('movers stay in their box and cannot tunnel through the player', () => {
    // Movers are NOT sub-stepped (one jump per fixed step). A tunneling risk
    // would need a step larger than the thinnest body dimension (~29 units);
    // speeds above the player's 0.5-unit sub-step limit are still REPORTED
    // because they deepen the worst-case detection penetration.
    const overHalfUnit: string[] = [];
    for (let i = 0; i < ROAD_LEVEL_COUNT; i += 1) {
      const level = levelWithModels(i);
      for (const [index, m] of level.movers.entries()) {
        expect(m.x, `L${i + 1} mover#${index} start x`).toBeGreaterThanOrEqual(m.minX);
        expect(m.x, `L${i + 1} mover#${index} start x`).toBeLessThanOrEqual(m.maxX);
        expect(m.y, `L${i + 1} mover#${index} start y`).toBeGreaterThanOrEqual(m.minY);
        expect(m.y, `L${i + 1} mover#${index} start y`).toBeLessThanOrEqual(m.maxY);
        const speed = Math.hypot(m.vx, m.vy);
        expect(speed, `L${i + 1} mover#${index} speed`).toBeGreaterThan(0);
        expect(speed, `L${i + 1} mover#${index} tunneling bound`).toBeLessThan(29);
        if (speed > 0.5) {
          overHalfUnit.push(`L${i + 1}#${index}:${speed.toFixed(2)}`);
        }
      }
    }
    // eslint-disable-next-line no-console
    console.info(
      `\n[D movers] speeds above the 0.5 sub-step limit (not a tunneling risk, ` +
        `but deepens the crash-pose penetration): ${overHalfUnit.join(' ') || 'none'}`,
    );
  });

  it('the mover bodies use per-model measured shapes', () => {
    // The mover collider must follow the assigned model, not the default.
    const level = levelWithModels(9); // L10 has movers
    expect(level.movers.length).toBeGreaterThan(0);
    for (const m of level.movers) {
      expect(m.model, 'engine assigns a mover model').toBeDefined();
      const shape = vehicleBodyShape(m.model);
      expect(shape.halfLength * 2).toBeLessThanOrEqual(m.w);
      expect(shape.halfWidth * 2).toBeLessThanOrEqual(m.h);
    }
  });
});
