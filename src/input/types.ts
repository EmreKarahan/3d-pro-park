/**
 * Shared input contract.
 *
 * Every adapter normalizes its hardware/UI into the same snapshot so the
 * gameplay layer (Phase 4) never needs to know where input came from.
 */

/** Gear selector exposed by touch controls; `N`/`P` cut drive input. */
export type GearPosition = 'D' | 'R' | 'N' | 'P';

export interface GameInputState {
  /** Acceleration pedal, 0..1. */
  throttle: number;
  /** Brake pedal, 0..1. */
  brake: number;
  /** Steering, +1 (full left) .. -1 (full right). */
  steer: number;
  /** True when the selected gear is reverse (`R`). */
  reverse: boolean;
  /** Horn held down. */
  horn: boolean;
  /** Currently selected gear (single source of truth across adapters). */
  gear?: GearPosition;
}

/** Read-only snapshot source. Implementations must be side-effect free. */
export interface InputAdapter {
  /** Stable identifier used for debugging and priority resolution. */
  readonly id: string;
  /** Current normalized state. Must always return every field. */
  getState(): GameInputState;
  /** Removes all DOM/global listeners owned by the adapter. */
  dispose(): void;
}

/** Neutral state shared by adapters and managers (never mutate). */
export const NEUTRAL_INPUT: Readonly<GameInputState> = Object.freeze({
  throttle: 0,
  brake: 0,
  steer: 0,
  reverse: false,
  horn: false,
  gear: 'D',
});

/** Fresh mutable copy of the neutral state. */
export function createNeutralInput(): GameInputState {
  return { ...NEUTRAL_INPUT };
}

/** Clamps a value into [min, max], mapping NaN/Infinity to `fallback`. */
export function clampNumber(value: number, min: number, max: number, fallback = 0): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}
