import type { GameInputState, GearPosition, InputAdapter } from './types';
import { clampNumber } from './types';
import { gearStore } from './gearStore';
import { requestGear as requestGearRule } from './gearRules';
import { onLanguageChange, t } from '../i18n';
import {
  TOUCH_MIN_ROTARY_RADIUS,
  WHEEL_CENTER_DETENT_DEG,
  WHEEL_HALF_LOCK_DEG,
  applyCenterDetent,
  clampWheelDeg,
  decayWheelDeg,
  normalizeAngleDelta,
  pointerAngleDeg,
  pointerRadius,
  rotateWheelBy,
  wheelDegToSteer,
} from './steeringModel';

const STYLE_ID = 'park-input-styles';

const INPUT_STYLES = `
/* --- responsive control sizing (task 5) ---------------------------------
   Everything scales from the SHORT side of the viewport (vmin) so the same
   layout works from a 320x568 phone to a 1080x810 tablet:
   - landscape keeps the original arrangement (horn inside the wheel on the
     left, gears -> brake -> gas on the right),
   - portrait renders the same arrangement with smaller controls.
   A hard 44px floor is applied to every touch target. */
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
  --ctl-edge: clamp(8px, 1.6vmin, 16px);
  --ctl-gap: clamp(6px, 1.7vmin, 12px);
  --ctl-wheel: clamp(112px, 38vmin, 190px);
  --ctl-pedal-w: clamp(56px, 14vmin, 84px);
  --ctl-brake-h: clamp(68px, 20vmin, 100px);
  --ctl-gas-h: clamp(88px, 26vmin, 128px);
  --ctl-gear: clamp(44px, 11.5vmin, 54px);
  --ctl-font: clamp(12px, 2.4vmin, 14px);
}
.park-input-btn {
  pointer-events: auto;
  touch-action: none;
  width: var(--ctl-pedal-w);
  height: var(--ctl-brake-h);
  min-width: 44px;
  min-height: 44px;
  border-radius: clamp(14px, 3vmin, 22px);
  border: 1px solid rgba(255, 255, 255, 0.35);
  background: rgba(20, 22, 28, 0.55);
  color: #fff;
  font-size: var(--ctl-font);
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
  height: var(--ctl-gas-h);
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
  left: calc(var(--sai-left) + var(--ctl-edge));
  bottom: calc(var(--sai-bottom) + var(--ctl-edge));
  width: var(--ctl-wheel);
  height: var(--ctl-wheel);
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
  /* Rotation is driven per frame (drag or auto-centre); a CSS transition would
     add lag and fight the centring animation. */
  will-change: transform;
}
.park-input-wheel__rim {
  position: absolute;
  inset: 7%;
  border-radius: 50%;
  border: clamp(6px, 1.5vmin, 9px) solid #e8edf4;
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
  width: 31%;
  height: clamp(6px, 1.5vmin, 9px);
  transform: rotate(180deg) translateX(-1px);
}
.park-input-wheel__spoke--right {
  width: 31%;
  height: clamp(6px, 1.5vmin, 9px);
}
.park-input-wheel__spoke--down {
  width: clamp(6px, 1.5vmin, 9px);
  height: 30%;
  transform: rotate(90deg);
}
/* Horn pad sits in the middle of the wheel, exactly like a real steering wheel. */
.park-input-wheel__horn {
  pointer-events: auto;
  touch-action: none;
  position: absolute;
  left: 50%;
  top: 50%;
  width: 50%;
  height: 50%;
  margin: -25% 0 0 -25%;
  min-width: 48px;
  min-height: 48px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.6);
  background: linear-gradient(160deg, #3d4654, #1b2028);
  color: #fff;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0;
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
  top: 4%;
  width: clamp(3px, 0.9vmin, 4px);
  height: 12%;
  margin-left: calc(clamp(3px, 0.9vmin, 4px) / -2);
  border-radius: 2px;
  background: #ff6b35;
}
.park-input-wheel__hint {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 13%;
  text-align: center;
  font-size: 12px;
  letter-spacing: 0.1em;
  color: rgba(255, 255, 255, 0.5);
  text-transform: uppercase;
  pointer-events: none;
}

/* Right-hand controls: gears, then brake, then gas (left -> right). */
.park-input-right {
  position: absolute;
  right: calc(var(--sai-right) + var(--ctl-edge));
  bottom: calc(var(--sai-bottom) + var(--ctl-edge));
  display: flex;
  align-items: flex-end;
  gap: var(--ctl-gap);
  pointer-events: none;
}
.park-input-gears {
  display: flex;
  flex-direction: column;
  gap: clamp(3px, 0.9vmin, 6px);
  pointer-events: none;
}
.park-input-gear {
  pointer-events: auto;
  touch-action: none;
  width: var(--ctl-gear);
  height: var(--ctl-gear);
  min-width: 44px;
  min-height: 44px;
  border-radius: clamp(9px, 2vmin, 12px);
  border: 1px solid rgba(255, 255, 255, 0.3);
  background: rgba(20, 22, 28, 0.62);
  color: #fff;
  font-size: var(--ctl-font);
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
  gap: var(--ctl-gap);
  pointer-events: none;
}

/* Portrait phones (task 5, secondary layout): same arrangement - wheel at the
   bottom left, gears/brake/gas at the bottom right - just smaller so both
   thumbs reach them and the play area stays visible. */
@media (orientation: portrait) and (max-width: 599px) {
  .park-input-overlay {
    --ctl-edge: clamp(8px, 2.4vw, 14px);
    --ctl-gap: clamp(8px, 2.6vw, 12px);
    --ctl-wheel: clamp(92px, 25.5vw, 132px);
    --ctl-pedal-w: clamp(56px, 14vw, 64px);
    --ctl-brake-h: clamp(60px, 15vw, 84px);
    --ctl-gas-h: clamp(76px, 19vw, 104px);
    --ctl-gear: clamp(44px, 11.2vw, 50px);
  }
  .park-input-wheel__hint { display: none; }
}
/* Very small phones (short side < 360px): keep 44px targets but tighten gaps
   so the wheel and the pedal cluster never touch. */
@media (max-width: 359px) {
  .park-input-overlay { --ctl-gap: 8px; --ctl-edge: 8px; }
  .park-input-wheel { --ctl-wheel: 92px; }
}
/* Wide tablets: cap the overlay so it never dominates the 3D view. */
@media (min-width: 900px) {
  .park-input-overlay {
    --ctl-wheel: clamp(150px, 26vmin, 190px);
    --ctl-pedal-w: clamp(64px, 10vmin, 84px);
  }
}
`;



