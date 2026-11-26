import type { GameInputState, GearPosition, InputAdapter } from './types';
import { clampNumber } from './types';
import { gearStore } from './gearStore';

const STYLE_ID = 'park-input-styles';

const INPUT_STYLES = `
.park-input-overlay {
  position: absolute;
  inset: 0;
  z-index: 40;
  pointer-events: none;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  font-family: system-ui, -apple-system, sans-serif;
}
.park-input-btn {
  pointer-events: auto;
  touch-action: none;
  width: 78px;
  height: 88px;
  border-radius: 22px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  background: rgba(20, 22, 28, 0.55);
  color: #fff;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.04em;
  display: flex;
  align-items: center;
  justify-content: center;
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  -webkit-tap-highlight-color: transparent;
}
.park-input-btn[data-input="gas"] {
  height: 108px;
  background: rgba(21, 92, 58, 0.66);
  border-color: rgba(52, 211, 153, 0.65);
}
.park-input-btn[data-input="gas"]:active { background: rgba(34, 197, 94, 0.9); }
.park-input-btn[data-input="brake"] {
  background: rgba(108, 32, 36, 0.66);
  border-color: rgba(248, 113, 113, 0.65);
}
.park-input-btn[data-input="brake"]:active { background: rgba(239, 68, 68, 0.9); }

/* --- steering wheel (bottom left) --------------------------------------- */
.park-input-wheel {
  pointer-events: auto;
  touch-action: none;
  position: absolute;
  left: calc(env(safe-area-inset-left, 0px) + 14px);
  bottom: calc(env(safe-area-inset-bottom, 0px) + 14px);
  width: 148px;
  height: 148px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: radial-gradient(circle at 50% 45%, rgba(38, 44, 54, 0.86), rgba(12, 15, 19, 0.92));
  border: 2px solid rgba(255, 255, 255, 0.5);
  box-shadow:
    0 6px 18px rgba(0, 0, 0, 0.55),
    inset 0 0 18px rgba(0, 0, 0, 0.6);
  -webkit-tap-highlight-color: transparent;
}
.park-input-wheel__rotor {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  transition: transform 60ms linear;
}
.park-input-wheel__rim {
  position: absolute;
  inset: 10px;
  border-radius: 50%;
  border: 9px solid #e8edf4;
  box-shadow: inset 0 0 10px rgba(0, 0, 0, 0.45);
}
.park-input-wheel__spoke {
  position: absolute;
  background: #e8edf4;
  border-radius: 3px;
  left: 50%;
  top: 50%;
  transform-origin: 0 0;
}
.park-input-wheel__spoke--left {
  width: 46px;
  height: 9px;
  transform: rotate(180deg) translateX(-1px);
}
.park-input-wheel__spoke--right {
  width: 46px;
  height: 9px;
}
.park-input-wheel__spoke--down {
  width: 9px;
  height: 44px;
  transform: rotate(90deg);
}
/* Horn pad sits in the middle of the wheel, exactly like a real steering wheel. */
.park-input-wheel__horn {
  pointer-events: auto;
  touch-action: none;
  position: absolute;
  left: 50%;
  top: 50%;
  width: 58px;
  height: 58px;
  margin: -29px 0 0 -29px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.6);
  background: linear-gradient(160deg, #3d4654, #1b2028);
  color: #fff;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.08em;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
  -webkit-tap-highlight-color: transparent;
}
.park-input-wheel__horn:active {
  background: #ff6b35;
  color: #14171c;
  border-color: #ffd0b8;
}
.park-input-wheel__marker {
  position: absolute;
  left: 50%;
  top: 6px;
  width: 4px;
  height: 18px;
  margin-left: -2px;
  border-radius: 2px;
  background: #ff6b35;
}
.park-input-wheel__hint {
  position: absolute;
  bottom: -18px;
  left: 0;
  right: 0;
  text-align: center;
  font-size: 10px;
  letter-spacing: 0.12em;
  color: rgba(255, 255, 255, 0.55);
  text-transform: uppercase;
}

/* Right-hand controls: gears, then brake, then gas (left -> right). */
.park-input-right {
  position: absolute;
  right: calc(env(safe-area-inset-right, 0px) + 14px);
  bottom: calc(env(safe-area-inset-bottom, 0px) + 14px);
  display: flex;
  align-items: flex-end;
  gap: 12px;
  pointer-events: none;
}
.park-input-gears {
  display: flex;
  flex-direction: column;
  gap: 6px;
  pointer-events: none;
}
.park-input-gear {
  pointer-events: auto;
  touch-action: none;
  width: 46px;
  height: 42px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  background: rgba(20, 22, 28, 0.62);
  color: #fff;
  font-size: 14px;
  font-weight: 700;
  -webkit-tap-highlight-color: transparent;
}
.park-input-gear[aria-pressed="true"] {
  background: rgba(59, 130, 246, 0.9);
  border-color: #bfdbfe;
}
.park-input-pedals {
  display: flex;
  align-items: flex-end;
  gap: 12px;
  pointer-events: none;
}

@media (max-width: 520px) {
  .park-input-wheel { width: 112px; height: 112px; }
  .park-input-wheel__rim { inset: 7px; border-width: 6px; }
  .park-input-wheel__horn { width: 46px; height: 46px; margin: -23px 0 0 -23px; font-size: 8px; }
  .park-input-wheel__spoke--left,
  .park-input-wheel__spoke--right { width: 34px; height: 7px; }
  .park-input-wheel__spoke--down { width: 7px; height: 32px; }
  .park-input-wheel__hint { bottom: -15px; font-size: 9px; }
  .park-input-btn { width: 54px; height: 62px; font-size: 11px; border-radius: 14px; }
  .park-input-btn[data-input="gas"] { height: 78px; }
  .park-input-gear { width: 34px; height: 31px; font-size: 11px; border-radius: 9px; }
  .park-input-right { gap: 6px; right: calc(env(safe-area-inset-right, 0px) + 10px); }
  .park-input-pedals { gap: 6px; }
  .park-input-gears { gap: 4px; }
  .park-input-wheel { left: calc(env(safe-area-inset-left, 0px) + 10px); }
}
`;


