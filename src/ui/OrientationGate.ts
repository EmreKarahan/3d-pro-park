import type { GameEngine } from '../core/GameEngine';
import { onLanguageChange, t } from '../i18n';

/**
 * Orientation management (task 4).
 *
 * - Portrait phones get a full-screen "rotate the device" overlay; the game
 *   loop is paused while it is up and resumes when the device turns sideways.
 * - "Yine de dikey oyna" dismisses the overlay and lets the portrait layout
 *   (task 5) be played; the choice is remembered for the session.
 * - Large screens (shortest side >= 600px: tablets, desktops) never see it.
 * - On browsers that support it, the screen orientation is locked to
 *   landscape on the first user gesture / fullscreen request. iOS Safari does
 *   not support it; failures are ignored silently.
 */

const STYLE_ID = 'park-orientation-styles';
const OVERLAY_ID = 'park-orientation-gate';
/** Shortest side (px) from which the device counts as a tablet/desktop. */
export const LARGE_SCREEN_SHORT_SIDE = 600;
const SESSION_KEY = '3d-pro-park:portrait-ok';

const STYLES = `
.park-rotate-gate {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: clamp(14px, 3.5vmin, 26px);
  padding: max(24px, calc(var(--sai-top) + 18px)) 24px max(24px, calc(var(--sai-bottom) + 18px));
  background: radial-gradient(circle at 50% 35%, #17212c, #070a0e 72%);
  color: #e9eff7;
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  text-align: center;
  touch-action: none;
  overscroll-behavior: none;
}
.park-rotate-gate[hidden] { display: none; }
.park-rotate-gate__icon {
  width: clamp(84px, 26vmin, 150px);
  height: auto;
  color: #ff7d47;
  animation: park-rotate-tilt 2.4s ease-in-out infinite;
}
@keyframes park-rotate-tilt {
  0%, 45% { transform: rotate(0deg); }
  65%, 100% { transform: rotate(-90deg); }
}
.park-rotate-gate__title {
  margin: 0;
  font-size: clamp(18px, 4.6vmin, 26px);
  font-weight: 800;
  letter-spacing: 0.01em;
}
.park-rotate-gate__text {
  margin: 0;
  max-width: 34ch;
  font-size: clamp(12px, 3.2vmin, 15px);
  line-height: 1.5;
  color: #a9b8c8;
}
.park-rotate-gate__button {
  min-height: 48px;
  padding: 12px 24px;
  border-radius: 13px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  background: rgba(255, 255, 255, 0.08);
  color: #e9eff7;
  font: 700 14px system-ui, -apple-system, 'Segoe UI', sans-serif;
  cursor: pointer;
  touch-action: manipulation;
}
.park-rotate-gate__button:active { transform: scale(0.98); }
@media (prefers-reduced-motion: reduce) {
  .park-rotate-gate__icon { animation: none; }
}
`;

export interface OrientationGateOptions {
  /** Pauses / resumes the game while the overlay is up. */
  engine: Pick<GameEngine, 'stop' | 'start' | 'isDisposed'>;
}

/** True when the viewport is currently portrait. */
export function isPortrait(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia) return window.matchMedia('(orientation: portrait)').matches;
  return window.innerHeight > window.innerWidth;
}

/** True on tablet/desktop-class screens (shortest side >= 600px). */
export function isLargeScreen(viewport = { w: 0, h: 0 }): boolean {
  const w = viewport.w || (typeof window !== 'undefined' ? window.innerWidth : 0);
  const h = viewport.h || (typeof window !== 'undefined' ? window.innerHeight : 0);
  return Math.min(w, h) >= LARGE_SCREEN_SHORT_SIDE;
}