export interface TouchInputAdapterOptions {
  /** Element that receives the control overlay. Defaults to `document.body`. */
  container?: HTMLElement;
  /** Build the control DOM (true) or bind to existing `[data-input]` nodes. */
  createDom?: boolean;
  /** Horizontal drag distance (px) that equals full steering lock. */
  steerRangePx?: number;
  /** Normalized steering deadzone, 0..1 (center detent). */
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
 * On-screen driving controls: hold pedals, a turnable steering wheel, gear
 * selector and horn. Built with Pointer Events so mouse, touch and pen all work,
 * and guarded by `touch-action: none` + safe-area padding for notched phones.
 *
 * The wheel is dragged by ROTATION (grab the rim and turn it), which is how a
 * real wheel is used and needs far less thumb travel than a sideways swipe.
 * Pointer capture keeps the turn alive when the finger leaves the wheel, and
 * releasing lets the wheel self-centre smoothly.
 */
export class TouchInputAdapter implements InputAdapter {
  readonly id = 'touch';

  private readonly container: HTMLElement | null;
  private readonly steerRangePx: number;
  private readonly centerDetentDeg: number;
  private readonly ownedNodes: HTMLElement[] = [];
  private readonly bindings: Array<{ target: EventTarget; type: string; handler: EventListener }> = [];