export interface TouchInputAdapterOptions {
  /** Element that receives the control overlay. Defaults to `document.body`. */
  container?: HTMLElement;
  /** Build the control DOM (true) or bind to existing `[data-input]` nodes. */
  createDom?: boolean;
  /** Horizontal drag distance (px) that equals full steering lock. */
  steerRangePx?: number;
  /** Normalized steering deadzone, 0..1. */
  deadzone?: number;
  /** Initial gear. */
  gear?: GearPosition;
}

type HoldAction = 'gas' | 'brake' | 'horn';
const GEARS: readonly GearPosition[] = ['D', 'R', 'N', 'P'];

let toastEl: HTMLElement | null = null;
let toastTimer: number | null = null;

/** Small transient notice (e.g. "Önce dur" when swapping gear while moving). */
function showToast(text: string, ms = 1400): void {
  if (typeof document === 'undefined') return;
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.setAttribute('data-gear-toast', '');
    toastEl.style.cssText =
      'position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 96px);transform:translateX(-50%);' +
      'padding:8px 16px;border-radius:999px;background:rgba(12,15,19,0.9);color:#ffd9c6;' +
      'border:1px solid rgba(255,107,53,0.6);font:700 13px system-ui,sans-serif;' +
      'pointer-events:none;z-index:120;opacity:0;transition:opacity 0.15s;';
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = text;
  toastEl.style.opacity = '1';
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastTimer = null;
    if (toastEl) toastEl.style.opacity = '0';
  }, ms);
}

function injectStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = INPUT_STYLES;
  document.head.appendChild(style);
}

/**
 * On-screen driving controls: hold pedals, drag-to-steer zone, gear selector
 * and horn. Built with Pointer Events so mouse, touch and pen all work, and
 * guarded by `touch-action: none` + safe-area padding for notched phones.
 *
 * Pointer capture is used on the steering zone so a finger that slides off the
 * zone keeps controlling the wheel until release.
 */
export class TouchInputAdapter implements InputAdapter {
  readonly id = 'touch';

