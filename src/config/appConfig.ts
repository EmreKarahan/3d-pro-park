/**
 * Global, read-only app configuration.
 * Pure data: no DOM, no Three.js, no storage access.
 */

/** Safe-area fallback values in CSS pixels, used when env() insets are unavailable. */
export interface SafeAreaDefaults {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface AppConfig {
  /**
   * Scales world/vehicle motion relative to the reference prototype feel.
   * 0.28 = calmer, mobile-friendly motion.
   */
  readonly WORLD_SPEED_SCALE: number;
  /** Below this measured FPS the renderer should degrade quality before anything else. */
  readonly MIN_TARGET_FPS: number;
  /** Upper clamp for devicePixelRatio (mobile GPU heat / fill-rate control). */
  readonly MAX_PIXEL_RATIO: number;
  /** Fallback safe-area insets in px, applied before real env() values are read. */
  readonly SAFE_AREA: SafeAreaDefaults;
}

const SAFE_AREA_DEFAULTS: SafeAreaDefaults = Object.freeze({
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
});

export const APP_CONFIG: AppConfig = Object.freeze({
  WORLD_SPEED_SCALE: 0.28,
  MIN_TARGET_FPS: 30,
  MAX_PIXEL_RATIO: 2,
  SAFE_AREA: SAFE_AREA_DEFAULTS,
});