  private held: Record<HoldAction, boolean> = { gas: false, brake: false, horn: false };
  /** Pointer ids currently holding each control (multi-touch safe). */
  private holdPointers: Record<HoldAction, Set<number>> = {
    gas: new Set<number>(),
    brake: new Set<number>(),
    horn: new Set<number>(),
  };
  /** Enter/Space activation is tracked separately from pointers. */
  private holdKeys: Record<HoldAction, boolean> = { gas: false, brake: false, horn: false };
  private steerValue = 0;
  /** Wheel rotation in CSS degrees: +270 = full right, -270 = full left. */
  private wheelDeg = 0;
  private steerPointerId: number | null = null;
  /** Last pointer angle (deg) and position while turning the wheel. */
  private steerLastAngle = 0;
  private steerLastX = 0;
  private steerCenterX = 0;
  private steerCenterY = 0;
  private steerRadius = 1;
  /** requestAnimationFrame id for the self-centring animation. */
  private centerRaf: number | null = null;
  private centerLastTs = 0;
  private disposed = false;
  /** Live speed provider used to gate R<->D (null = always allowed). */
  private speedProvider: (() => number) | null = null;
  /** Called when the horn button goes down/up (audio hooks in here). */
  private hornHandler: ((pressed: boolean) => void) | null = null;
  private unsubGear: (() => void) | null = null;
  private unsubLanguage: (() => void) | null = null;

  private steerElement: HTMLElement | null = null;
  private wheelRotor: HTMLElement | null = null;

