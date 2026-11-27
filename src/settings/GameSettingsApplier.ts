import type { SettingsPath } from './SettingsManager';
import type { GameSettings } from './types';

/**
 * Applies persisted settings to live visuals.
 *
 * Kept deliberately dumb and crash-proof: everything is optional, and a missing
 * target (no renderer yet, no DOM) is a no-op instead of an exception. Three.js
 * specifics are therefore untestable here by design — only `tsc` + runtime.
 */

/** Minimal renderer surface we need (avoids importing Three into settings). */
export interface VisualTarget {
  /** Enables/disables shadow maps. */
  setShadows(enabled: boolean): void;
  /** Enables/disables distance fog. */
  setFog(enabled: boolean): void;
  /** Optional: quality tier (renderer may lower pixel ratio). */
  setQuality?(quality: GameSettings['graphics']['quality']): void;
}

export interface ApplierElements {
  /** Root element that receives a11y classes. Defaults to <html>. */
  root?: HTMLElement | null;
}

export interface GameSettingsApplierOptions {
  visuals?: VisualTarget;
  elements?: ApplierElements;
  /** Applies sound settings (mute + volume) to the audio system. */
  audio?: AudioTarget;
}

/** Minimal audio surface the settings need. */
export interface AudioTarget {
  setSettings(settings: { muted: boolean; masterVolume: number; sfxVolume: number }): void;
}

const HIGH_CONTRAST_CLASS = 'a11y-high-contrast';
const REDUCED_MOTION_CLASS = 'a11y-reduced-motion';
const LARGE_TEXT_CLASS = 'a11y-large-text';

/**
 * Bridges `GameSettings` to the renderer + document classes.
 *
 * Usage:
 * ```ts
 * const applier = new GameSettingsApplier({ visuals: engineVisuals });
 * applier.apply(settings.value);
 * manager.onChange?.((next) => applier.apply(next));
 * ```
 */
export class GameSettingsApplier {
  private readonly visuals: VisualTarget | undefined;
  private readonly audio: AudioTarget | undefined;
  private readonly root: HTMLElement | null;

  constructor(options: GameSettingsApplierOptions = {}) {
    this.visuals = options.visuals;
    this.audio = options.audio;
    this.root =
      options.elements?.root ??
      (typeof document !== 'undefined' ? document.documentElement : null);
  }

  /** Applies every visual/a11y setting. Never throws. */
  apply(settings: Readonly<GameSettings>): void {
    const graphics = settings.graphics;
    const a11y = settings.accessibility;

    try {
      this.visuals?.setShadows(graphics.shadows === true);
    } catch (error) {
      console.warn('[settings] shadow toggle failed', error);
    }

    try {
      this.visuals?.setFog(graphics.fog === true);
    } catch (error) {
      console.warn('[settings] fog toggle failed', error);
    }

    try {
      this.visuals?.setQuality?.(graphics.quality);
    } catch (error) {
      console.warn('[settings] quality change failed', error);
    }

    try {
      this.audio?.setSettings({
        muted: settings.sound.muted === true,
        masterVolume: settings.sound.masterVolume,
        sfxVolume: settings.sound.sfxVolume,
      });
    } catch (error) {
      console.warn('[settings] audio change failed', error);
    }

    this.toggleClass(HIGH_CONTRAST_CLASS, a11y.highContrast === true);
    this.toggleClass(REDUCED_MOTION_CLASS, a11y.reducedMotion === true);
    this.toggleClass(LARGE_TEXT_CLASS, a11y.largeText === true);
  }

  /** Convenience for a single dot-path change. */
  applyPath(settings: Readonly<GameSettings>, _path: SettingsPath): void {
    this.apply(settings);
  }

  private toggleClass(className: string, enabled: boolean): void {
    const root = this.root;
    if (!root) return;
    try {
      root.classList.toggle(className, enabled);
    } catch (error) {
      console.warn(`[settings] could not toggle "${className}"`, error);
    }
  }
}