  private readonly container: HTMLElement | null;
  private readonly steerRangePx: number;
  private readonly deadzone: number;
  private readonly ownedNodes: HTMLElement[] = [];
  private readonly bindings: Array<{ target: EventTarget; type: string; handler: EventListener }> = [];

  private held: Record<HoldAction, boolean> = { gas: false, brake: false, horn: false };
  private steerValue = 0;
  private steerPointerId: number | null = null;
  private steerStartX = 0;
  private disposed = false;
  /** Live speed provider used to gate R<->D (null = always allowed). */
  private speedProvider: (() => number) | null = null;
  private unsubGear: (() => void) | null = null;

  private steerElement: HTMLElement | null = null;
  private wheelRotor: HTMLElement | null = null;

  constructor(options: TouchInputAdapterOptions = {}) {
    this.steerRangePx = Math.max(24, options.steerRangePx ?? 110);
    this.deadzone = clampNumber(options.deadzone ?? 0.08, 0, 0.9);
    if (options.gear) gearStore.set(options.gear);

    const doc = typeof document !== 'undefined' ? document : null;
    this.container = options.container ?? doc?.body ?? null;
    if (!this.container) {
      this.container = null;
      return;
    }

    injectStyles();
    if (options.createDom !== false) {
      this.buildDom(this.container);
    } else {
      this.bindExisting(this.container);
    }
  }

  /** Currently selected gear (shared store). */
  get currentGear(): GearPosition {
    return gearStore.gear;
  }

  /** Programmatic gear change (keyboard/menu also route through here). */
  setGear(gear: GearPosition): void {
    this.requestGear(gear);
  }

  /** Speed source for the R<->D rule (`km/h`-like, 0 = stopped). */
  setSpeedProvider(provider: (() => number) | null): void {
    this.speedProvider = provider;
  }

  /**
   * Gear selection rule: P and N are always available; D<->R needs a stop
   * (a toast explains the refusal instead of silently swallowing the tap).
   */
  private requestGear(gear: GearPosition): boolean {
    if (!GEARS.includes(gear)) return false;
    const current = gearStore.gear;
    if (gear === current) return true;
    const swapDirection = (current === 'D' && gear === 'R') || (current === 'R' && gear === 'D');
    if (swapDirection) {
      const speed = Math.abs(this.speedProvider?.() ?? 0);
      if (speed > 1.5) {
        showToast('Önce dur');
        return false;
      }
    }
    gearStore.set(gear);
    return true;
  }