  constructor(options: TouchInputAdapterOptions = {}) {
    this.steerRangePx = Math.max(24, options.steerRangePx ?? 110);
    // The deadzone is a small center detent on the wheel: without it a finger
    // resting on the rim would jitter the car around straight.
    this.centerDetentDeg = Math.max(
      WHEEL_CENTER_DETENT_DEG,
      clampNumber(options.deadzone ?? 0.08, 0, 0.5) * 60,
    );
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
    this.refreshLabels();
    this.unsubLanguage = onLanguageChange(() => this.refreshLabels());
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

  /** Horn press/release callback (the audio system hooks in here). */
  setHornHandler(handler: ((pressed: boolean) => void) | null): void {
    this.hornHandler = handler;
  }

  /**
   * Gear selection rule (shared with keyboard/programmatic paths):
   * N and P are always available; D<->R needs a stop (toast explains it).
   */
  private requestGear(gear: GearPosition): boolean {
    return requestGearRule(gear, this.speedProvider).changed;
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
    this.unsubLanguage?.();
    this.unsubLanguage = null;
    this.hornHandler?.(false);
    this.hornHandler = null;
    for (const node of this.ownedNodes) node.remove();
    this.ownedNodes.length = 0;
    this.held = { gas: false, brake: false, horn: false };
    this.holdPointers = {
      gas: new Set<number>(),
      brake: new Set<number>(),
      horn: new Set<number>(),
    };
    this.holdKeys = { gas: false, brake: false, horn: false };
    this.stopCentering();
    this.steerValue = 0;
    this.wheelDeg = 0;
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
    wheel.setAttribute('aria-label', t('controls.steerAria'));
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

    rotor.appendChild(this.createElement('div', 'park-input-wheel__marker'));
    wheel.appendChild(rotor);

    // Horn pad: fixed hub in the centre. It does NOT rotate with the rim (real
    // steering-wheel hubs don't), so the label stays readable at full lock
    // (±270°) and pressing it never starts a steering drag.
    const horn = document.createElement('button');
    horn.type = 'button';
    horn.className = 'park-input-wheel__horn';
    horn.setAttribute('data-input', 'horn');
    horn.setAttribute('aria-label', t('controls.hornAria'));
    horn.textContent = t('controls.horn');
    wheel.appendChild(horn);

    const hint = this.createElement('span', 'park-input-wheel__hint');
    hint.textContent = t('controls.dragHint');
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
    button.setAttribute('aria-label', label);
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
      button.setAttribute('aria-label', t('controls.gearAria', { gear }));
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
    pedals.appendChild(this.createButton('brake', t('controls.brake'), 'park-input-btn'));
    pedals.appendChild(this.createButton('gas', t('controls.gas'), 'park-input-btn'));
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
    const pointers = this.holdPointers[action];
    let suppressAssistiveClickUntil = 0;

    const press = (event: Event, pointerId: number | null): void => {
      // Buttons that live inside the wheel (horn) must not start a steer drag.
      event.stopPropagation();
      event.preventDefault();
      if (pointerId !== null) {
        pointers.add(pointerId);
        try {
          node.setPointerCapture(pointerId);
        } catch {
          /* capture is best-effort */
        }
      } else {
        this.holdKeys[action] = true;
      }
      if (this.held[action]) return;
      this.held[action] = true;
      if (action === 'horn') this.hornHandler?.(true);
    };

    const release = (pointerId: number | null): void => {
      if (pointerId !== null) {
        pointers.delete(pointerId);
        try {
          if (node.hasPointerCapture?.(pointerId)) node.releasePointerCapture(pointerId);
        } catch {
          /* already released */
        }
      } else {
        this.holdKeys[action] = false;
      }
      if (pointers.size > 0 || this.holdKeys[action]) return;
      if (!this.held[action]) return;
      this.held[action] = false;
      if (action === 'horn') this.hornHandler?.(false);
    };

    this.bind(node, 'pointerdown', (event) => {
      press(event, (event as PointerEvent).pointerId);
    });
    this.bind(node, 'pointerup', (event) => {
      release((event as PointerEvent).pointerId);
    });
    this.bind(node, 'pointercancel', (event) => {
      release((event as PointerEvent).pointerId);
    });
    // With pointer capture a slide-off still belongs to this control; without
    // capture (old WebViews) leave must release so a control can never stick.
    this.bind(node, 'pointerleave', (event) => {
      const pointerId = (event as PointerEvent).pointerId;
      if (node.hasPointerCapture?.(pointerId)) return;
      release(pointerId);
    });
    this.bind(node, 'lostpointercapture', (event) => {
      release((event as PointerEvent).pointerId);
    });
    // Keyboard/assistive activation still toggles press for one frame.
    this.bind(node, 'keydown', (event) => {
      const key = (event as KeyboardEvent).key;
      if (key !== 'Enter' && key !== ' ') return;
      suppressAssistiveClickUntil = performance.now() + 500;
      press(event, null);
    });
    this.bind(node, 'keyup', (event) => {
      const key = (event as KeyboardEvent).key;
      if (key !== 'Enter' && key !== ' ') return;
      release(null);
      // The browser's synthetic click follows keyup; it must not re-trigger.
      suppressAssistiveClickUntil = performance.now() + 500;
    });
    // Screen readers / programmatic activation may emit only a click
    // (`detail === 0`). A real pointer click is already handled on pointerdown,
    // so ignore those to avoid a double honk.
    this.bind(node, 'click', (event) => {
      const click = event as MouseEvent;
      if (click.detail !== 0) return;
      if (performance.now() < suppressAssistiveClickUntil) return;
      press(event, null);
      release(null);
    });
  }

  private onSteerDown = (event: PointerEvent): void => {
    event.preventDefault();
    const target = event.currentTarget as HTMLElement | null;
    // Grabbing the wheel cancels any running self-centre animation, so the
    // wheel keeps its current angle instead of snapping to straight.
    this.stopCentering();
    this.steerPointerId = event.pointerId;
    this.steerLastX = event.clientX;

    const rect = target?.getBoundingClientRect();
    if (rect && rect.width > 0) {
      this.steerCenterX = rect.left + rect.width / 2;
      this.steerCenterY = rect.top + rect.height / 2;
      this.steerRadius = Math.max(1, rect.width / 2);
    }
    this.steerLastAngle = pointerAngleDeg(
      event.clientX,
      event.clientY,
      this.steerCenterX,
      this.steerCenterY,
    );

    try {
      target?.setPointerCapture?.(event.pointerId);
    } catch {
      /* capture is best-effort */
    }
  };

  private onSteerMove = (event: PointerEvent): void => {
    if (this.steerPointerId === null || event.pointerId !== this.steerPointerId) return;

    const radius = pointerRadius(
      event.clientX,
      event.clientY,
      this.steerCenterX,
      this.steerCenterY,
    );

    if (radius >= this.steerRadius * TOUCH_MIN_ROTARY_RADIUS) {
      // Rotary drag: turning the finger clockwise turns the wheel clockwise
      // (positive CSS degrees = right), which is a right turn.
      const angle = pointerAngleDeg(
        event.clientX,
        event.clientY,
        this.steerCenterX,
        this.steerCenterY,
      );
      this.wheelDeg = rotateWheelBy(this.wheelDeg, normalizeAngleDelta(angle - this.steerLastAngle));
      this.steerLastAngle = angle;
    } else {
      // Very close to the hub the angle is meaningless: fall back to sideways
      // travel so the wheel never jumps wildly. Drag right = turn right.
      const degPerPx = WHEEL_HALF_LOCK_DEG / this.steerRangePx;
      this.wheelDeg = clampWheelDeg(this.wheelDeg + (event.clientX - this.steerLastX) * degPerPx);
      this.steerLastAngle = pointerAngleDeg(
        event.clientX,
        event.clientY,
        this.steerCenterX,
        this.steerCenterY,
      );
    }
    this.steerLastX = event.clientX;
    this.applyWheel();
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
    // Let go: the wheel returns to straight smoothly instead of snapping.
    this.startCentering();
  };

  /**
   * Publishes the wheel angle to the input state + the visible wheel.
   * `steer` is the single value the rest of the game reads; the CSS rotation is
   * the same number in degrees, so the wheel and the tyres stay proportional.
   *
   * The center detent only affects the OUTPUT (a tiny dead zone around
   * straight). It must never be written back into `wheelDeg`: doing that would
   * reset a slow drag every frame and make the wheel feel dead on small moves.
   */
  private applyWheel(): void {
    const rotor = this.wheelRotor;
    const wheel = this.steerElement;

    this.wheelDeg = clampWheelDeg(this.wheelDeg);
    const outputDeg = applyCenterDetent(this.wheelDeg, this.centerDetentDeg);
    this.steerValue = wheelDegToSteer(outputDeg);

    if (rotor) rotor.style.transform = `rotate(${outputDeg.toFixed(1)}deg)`;
    wheel?.setAttribute('aria-valuenow', this.steerValue.toFixed(2));
  }

  /** Smooth, frame-rate independent return to straight. */
  private startCentering(): void {
    if (this.disposed || this.centerRaf !== null) return;
    if (typeof requestAnimationFrame !== 'function') {
      this.wheelDeg = 0;
      this.applyWheel();
      return;
    }
    this.centerLastTs = performance.now();
    const step = (now: number): void => {
      this.centerRaf = null;
      if (this.disposed || this.steerPointerId !== null) return;
      const dt = Math.max(0, (now - this.centerLastTs) / 1000);
      this.centerLastTs = now;
      this.wheelDeg = decayWheelDeg(this.wheelDeg, dt);
      this.applyWheel();
      if (this.wheelDeg !== 0) this.centerRaf = requestAnimationFrame(step);
    };
    this.centerRaf = requestAnimationFrame(step);
  }

  private stopCentering(): void {
    if (this.centerRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.centerRaf);
    }
    this.centerRaf = null;
  }

