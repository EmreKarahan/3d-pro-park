import type { GameInputState, GearPosition, InputAdapter } from './types';
import { clampNumber } from './types';
import { gearStore } from './gearStore';
import { requestGear } from './gearRules';

export interface KeyboardInputAdapterOptions {
  /** Event target for key listeners. Defaults to `window` when available. */
  target?: EventTarget | null;
  /** Prevent default browser behavior for gameplay keys (arrows/space). */
  preventDefault?: boolean;
  /** Initial steering ramp per frame when using analog-less keys (0..1). */
  initialGear?: GearPosition;
}

/** Keys that drive each axis. Lowercase unless noted. */
const THROTTLE_KEYS = new Set(['w', 'arrowup']);
const BRAKE_KEYS = new Set(['s', 'arrowdown', ' ']);
const LEFT_KEYS = new Set(['a', 'arrowleft']);
const RIGHT_KEYS = new Set(['d', 'arrowright']);
const HORN_KEYS = new Set(['h', 'shift']);
const REVERSE_KEYS = new Set(['r']);
/** Direct gear keys (`1..4` and `p/r/n/d` letters where unambiguous). */
const GEAR_KEYS: Record<string, GearPosition> = {
  '1': 'D',
  '2': 'R',
  '3': 'N',
  '4': 'P',
  p: 'P',
  n: 'N',
};

function normalizeKey(event: KeyboardEvent): string {
  return event.key.toLowerCase();
}

/**
 * Desktop/debug adapter: WASD or arrows to drive, `R` selects reverse gear,
 * `H`/Shift for horn, `1..4` to select gear D/R/N/P.
 *
 * Keyboard input is digital, so steering is -1/0/1 while a key is held.
 */
export class KeyboardInputAdapter implements InputAdapter {
  readonly id = 'keyboard';

  private pressed = new Set<string>();
  private readonly target: EventTarget | null;
  private readonly preventDefault: boolean;
  private readonly bindings: Array<{ target: EventTarget; type: string; handler: EventListener }> = [];
  private disposed = false;
  /** Optional live speed source so R<->D obeys the same stop rule. */
  speedProvider: (() => number) | null = null;
  /** Called when the horn key (H / Shift) goes down/up. */
  hornHandler: ((pressed: boolean) => void) | null = null;
  private hornSounding = false;

  constructor(options: KeyboardInputAdapterOptions = {}) {
    const fallback = typeof window !== 'undefined' ? window : null;
    this.target = options.target ?? fallback;
    this.preventDefault = options.preventDefault ?? true;
    if (options.initialGear) gearStore.set(options.initialGear);

    if (!this.target) return;
    this.bind(this.target, 'keydown', this.onKeyDown as EventListener);
    this.bind(this.target, 'keyup', this.onKeyUp as EventListener);
    this.bind(this.target, 'blur', this.onBlur as EventListener);
  }

  /** Currently selected gear (shared store). */
  get currentGear(): GearPosition {
    return gearStore.gear;
  }

  getState(): GameInputState {
    const gear = gearStore.gear;
    const driveAllowed = gear === 'D' || gear === 'R';
    const throttle = driveAllowed && this.hasAny(THROTTLE_KEYS) ? 1 : 0;
    const brake = driveAllowed && this.hasAny(BRAKE_KEYS) ? 1 : 0;

    let steer = 0;
    // VehicleController convention: +1 turns LEFT, -1 turns RIGHT
    // (`heading += yawRate * dt`, forward = (-sin h, -cos h)).
    if (this.hasAny(LEFT_KEYS)) steer += 1; // A / ArrowLeft
    if (this.hasAny(RIGHT_KEYS)) steer -= 1; // D / ArrowRight

    return {
      throttle,
      brake,
      steer: clampNumber(steer, -1, 1),
      reverse: gear === 'R',
      horn: this.hasAny(HORN_KEYS),
      gear,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const binding of this.bindings) {
      binding.target.removeEventListener(binding.type, binding.handler);
    }
    this.bindings.length = 0;
    this.pressed.clear();
  }

  private hasAny(keys: Set<string>): boolean {
    for (const key of keys) {
      if (this.pressed.has(key)) return true;
    }
    return false;
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    const key = normalizeKey(event);
    // Ignore autorepeat for gear changes but keep held keys pressed.
    const isGearKey = key in GEAR_KEYS && !this.pressed.has(key);
    if (isGearKey) {
      const gear = GEAR_KEYS[key];
      if (gear) requestGear(gear, this.speedProvider);
    }
    if (REVERSE_KEYS.has(key) && !this.pressed.has(key)) {
      requestGear(gearStore.gear === 'R' ? 'D' : 'R', this.speedProvider);
    }
    this.pressed.add(key);
    this.syncHorn();
    if (this.preventDefault && this.isGameplayKey(key)) event.preventDefault();
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    const key = normalizeKey(event);
    this.pressed.delete(key);
    this.syncHorn();
  };

  /** Fires the horn callback only when the pressed state changes. */
  private syncHorn(): void {
    const pressed = this.hasAny(HORN_KEYS);
    if (pressed === this.hornSounding) return;
    this.hornSounding = pressed;
    this.hornHandler?.(pressed);
  }

  /** Losing focus must release every key or the car drives itself. */
  private onBlur = (): void => {
    this.pressed.clear();
    this.syncHorn();
  };

  private isGameplayKey(key: string): boolean {
    return (
      THROTTLE_KEYS.has(key) ||
      BRAKE_KEYS.has(key) ||
      LEFT_KEYS.has(key) ||
      RIGHT_KEYS.has(key) ||
      HORN_KEYS.has(key)
    );
  }

  private bind(target: EventTarget, type: string, handler: EventListener): void {
    target.addEventListener(type, handler);
    this.bindings.push({ target, type, handler });
  }
}