  getState(): GameInputState {
    const gear = gearStore.gear;
    const driveAllowed = gear === 'D' || gear === 'R';
    return {
      throttle: driveAllowed && this.held.gas ? 1 : 0,
      brake: driveAllowed && this.held.brake ? 1 : 0,
      steer: clampNumber(this.steerValue, -1, 1),
      reverse: gear === 'R',
      horn: this.held.horn,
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
    this.unsubGear?.();
    this.unsubGear = null;
    for (const node of this.ownedNodes) node.remove();
    this.ownedNodes.length = 0;
    this.held = { gas: false, brake: false, horn: false };
    this.steerValue = 0;
    this.steerPointerId = null;
    this.steerElement = null;
    this.wheelRotor = null;
  }

  // --- DOM -----------------------------------------------------------------

  private buildDom(container: HTMLElement): void {
    const overlay = this.createElement('div', 'park-input-overlay');
    overlay.setAttribute('data-input-overlay', 'touch');

    const steer = this.buildWheel();
    overlay.appendChild(steer);
    overlay.appendChild(this.createRightControls());

    container.appendChild(overlay);
    this.ownedNodes.push(overlay);

    this.steerElement = steer;
    this.bindDom();
  }

  /** Visible steering wheel; dragging it turns the car. */
  private buildWheel(): HTMLElement {
    const wheel = this.createElement('div', 'park-input-wheel');
    wheel.setAttribute('data-input', 'steer');
    wheel.setAttribute('role', 'slider');
    wheel.setAttribute('aria-label', 'Direksiyon');
    wheel.setAttribute('aria-valuemin', '-1');
    wheel.setAttribute('aria-valuemax', '1');
    wheel.setAttribute('aria-valuenow', '0');

    const rotor = this.createElement('div', 'park-input-wheel__rotor');
    rotor.appendChild(this.createElement('div', 'park-input-wheel__rim'));

    for (const spoke of ['left', 'right', 'down'] as const) {
      const element = this.createElement(
        'div',
        `park-input-wheel__spoke park-input-wheel__spoke--${spoke}`,
      );
      rotor.appendChild(element);
    }

    // Horn pad: centre of the wheel, rotates with the rim (button, so it can
    // be pressed without starting a steering drag).
    const horn = document.createElement('button');
    horn.type = 'button';
    horn.className = 'park-input-wheel__horn';
    horn.setAttribute('data-input', 'horn');
    horn.setAttribute('aria-label', 'Korna');
    horn.textContent = 'KORNA';
    rotor.appendChild(horn);

    rotor.appendChild(this.createElement('div', 'park-input-wheel__marker'));
    wheel.appendChild(rotor);

    const hint = this.createElement('span', 'park-input-wheel__hint');
    hint.textContent = 'sürükle';
    wheel.appendChild(hint);

    this.wheelRotor = rotor;
    return wheel;
  }

  private bindExisting(container: HTMLElement): void {
    this.steerElement = container.querySelector<HTMLElement>('[data-input="steer"]');
    this.bindDom();
  }

  private createElement(tag: string, className: string): HTMLElement {
    const element = document.createElement(tag);
    element.className = className;
    return element;
  }

  private createButton(action: string, label: string, className: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.setAttribute('data-input', action);
    button.setAttribute('aria-label', action);
    button.textContent = label;
    return button;
  }

  private createGearGroup(): HTMLElement {
    const group = this.createElement('div', 'park-input-gears');
    for (const gear of GEARS) {
      const button = this.createElement('button', 'park-input-gear') as HTMLButtonElement;
      button.type = 'button';
      button.setAttribute('data-input', `gear-${gear.toLowerCase()}`);
      button.setAttribute('data-gear', gear);
      button.setAttribute('aria-label', `gear ${gear}`);
      button.setAttribute('aria-pressed', gear === gearStore.gear ? 'true' : 'false');
      button.textContent = gear;
      group.appendChild(button);
    }
    return group;
  }

  /** Right-hand controls in reading order: gears, brake, gas. */
  private createRightControls(): HTMLElement {
    const right = this.createElement('div', 'park-input-right');
    right.appendChild(this.createGearGroup());

    const pedals = this.createElement('div', 'park-input-pedals');
    pedals.appendChild(this.createButton('brake', 'FREN', 'park-input-btn'));
    pedals.appendChild(this.createButton('gas', 'GAZ', 'park-input-btn'));
    right.appendChild(pedals);
    return right;
  }

  // --- events --------------------------------------------------------------

  private bindDom(): void {
    const root = this.ownedNodes[0] ?? this.container;
    if (!root) return;

    this.bindHold(root, 'gas');
    this.bindHold(root, 'brake');
    this.bindHold(root, 'horn');

    // Gear buttons fire on pointerdown (works with a second finger while the
    // wheel/gas is held) and use pointer capture so a slide-off still counts.
    for (const gear of GEARS) {
      const node = root.querySelector<HTMLElement>(`[data-input="gear-${gear.toLowerCase()}"]`);
      if (!node) continue;
      this.bind(node, 'pointerdown', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const pointer = event as PointerEvent;
        if (typeof pointer.pointerId === 'number') {
          try {
            node.setPointerCapture(pointer.pointerId);
          } catch {
            /* capture is best-effort */
          }
        }
        this.requestGear(gear);
      });
      // Keyboard/assistive activation (Enter/Space) still selects the gear.
      this.bind(node, 'keydown', (event) => {
        const key = (event as KeyboardEvent).key;
        if (key === 'Enter' || key === ' ') {
          event.preventDefault();
          this.requestGear(gear);
        }
      });
    }

    // Keep every gear badge in sync with the single shared gear state.
    this.unsubGear?.();
    this.unsubGear = gearStore.subscribe(() => this.syncGearButtons(root));
    this.syncGearButtons(root);

    const steer = this.steerElement;
    if (steer) {
      this.bind(steer, 'pointerdown', this.onSteerDown as EventListener);
      this.bind(steer, 'pointermove', this.onSteerMove as EventListener);
      this.bind(steer, 'pointerup', this.onSteerEnd as EventListener);
      this.bind(steer, 'pointercancel', this.onSteerEnd as EventListener);
      this.bind(steer, 'lostpointercapture', this.onSteerEnd as EventListener);
    }
  }