  /**
   * Re-applies the translated labels (called once at build and on every
   * language change). Gear letters themselves are language-independent.
   */
  private refreshLabels(): void {
    const root = this.ownedNodes[0] ?? this.container;
    if (!root) return;
    root.querySelector<HTMLElement>('[data-input="steer"]')?.setAttribute('aria-label', t('controls.steerAria'));
    const horn = root.querySelector<HTMLElement>('[data-input="horn"]');
    if (horn) {
      horn.setAttribute('aria-label', t('controls.hornAria'));
      horn.textContent = t('controls.horn');
    }
    const hint = root.querySelector<HTMLElement>('.park-input-wheel__hint');
    if (hint) hint.textContent = t('controls.dragHint');
    for (const [action, key] of [
      ['brake', 'controls.brake'],
      ['gas', 'controls.gas'],
    ] as const) {
      const button = root.querySelector<HTMLElement>(`[data-input="${action}"]`);
      if (!button) continue;
      const label = t(key);
      button.textContent = label;
      button.setAttribute('aria-label', label);
    }
    for (const gear of GEARS) {
      root
        .querySelector<HTMLElement>(`[data-input="gear-${gear.toLowerCase()}"]`)
        ?.setAttribute('aria-label', t('controls.gearAria', { gear }));
    }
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
