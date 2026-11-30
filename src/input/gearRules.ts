import type { GearPosition } from './types';
import { gearStore } from './gearStore';
import { t } from '../i18n';

/**
 * Shared gear-change rule used by every input path (touch buttons, keyboard,
 * programmatic calls).
 *
 * - N and P are always selectable (P brakes the car to a stop in physics).
 * - R <-> D needs the car to be (nearly) stationary; otherwise the change is
 *   refused with a short, visible message instead of being silently dropped.
 */

const GEARS: readonly GearPosition[] = ['D', 'R', 'N', 'P'];
/** Speed (in the provider's units) below which a direction swap is allowed. */
export const GEAR_SWAP_SPEED_LIMIT = 1.5;

let toastEl: HTMLElement | null = null;
let toastTimer: number | null = null;

/** Transient on-screen notice (e.g. "Önce dur"). Safe without a DOM. */
export function showGearToast(text: string, ms = 1500): void {
  if (typeof document === 'undefined') return;
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.setAttribute('data-gear-toast', '');
    toastEl.style.cssText =
      'position:fixed;left:50%;top:calc(var(--sai-top) + 104px);' +
      'transform:translateX(-50%);padding:9px 18px;border-radius:999px;' +
      'background:rgba(12,15,19,0.92);color:#ffd9c6;' +
      'border:1px solid rgba(255,107,53,0.65);font:700 13px system-ui,sans-serif;' +
      'pointer-events:none;z-index:130;opacity:0;transition:opacity 0.15s;';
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

export interface GearRequestResult {
  /** True when the store now holds the requested gear. */
  changed: boolean;
  /** Set when the change was refused (`'speed'` = moving too fast). */
  reason?: 'speed' | 'invalid';
}

/**
 * Applies the gear rules and updates the shared store.
 *
 * @param gear          Requested gear.
 * @param speedProvider Live speed magnitude; omit to allow any change.
 */
export function requestGear(
  gear: GearPosition,
  speedProvider?: (() => number) | null,
): GearRequestResult {
  if (!GEARS.includes(gear)) return { changed: false, reason: 'invalid' };
  const current = gearStore.gear;
  if (gear === current) return { changed: true };

  const swapDirection = (current === 'D' && gear === 'R') || (current === 'R' && gear === 'D');
  if (swapDirection && speedProvider) {
    const speed = Math.abs(speedProvider());
    if (speed > GEAR_SWAP_SPEED_LIMIT) {
      showGearToast(t('controls.gearStopToast'));
      return { changed: false, reason: 'speed' };
    }
  }

  gearStore.set(gear);
  return { changed: true };
}
