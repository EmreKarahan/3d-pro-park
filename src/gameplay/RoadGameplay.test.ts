import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { RoadGameplay } from './RoadGameplay';
import { roadLevelAt } from '../content/roads/levels';
import type { GameInputState } from '../input/types';

/**
 * Brake/ reverse light rules (task 1):
 * - brake pedal lights them immediately, releasing turns them off,
 * - P while stopped also lights them,
 * - reversing shows the white lamps,
 * - accelerating keeps them dark.
 */

function input(partial: Partial<GameInputState> = {}): GameInputState {
  return {
    throttle: 0,
    brake: 0,
    steer: 0,
    reverse: false,
    horn: false,
    gear: 'D',
    ...partial,
  };
}

function makeGameplay(levelIndex = 0) {
  const calls: Array<{ brake: boolean; reverse: boolean }> = [];
  const mesh = {
    position: { set() {} },
    rotation: { y: 0 },
    userData: {} as Record<string, unknown>,
  } as unknown as THREE.Object3D;
  const level = roadLevelAt(levelIndex);
  const gameplay = new RoadGameplay({
    level,
    carMesh: mesh,
    moverMeshes: [],
    movers: level.movers,
    carLights: { setLights: (brake, reverse) => calls.push({ brake, reverse }) },
    onCollision: () => {},
    onComplete: () => {},
  });
  return { gameplay, calls };
}

describe('RoadGameplay brake lights', () => {
  it('lights on brake, clears when released', () => {
    const { gameplay, calls } = makeGameplay();
    // 60 fixed steps of throttle: lights must stay off.
    for (let i = 0; i < 60; i += 1) gameplay.update(1 / 60, input({ throttle: 1 }));
    expect(calls.every((call) => call.brake === false)).toBe(true);

    gameplay.update(1 / 60, input({ brake: 1 }));
    expect(calls.at(-1)).toEqual({ brake: true, reverse: false });

    // Brake released but still coasting: deceleration keeps them on until
    // the car settles, then they must go off.
    for (let i = 0; i < 600; i += 1) gameplay.update(1 / 60, input());
    expect(calls.at(-1)?.brake).toBe(false);
  });

  it('lights them in P while stopped and in R when reversing', () => {
    const { gameplay, calls } = makeGameplay();
    gameplay.update(1 / 60, input({ gear: 'P' }));
    expect(calls.at(-1)?.brake).toBe(true);

    for (let i = 0; i < 120; i += 1) {
      gameplay.update(1 / 60, input({ gear: 'R', reverse: true, throttle: 1 }));
    }
    expect(calls.at(-1)).toEqual({ brake: false, reverse: true });
  });
});
