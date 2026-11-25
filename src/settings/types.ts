/**
 * Shape of `GameSettings` persisted by SettingsManager.
 *
 * Constraints:
 * - Flat-ish groups of primitives only (no arrays, no functions) so the
 *   defaults-merge and dot-path updates stay deterministic.
 * - Every field must have a value in `DEFAULT_SETTINGS`.
 */

export type GraphicsQuality = 'low' | 'medium' | 'high';
export type ControlScheme = 'buttons' | 'tilt' | 'gesture';
export type CameraMode = 'chase' | 'hood' | 'top';
export type ColorBlindMode = 'none' | 'protanopia' | 'deuteranopia' | 'tritanopia';
export type GameLanguage = 'tr' | 'en';
export type UnitSystem = 'metric' | 'imperial';
export type GameDifficulty = 'easy' | 'normal' | 'hard';
export type TransmissionMode = 'auto' | 'manual';

export interface SoundSettings {
  /** 0..1 overall output volume. */
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  engineVolume: number;
  /** Hard mute; keeps the individual volume values intact. */
  muted: boolean;
}

export interface ControlsSettings {
  scheme: ControlScheme;
  /** 0..1 steering/input sensitivity. */
  sensitivity: number;
  /** Ignore input below this normalized magnitude (tilt/gesture). */
  deadzone: number;
  invertSteering: boolean;
  /** Haptic feedback on supported devices. */
  vibration: boolean;
}

export interface GraphicsSettings {
  quality: GraphicsQuality;
  /** Real-time shadow maps (off by default for mobile performance). */
  shadows: boolean;
  /** Distance/atmospheric fog (off by default for mobile performance). */
  fog: boolean;
  /** Preferred frame rate; the renderer may degrade quality to hold it. */
  fpsTarget: number;
  /** Upper clamp for devicePixelRatio. */
  pixelRatioCap: number;
  antialias: boolean;
}

export interface CameraSettings {
  mode: CameraMode;
  /** Vertical field of view in degrees. */
  fov: number;
  /** Follow distance multiplier. */
  distance: number;
  /** 0..1 camera shake intensity. */
  shake: number;
}

export interface AccessibilitySettings {
  reducedMotion: boolean;
  highContrast: boolean;
  largeText: boolean;
  colorBlindMode: ColorBlindMode;
  /** Screen-reader friendly hints on UI elements. */
  screenReaderHints: boolean;
}

export interface LocalizationSettings {
  language: GameLanguage;
  units: UnitSystem;
}

export interface GameplaySettings {
  difficulty: GameDifficulty;
  transmission: TransmissionMode;
  steeringAssist: boolean;
  brakingAssist: boolean;
}

export interface GameSettings {
  sound: SoundSettings;
  controls: ControlsSettings;
  graphics: GraphicsSettings;
  camera: CameraSettings;
  accessibility: AccessibilitySettings;
  localization: LocalizationSettings;
  gameplay: GameplaySettings;
}