function readSessionFlag(): boolean {
  try {
    return window.sessionStorage.getItem(SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSessionFlag(value: boolean): void {
  try {
    window.sessionStorage.setItem(SESSION_KEY, value ? '1' : '0');
  } catch {
    /* private mode / storage disabled: the choice just does not persist */
  }
}

/** Best-effort landscape lock (Android Chrome). iOS rejects it. */
export async function tryLockLandscape(): Promise<boolean> {
  if (typeof screen === 'undefined') return false;
  const orientation = screen.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
  if (!orientation || typeof orientation.lock !== 'function') return false;
  try {
    await orientation.lock('landscape');
    return true;
  } catch {
    return false;
  }
}

/**
 * The portrait gate. Returns a small controller:
 * `dispose()`, `refresh()` (call on resize) and `isBlocking()`.
 */
export class OrientationGate {
  private readonly engine: OrientationGateOptions['engine'];
  private overlay: HTMLElement | null = null;
  private visible = false;
  private allowPortrait = false;
  private paused = false;
  private readonly disposers: Array<() => void> = [];

  constructor(options: OrientationGateOptions) {
    this.engine = options.engine;
    this.allowPortrait = readSessionFlag();
    this.mount();
    this.bind();
    this.refresh();
  }

  get isBlocking(): boolean {
    return this.visible;
  }

  /** Shows/hides the overlay for the current viewport + orientation. */
  refresh(): void {
    if (typeof window === 'undefined') return;
    const portrait = isPortrait();
    const large = isLargeScreen({ w: window.innerWidth, h: window.innerHeight });
    const shouldShow = portrait && !large && !this.allowPortrait;
    this.setVisible(shouldShow);
  }

  dispose(): void {
    for (const dispose of this.disposers) dispose();
    this.disposers.length = 0;
    this.overlay?.remove();
    this.overlay = null;
    this.setPaused(false);
  }

  // --- internals -----------------------------------------------------------

  private mount(): void {
    if (typeof document === 'undefined') return;
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = STYLES;
      document.head.appendChild(style);
    }

    const overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.className = 'park-rotate-gate';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', t('orientation.title'));

    // Phone rotating to landscape (own artwork, no external assets).
    overlay.innerHTML = `
      <svg class="park-rotate-gate__icon" viewBox="0 0 96 96" aria-hidden="true" fill="none"
           stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
        <rect x="30" y="8" width="36" height="62" rx="7" />
        <line x1="42" y1="16" x2="54" y2="16" />
        <circle cx="48" cy="62" r="2.5" fill="currentColor" stroke="none" />
        <path d="M76 46a28 28 0 0 0-8-19" />
        <path d="M68 20v10h10" />
      </svg>
      <h2 class="park-rotate-gate__title"></h2>
      <p class="park-rotate-gate__text"></p>
      <button type="button" class="park-rotate-gate__button" data-orientation-allow></button>
    `;

    const titleEl = overlay.querySelector<HTMLElement>('.park-rotate-gate__title');
    const textEl = overlay.querySelector<HTMLElement>('.park-rotate-gate__text');
    const allow = overlay.querySelector<HTMLButtonElement>('[data-orientation-allow]');
    const refreshLabels = (): void => {
      if (titleEl) titleEl.textContent = t('orientation.title');
      if (textEl) textEl.textContent = t('orientation.text');
      if (allow) allow.textContent = t('orientation.allowPortrait');
      overlay.setAttribute('aria-label', t('orientation.title'));
    };
    refreshLabels();
    this.disposers.push(onLanguageChange(refreshLabels));
    allow?.addEventListener('click', () => {
      this.allowPortrait = true;
      writeSessionFlag(true);
      this.refresh();
    });

    document.body.appendChild(overlay);
    this.overlay = overlay;
  }

  private bind(): void {
    if (typeof window === 'undefined') return;
    const onResize = () => this.refresh();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    this.disposers.push(() => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    });

    // Try the landscape lock on the first real interaction / fullscreen ask.
    const attemptLock = () => {
      void tryLockLandscape();
    };
    const onPointer = () => attemptLock();
    const onFullscreen = () => {
      if (document.fullscreenElement) attemptLock();
    };
    window.addEventListener('pointerdown', onPointer, { once: true, passive: true });
    document.addEventListener('fullscreenchange', onFullscreen);
    this.disposers.push(() => {
      window.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('fullscreenchange', onFullscreen);
    });
  }

  private setVisible(show: boolean): void {
    if (show === this.visible) return;
    this.visible = show;
    if (this.overlay) this.overlay.hidden = !show;
    this.setPaused(show);
  }

  private setPaused(pause: boolean): void {
    if (pause === this.paused) return;
    this.paused = pause;
    if (!this.engine.isDisposed) {
      if (pause) this.engine.stop();
      else this.engine.start();
    }
  }
}
