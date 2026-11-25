import type { GameSettings } from './types';

/**
 * Single source of truth for out-of-the-box settings.
 *
 * Mobile-first choices: Turkish UI, medium graphics, shadows disabled,
 * 60 FPS target. Frozen so accidental mutation cannot corrupt defaults.
 */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const key of Object.keys(value as object)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

export const DEFAULT_SETTINGS: GameSettings = deepFreeze<GameSettings>({
  sound: {
    masterVolume: 1,
    musicVolume: 0.7,
    sfxVolume: 0.8,
    engineVolume: 0.8,
    muted: false,
  },
  controls: {
    scheme: 'buttons',
    sensitivity: 0.5,
    deadzone: 0.15,
    invertSteering: false,
    vibration: true,
  },
  graphics: {
    quality: 'medium',
    shadows: false,
    // Atmospheric haze is nearly free (FogExp2, no extra draw calls) and it is
    // what makes the dusk/nite themes read. The toggle turns it off entirely.
    fog: true,
    fpsTarget: 60,
    pixelRatioCap: 2,
    antialias: true,
  },
  camera: {
    mode: 'chase',
    fov: 65,
    distance: 1,
    shake: 0.5,
  },
  accessibility: {
    reducedMotion: false,
    highContrast: false,
    largeText: false,
    colorBlindMode: 'none',
    screenReaderHints: true,
  },
  localization: {
    language: 'tr',
    units: 'metric',
  },
  gameplay: {
    difficulty: 'normal',
    transmission: 'auto',
    steeringAssist: true,
    brakingAssist: true,
  },
});

/** Returns a fresh, mutable copy of the defaults (safe to hand out). */
export function createDefaultSettings(): GameSettings {
  return structuredClone(DEFAULT_SETTINGS);
}
