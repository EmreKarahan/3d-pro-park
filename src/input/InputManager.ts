import type { GameInputState, GearPosition, InputAdapter } from './types';
import { clampNumber, createNeutralInput } from './types';

/** Called after every `getState()` with the merged snapshot. */
export type InputStateListener = (state: Readonly<GameInputState>) => void;

/**
 * Combines several input adapters into one snapshot.
 *
 * Merge rules:
 * - throttle / brake: max across adapters (any source can press a pedal)
 * - steer: the value with the largest magnitude ("most intentional" input)
 * - reverse / horn: logical OR
 *
 * No adapter is active by itself; `getState()` is pull-based so the game loop
 * controls sampling cadence (important for fixed-step physics later).
 */
export class InputManager {
  readonly id = 'input-manager';

  private adapters: InputAdapter[] = [];
  private listeners = new Set<InputStateListener>();
  private lastState: GameInputState = createNeutralInput();

  /** Registers an adapter. Returns an unsubscribe function. */
  addAdapter(adapter: InputAdapter): () => void {
    if (!this.adapters.includes(adapter)) this.adapters.push(adapter);
    return () => this.removeAdapter(adapter);
  }

  removeAdapter(adapter: InputAdapter): void {
    this.adapters = this.adapters.filter((candidate) => candidate !== adapter);
  }

  /** Registered adapters in priority-independent registration order. */
  getAdapters(): readonly InputAdapter[] {
    return this.adapters;
  }

  /** Merges every adapter into a single normalized snapshot. */
  getState(): GameInputState {
    let throttle = 0;
    let brake = 0;
    let steer = 0;
    let reverse = false;
    let horn = false;
    let gear: GearPosition = 'D';

    for (const adapter of this.adapters) {
      let state: GameInputState;
      try {
        state = adapter.getState();
      } catch (error) {
        // One broken adapter must never freeze the car.
        console.warn(`[input] adapter "${adapter.id}" getState failed`, error);
        continue;
      }

      throttle = Math.max(throttle, clampNumber(state.throttle, 0, 1));
      brake = Math.max(brake, clampNumber(state.brake, 0, 1));
      if (Math.abs(state.steer) > Math.abs(steer)) {
        steer = clampNumber(state.steer, -1, 1);
      }
      reverse = reverse || state.reverse === true;
      horn = horn || state.horn === true;
      if (state.gear) gear = state.gear;
    }

    this.lastState = { throttle, brake, steer, reverse, horn, gear };
    if (this.listeners.size > 0) {
      const snapshot = this.lastState;
      for (const listener of this.listeners) {
        try {
          listener(snapshot);
        } catch (error) {
          console.warn('[input] listener failed', error);
        }
      }
    }
    return this.lastState;
  }

  /** Last merged snapshot without re-sampling adapters. */
  get lastKnownState(): Readonly<GameInputState> {
    return this.lastState;
  }

  /** Subscribes to merged snapshots (fired on each `getState()`). */
  subscribe(listener: InputStateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Disposes every adapter and drops listeners. */
  dispose(): void {
    for (const adapter of this.adapters) {
      try {
        adapter.dispose();
      } catch (error) {
        console.warn(`[input] adapter "${adapter.id}" dispose failed`, error);
      }
    }
    this.adapters = [];
    this.listeners.clear();
    this.lastState = createNeutralInput();
  }
}
