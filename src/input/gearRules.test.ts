import { beforeEach, describe, expect, it } from 'vitest';
import { gearStore } from './gearStore';
import { requestGear, GEAR_SWAP_SPEED_LIMIT } from './gearRules';

/**
 * Gear rules (task 5): one shared state, P/N always allowed, D<->R only when
 * (nearly) stopped, and rapid successive taps never get lost.
 */

describe('gear rules', () => {
  beforeEach(() => {
    gearStore.reset('D');
  });

  it('switches D -> R only when stopped', () => {
    const moving = requestGear('R', () => GEAR_SWAP_SPEED_LIMIT + 5);
    expect(moving.changed).toBe(false);
    expect(moving.reason).toBe('speed');
    expect(gearStore.gear).toBe('D');

    const stopped = requestGear('R', () => 0);
    expect(stopped.changed).toBe(true);
    expect(gearStore.gear).toBe('R');
  });

  it('always allows P and N, at any speed', () => {
    expect(requestGear('N', () => 100).changed).toBe(true);
    expect(gearStore.gear).toBe('N');
    expect(requestGear('P', () => 100).changed).toBe(true);
    expect(gearStore.gear).toBe('P');
    expect(requestGear('D', () => 100).changed).toBe(true);
    expect(gearStore.gear).toBe('D');
  });

  it('never loses rapid successive selections', () => {
    // Fast tapping through every gear while stationary.
    for (const gear of ['P', 'R', 'N', 'D', 'R', 'P'] as const) {
      expect(requestGear(gear, () => 0).changed).toBe(true);
      expect(gearStore.gear).toBe(gear);
    }
  });

  it('notifies subscribers for each real change only', () => {
    const seen: string[] = [];
    const unsubscribe = gearStore.subscribe((gear) => seen.push(gear));
    requestGear('R', () => 0);
    requestGear('R', () => 0); // no-op
    requestGear('P', () => 0);
    unsubscribe();
    requestGear('D', () => 0);
    expect(seen).toEqual(['R', 'P']);
  });
});
