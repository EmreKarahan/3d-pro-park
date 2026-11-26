import { describe, expect, it } from 'vitest';
import { InputManager } from './InputManager';
import type { GameInputState, InputAdapter } from './types';
import { createNeutralInput } from './types';

function adapter(id: string, state: Partial<GameInputState>): InputAdapter {
  return {
    id,
    getState: () => ({ ...createNeutralInput(), ...state }),
    dispose: () => undefined,
  };
}

describe('InputManager', () => {
  it('merges throttle and brake using the maximum value', () => {
    const manager = new InputManager();
    manager.addAdapter(adapter('touch', { throttle: 0.4, brake: 0 }));
    manager.addAdapter(adapter('keyboard', { throttle: 0.9, brake: 0.3 }));

    const state = manager.getState();

    expect(state.throttle).toBe(0.9);
    expect(state.brake).toBe(0.3);
  });

  it('picks the steering value with the largest magnitude', () => {
    const manager = new InputManager();
    manager.addAdapter(adapter('a', { steer: 0.2 }));
    manager.addAdapter(adapter('b', { steer: -0.8 }));

    expect(manager.getState().steer).toBe(-0.8);

    const opposite = new InputManager();
    opposite.addAdapter(adapter('a', { steer: -0.5 }));
    opposite.addAdapter(adapter('b', { steer: 0.6 }));

    expect(opposite.getState().steer).toBe(0.6);
  });

  it('combines reverse and horn with a logical OR', () => {
    const manager = new InputManager();
    manager.addAdapter(adapter('a', { reverse: true, horn: false }));
    manager.addAdapter(adapter('b', { reverse: false, horn: true }));

    const state = manager.getState();

    expect(state.reverse).toBe(true);
    expect(state.horn).toBe(true);
  });

  it('returns every field and neutral values with no adapters', () => {
    const manager = new InputManager();

    expect(manager.getState()).toEqual({
      throttle: 0,
      brake: 0,
      steer: 0,
      reverse: false,
      horn: false,
      gear: 'D',
    });
  });

  it('clamps out-of-range adapter values', () => {
    const manager = new InputManager();
    manager.addAdapter(adapter('bad', { throttle: 5, brake: -2, steer: 9 }));

    const state = manager.getState();

    expect(state.throttle).toBe(1);
    expect(state.brake).toBe(0);
    expect(state.steer).toBe(1);
  });

  it('survives an adapter that throws', () => {
    const manager = new InputManager();
    manager.addAdapter({
      id: 'broken',
      getState: () => {
        throw new Error('boom');
      },
      dispose: () => undefined,
    });
    manager.addAdapter(adapter('ok', { throttle: 0.5 }));

    expect(manager.getState().throttle).toBe(0.5);
  });

  it('notifies subscribers until they unsubscribe', () => {
    const manager = new InputManager();
    manager.addAdapter(adapter('a', { throttle: 1 }));

    let calls = 0;
    const unsubscribe = manager.subscribe(() => {
      calls += 1;
    });

    manager.getState();
    expect(calls).toBe(1);

    unsubscribe();
    manager.getState();
    expect(calls).toBe(1);
  });
});
