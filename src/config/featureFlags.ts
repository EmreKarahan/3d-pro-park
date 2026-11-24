/**
 * Feature flags for the offline MVP.
 * Every flag starts disabled; out-of-scope services stay behind these gates.
 */

export interface FeatureFlags {
  /** Cloud save provider (stubbed in MVP). */
  readonly ENABLE_CLOUD_SAVE: boolean;
  /** Account / login UI (stubbed in MVP). */
  readonly ENABLE_ACCOUNT: boolean;
  /** Ads integration (stubbed in MVP). */
  readonly ENABLE_ADS: boolean;
  /** Analytics integration (stubbed in MVP). */
  readonly ENABLE_ANALYTICS: boolean;
  /** Multiplayer / leaderboards (post-MVP). */
  readonly ENABLE_MULTIPLAYER: boolean;
  /** Developer FPS / draw-call overlay. */
  readonly ENABLE_DEBUG_HUD: boolean;
  /** Real-time shadow maps (disabled for mobile perf). */
  readonly ENABLE_SHADOWS: boolean;
}

export const FEATURE_FLAGS: FeatureFlags = Object.freeze({
  ENABLE_CLOUD_SAVE: false,
  ENABLE_ACCOUNT: false,
  ENABLE_ADS: false,
  ENABLE_ANALYTICS: false,
  ENABLE_MULTIPLAYER: false,
  ENABLE_DEBUG_HUD: false,
  ENABLE_SHADOWS: false,
});
