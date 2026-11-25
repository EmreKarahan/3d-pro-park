import type { GameInputState, GearPosition, InputAdapter } from './types';
import { clampNumber } from './types';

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
  padding:
    calc(env(safe-area-inset-top, 0px) + 12px)
    calc(env(safe-area-inset-right, 0px) + 12px)
    calc(env(safe-area-inset-bottom, 0px) + 12px)
    calc(env(safe-area-inset-left, 0px) + 12px);
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  font-family: system-ui, -apple-system, sans-serif;
}
.park-input-cluster {
  display: flex;
  gap: 10px;
  align-items: flex-end;
  pointer-events: none;
}
.park-input-btn {
  pointer-events: auto;
  touch-action: none;
  min-width: 64px;
  min-height: 64px;
  border-radius: 18px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  background: rgba(20, 22, 28, 0.55);
  color: #fff;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.02em;
  display: flex;
  align-items: center;
  justify-content: center;
  backdrop-filter: blur(6px);
  -webkit-tap-highlight-color: transparent;
}
.park-input-btn:active { background: rgba(255, 107, 53, 0.75); }
.park-input-btn[data-input="horn"] { min-width: 56px; min-height: 56px; border-radius: 50%; }
.park-input-gears { display: flex; gap: 6px; pointer-events: none; }
.park-input-gear {
  pointer-events: auto;
  touch-action: none;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  background: rgba(20, 22, 28, 0.55);
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  -webkit-tap-highlight-color: transparent;
}
.park-input-gear[aria-pressed="true"] {
  background: rgba(255, 107, 53, 0.9);
  border-color: #ff6b35;
}
.park-input-steer {
  pointer-events: auto;
  touch-action: none;
  position: absolute;
  left: calc(env(safe-area-inset-left, 0px) + 8px);
  right: calc(env(safe-area-inset-right, 0px) + 8px);
  bottom: calc(env(safe-area-inset-bottom, 0px) + 100px);
  height: 120px;
  border-radius: 24px;
  border: 1px dashed rgba(255, 255, 255, 0.18);
  background: linear-gradient(90deg, rgba(255, 255, 255, 0.03), rgba(255, 255, 255, 0.08));
}
.park-input-steer-label {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: rgba(255, 255, 255, 0.35);
  font-size: 12px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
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

  private gear: GearPosition;
  private held: Record<HoldAction, boolean> = { gas: false, brake: false, horn: false };
  private steerValue = 0;
  private steerPointerId: number | null = null;
  private steerStartX = 0;
  private disposed = false;

  private steerElement: HTMLElement | null = null;

  constructor(options: TouchInputAdapterOptions = {}) {
    this.steerRangePx = Math.max(24, options.steerRangePx ?? 110);
    this.deadzone = clampNumber(options.deadzone ?? 0.08, 0, 0.9);
    this.gear = options.gear ?? 'D';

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

  /** Currently selected gear. */
  get currentGear(): GearPosition {
    return this.gear;
  }

  /** Programmatic gear change (also used by keyboard adapter later). */
  setGear(gear: GearPosition): void {
    if (!GEARS.includes(gear)) return;
    this.gear = gear;
  }

  getState(): GameInputState {
    const driveAllowed = this.gear === 'D' || this.gear === 'R';
    return {
      throttle: driveAllowed && this.held.gas ? 1 : 0,
      brake: driveAllowed && this.held.brake ? 1 : 0,
      steer: clampNumber(this.steerValue, -1, 1),
      reverse: this.gear === 'R',
      horn: this.held.horn,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const binding of this.bindings) {
      binding.target.removeEventListener(binding.type, binding.handler);
    }
    this.bindings.length = 0;
    for (const node of this.ownedNodes) node.remove();
    this.ownedNodes.length = 0;
    this.held = { gas: false, brake: false, horn: false };
    this.steerValue = 0;
    this.steerPointerId = null;
    this.steerElement = null;
  }

  // --- DOM -----------------------------------------------------------------

  private buildDom(container: HTMLElement): void {
    const overlay = this.createElement('div', 'park-input-overlay');
    overlay.setAttribute('data-input-overlay', 'touch');

    const steer = this.createElement('div', 'park-input-steer');
    steer.setAttribute('data-input', 'steer');
    const steerLabel = this.createElement('span', 'park-input-steer-label');
    steerLabel.textContent = 'steer';
    steer.appendChild(steerLabel);
    overlay.appendChild(steer);

    const leftCluster = this.createElement('div', 'park-input-cluster');
    leftCluster.appendChild(this.createGearGroup());

    const rightCluster = this.createElement('div', 'park-input-cluster');
    rightCluster.appendChild(this.createButton('horn', 'HORN', 'park-input-btn'));
    rightCluster.appendChild(this.createButton('brake', 'BRAKE', 'park-input-btn'));
    rightCluster.appendChild(this.createButton('gas', 'GAS', 'park-input-btn'));

    overlay.appendChild(leftCluster);
    overlay.appendChild(rightCluster);
    container.appendChild(overlay);
    this.ownedNodes.push(overlay);

    this.steerElement = steer;
    this.bindDom();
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
      button.setAttribute('aria-pressed', gear === this.gear ? 'true' : 'false');
      button.textContent = gear;
      group.appendChild(button);
    }
    return group;
  }

  // --- events --------------------------------------------------------------

  private bindDom(): void {
    const root = this.ownedNodes[0] ?? this.container;
    if (!root) return;

    this.bindHold(root, 'gas');
    this.bindHold(root, 'brake');
    this.bindHold(root, 'horn');

    for (const gear of GEARS) {
      const node = root.querySelector<HTMLElement>(`[data-input="gear-${gear.toLowerCase()}"]`);
      if (node) {
        this.bind(node, 'click', (event) => {
          event.preventDefault();
          this.setGear(gear);
          this.syncGearButtons(root);
        });
      }
    }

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
  };

  private syncGearButtons(root: HTMLElement): void {
    for (const gear of GEARS) {
      const node = root.querySelector<HTMLElement>(`[data-input="gear-${gear.toLowerCase()}"]`);
      node?.setAttribute('aria-pressed', gear === this.gear ? 'true' : 'false');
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
