import type { GearPosition } from './types';

/**
 * Single source of truth for the selected gear.
 *
 * Every adapter (keyboard, touch, future gamepad) reads and writes THIS value,
 * so two adapters can never disagree (previously the touch overlay's default
 * `D` silently overwrote a keyboard `R`). UI badges subscribe for live sync.
 */

const GEARS: readonly GearPosition[] = ['D', 'R', 'N', 'P'];

type Listener = (gear: GearPosition) => void;

let current: GearPosition = 'D';
const listeners = new Set<Listener>();

export const gearStore = {
  get gear(): GearPosition {
    return current;
  },

  /** Sets the gear. Returns true when it actually changed. */
  set(gear: GearPosition): boolean {
    if (!GEARS.includes(gear) || gear === current) return false;
    current = gear;
    for (const listener of listeners) {
      try {
        listener(current);
      } catch (error) {
        console.warn('[gear] listener failed', error);
      }
    }
    return true;
  },

  /** Subscribes to gear changes; returns an unsubscribe function. */
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  /** Test/reset helper. */
  reset(gear: GearPosition = 'D'): void {
    gearStore.set(gear);
  },
};