  private bindHold(root: HTMLElement, action: HoldAction): void {
    const node = root.querySelector<HTMLElement>(`[data-input="${action}"]`);
    if (!node) return;

    const press = (event: Event): void => {
      // Buttons that live inside the wheel (horn) must not start a steer drag.
      event.stopPropagation();
      event.preventDefault();
      this.held[action] = true;
      const pointer = event as PointerEvent;
      if (typeof pointer.pointerId === 'number') {
        try {
          node.setPointerCapture(pointer.pointerId);
        } catch {
          /* capture is best-effort */
        }
      }
    };
    const release = (): void => {
      this.held[action] = false;
    };

    this.bind(node, 'pointerdown', press);
    this.bind(node, 'pointerup', release);
    this.bind(node, 'pointercancel', release);
    this.bind(node, 'pointerleave', release);
    this.bind(node, 'lostpointercapture', release);
    // Keyboard/assistive activation still toggles press for one frame.
    this.bind(node, 'keydown', (event) => {
      const key = (event as KeyboardEvent).key;
      if (key === 'Enter' || key === ' ') press(event);
    });
    this.bind(node, 'keyup', (event) => {
      const key = (event as KeyboardEvent).key;
      if (key === 'Enter' || key === ' ') release();
    });
  }

  private onSteerDown = (event: PointerEvent): void => {
    event.preventDefault();
    const target = event.currentTarget as HTMLElement | null;
    this.steerPointerId = event.pointerId;
    this.steerStartX = event.clientX;
    this.steerValue = 0;
    try {
      target?.setPointerCapture?.(event.pointerId);
    } catch {
      /* capture is best-effort */
    }
  };

  private onSteerMove = (event: PointerEvent): void => {
    if (this.steerPointerId === null || event.pointerId !== this.steerPointerId) return;
    // Drag right = turn right. Negated because VehicleController uses
    // +1 = left, -1 = right (`heading += yawRate * dt`).
    const raw = -(event.clientX - this.steerStartX) / this.steerRangePx;
    this.steerValue = Math.abs(raw) < this.deadzone ? 0 : clampNumber(raw, -1, 1);
    this.syncWheel();
  };

  private onSteerEnd = (event: PointerEvent): void => {
    if (this.steerPointerId !== null && event.pointerId !== this.steerPointerId) return;
    const target = event.currentTarget as HTMLElement | null;
    if (this.steerPointerId !== null) {
      try {
        target?.releasePointerCapture?.(this.steerPointerId);
      } catch {
        /* already released */
      }
    }
    this.steerPointerId = null;
    this.steerValue = 0;
    this.syncWheel();
  };

  /** Rotates the visible wheel (max 135°) to match the current steer value. */
  private syncWheel(): void {
    const rotor = this.wheelRotor;
    const wheel = this.steerElement;
    if (!rotor) return;

    // steer +1 = left = counter-clockwise = negative CSS rotation.
    const degrees = -this.steerValue * 135;
    rotor.style.transform = `rotate(${degrees.toFixed(1)}deg)`;
    wheel?.setAttribute('aria-valuenow', this.steerValue.toFixed(2));
  }

  private syncGearButtons(root: HTMLElement): void {
    const current = gearStore.gear;
    for (const gear of GEARS) {
      const node = root.querySelector<HTMLElement>(`[data-input="gear-${gear.toLowerCase()}"]`);
      node?.setAttribute('aria-pressed', gear === current ? 'true' : 'false');
    }
  }

  private bind(
    target: EventTarget,
    type: string,
    handler: EventListener,
  ): void {
    target.addEventListener(type, handler, { passive: false });
    this.bindings.push({ target, type, handler });
  }
}
