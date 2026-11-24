/**
 * Single source of truth for every external asset the game can load.
 *
 * Rules:
 * - `placeholder: true` means "no real file shipped yet" — the renderer builds
 *   a primitive stand-in and logs a warning. Nothing crashes.
 * - Dropping the real file into `public/` and flipping the flag to `false` is
 *   the ONLY change required. No code edits, no path edits (path is stable).
 * - Paths are relative to the Vite `base` (`./`), i.e. `public/` root at runtime.
 */

export type AssetFormat = 'glb' | 'gltf' | 'ogg' | 'mp3' | 'jpg' | 'png' | 'webp';

export interface AssetColliderSpec {
  /** Collider shape used by the physics/collision system. */
  type: 'box';
  /** Center relative to the model origin, in meters. */
  centerOffset: [number, number, number];
  /** Full extents `[width, height, depth]` in meters. */
  size: [number, number, number];
}

export interface VehicleAssetEntry {
  path: string;
  format: AssetFormat;
  /** Uniform scale applied to the loaded model. */
  scale: number;
  /** `true` = no real file yet; build from primitives instead. */
  placeholder: boolean;
  collider: AssetColliderSpec;
  /** Mesh/material names inside the GLB that receive skins/paint. */
  skinTargets: {
    body: string[];
    wheels: string[];
  };
  audio: {
    /** Engine loop id (resolved through this manifest). */
    engine: string;
    horn: string;
  };
}

export interface PropAssetEntry {
  path: string;
  format: AssetFormat;
  scale: number;
  placeholder: boolean;
  collider: AssetColliderSpec;
}

export interface TextureAssetEntry {
  path: string;
  format: AssetFormat;
  /** UV repeat factor for tiled ground textures. */
  scale: number;
  placeholder: boolean;
}

export interface AssetManifest {
  schemaVersion: 1;
  cars: Record<string, VehicleAssetEntry>;
  props: Record<string, PropAssetEntry>;
  ground: Record<string, TextureAssetEntry>;
  audio: Record<string, { path: string; format: AssetFormat; placeholder: boolean; loop: boolean }>;
}

export const ASSET_MANIFEST: AssetManifest = Object.freeze<AssetManifest>({
  schemaVersion: 1,
  cars: {
    car_hero: {
      path: 'assets/models/cars/car_hero.glb',
      format: 'glb',
      scale: 1,
      placeholder: true,
      collider: {
        type: 'box',
        centerOffset: [0, 0.75, 0],
        size: [1.85, 1.5, 4.3],
      },
      skinTargets: {
        body: ['body', 'Body', 'car_body'],
        wheels: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'],
      },
      audio: {
        engine: 'snd_engine_hero',
        horn: 'snd_horn',
      },
    },
  },
  props: {
    prop_parked_sedan: {
      path: 'assets/models/props/parked_sedan.glb',
      format: 'glb',
      scale: 1,
      placeholder: true,
      collider: {
        type: 'box',
        centerOffset: [0, 0.7, 0],
        size: [1.9, 1.4, 4.3],
      },
    },
  },
  ground: {
    tex_ground_asphalt: {
      path: 'assets/textures/ground/asphalt_512.jpg',
      format: 'jpg',
      scale: 8,
      placeholder: true,
    },
  },
  audio: {
    snd_engine_hero: {
      path: 'assets/audio/snd_engine_hero.ogg',
      format: 'ogg',
      placeholder: true,
      loop: true,
    },
    snd_horn: {
      path: 'assets/audio/snd_horn.ogg',
      format: 'ogg',
      placeholder: true,
      loop: false,
    },
  },
});

/** Resolves a car entry by id, or `null` when the id is unknown. */
export function getCarAsset(vehicleId: string): VehicleAssetEntry | null {
  return ASSET_MANIFEST.cars[vehicleId] ?? null;
}

/** Resolves a prop entry by id, or `null` when the id is unknown. */
export function getPropAsset(propId: string): PropAssetEntry | null {
  return ASSET_MANIFEST.props[propId] ?? null;
}

/** Resolves a ground-texture entry by id, or `null` when the id is unknown. */
export function getGroundAsset(textureId: string): TextureAssetEntry | null {
  return ASSET_MANIFEST.ground[textureId] ?? null;
}

/** Resolves an audio entry by id, or `null` when the id is unknown. */
export function getAudioAsset(
  audioId: string,
): { path: string; format: AssetFormat; placeholder: boolean; loop: boolean } | null {
  return ASSET_MANIFEST.audio[audioId] ?? null;
}
