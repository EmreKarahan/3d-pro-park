/**
 * Single source of truth for every external asset the game can load.
 *
 * Rules:
 * - `placeholder: true` means "no real file shipped yet" — the renderer builds
 *   a primitive stand-in and logs a warning. Nothing crashes.
 * - Dropping the real file into `public/` and flipping the flag to `false` is
 *   the ONLY change required. No code edits, no path edits (path is stable).
 * - Paths are relative to the Vite `base` (`./`), i.e. `public/` root at runtime.
 *
 * Only files that actually exist under `public/assets` are referenced here.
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
  /**
   * Extra yaw (radians) applied to the loaded model inside the vehicle root.
   * `VehicleController` forward is -Z; export packs that author the model
   * facing +Z need `Math.PI` here. Does not touch pivot or geometry.
   */
  modelRotationY: number;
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

export interface AudioAssetEntry {
  path: string;
  format: AssetFormat;
  /** `true` = no real file yet; the game runs silently (no crash). */
  placeholder: boolean;
  loop: boolean;
}

export interface AssetManifest {
  schemaVersion: 1;
  cars: Record<string, VehicleAssetEntry>;
  props: Record<string, PropAssetEntry>;
  ground: Record<string, TextureAssetEntry>;
  audio: Record<string, AudioAssetEntry>;
}

export const ASSET_MANIFEST: AssetManifest = Object.freeze<AssetManifest>({
  schemaVersion: 1,
  cars: {
    /** Hero car: red sports car (manifest key referenced by `sport_red.json`). */
    car_hero: {
      path: '/assets/models/cars/SPORT_CAR_01.glb',
      format: 'glb',
      scale: 1,
      // GLB authors this model facing +Z; the controller drives toward -Z.
      modelRotationY: Math.PI,
      placeholder: false,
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
        // Audio is not shipped yet: both ids stay placeholder = true.
        engine: 'snd_engine_hero',
        horn: 'snd_horn',
      },
    },

    /** Second car: compact (manifest key referenced by `compact_green_sedan.json`). */
    car_compact: {
      path: '/assets/models/cars/FREE_CAR_01.glb',
      format: 'glb',
      scale: 1,
      // Same asset pack/export pipeline as the hero car: authored facing +Z.
      modelRotationY: Math.PI,
      placeholder: false,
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
        // Audio is not shipped yet: both ids stay placeholder = true.
        engine: 'snd_engine_hero',
        horn: 'snd_horn',
      },
    },

    /** Pickup with tarp (referenced by `pickup_tarp.json`). */
    car_pickup: {
      path: '/assets/models/cars/FREE_PICKUP_TARP_01.glb',
      format: 'glb',
      scale: 1,
      modelRotationY: Math.PI,
      placeholder: false,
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

    /** Cargo truck (referenced by `truck_cargo.json`). */
    car_truck: {
      path: '/assets/models/cars/FREE_TRUCK_01.glb',
      format: 'glb',
      scale: 1,
      modelRotationY: Math.PI,
      placeholder: false,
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

    /** 4-door SUV (referenced by `suv_4door.json`). */
    car_suv4: {
      path: '/assets/models/cars/SUV_4DOOR_01.glb',
      format: 'glb',
      scale: 1,
      modelRotationY: Math.PI,
      placeholder: false,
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

    /** 2-door off-road SUV (referenced by `suv_twodoor.json`). */
    car_suv2: {
      path: '/assets/models/props/SUV_CAR_01.glb',
      format: 'glb',
      scale: 1,
      modelRotationY: Math.PI,
      placeholder: false,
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
    /** Parked SUV prop used by `parked_sedan` prefabs in map data. */
    prop_parked_sedan: {
      path: '/assets/models/props/SUV_CAR_01.glb',
      format: 'glb',
      scale: 1,
      placeholder: false,
      collider: {
        type: 'box',
        centerOffset: [0, 0.7, 0],
        size: [1.9, 1.4, 4.3],
      },
    },

    /** Parked pickup (colour variety for generated levels). */
    prop_parked_pickup: {
      path: '/assets/models/cars/FREE_PICKUP_TARP_01.glb',
      format: 'glb',
      scale: 1,
      placeholder: false,
      collider: {
        type: 'box',
        centerOffset: [0, 0.8, 0],
        size: [2, 1.6, 4.6],
      },
    },

    /** Parked truck (colour variety for generated levels). */
    prop_parked_truck: {
      path: '/assets/models/cars/FREE_TRUCK_01.glb',
      format: 'glb',
      scale: 1,
      placeholder: false,
      collider: {
        type: 'box',
        centerOffset: [0, 0.9, 0],
        size: [2.1, 1.8, 5],
      },
    },

    /** Parked 4-door SUV (colour variety for generated levels). */
    prop_parked_suv4: {
      path: '/assets/models/cars/SUV_4DOOR_01.glb',
      format: 'glb',
      scale: 1,
      placeholder: false,
      collider: {
        type: 'box',
        centerOffset: [0, 0.8, 0],
        size: [1.95, 1.6, 4.5],
      },
    },

    /** Parked compact car (colour variety for generated levels). */
    prop_parked_compact: {
      path: '/assets/models/cars/FREE_CAR_01.glb',
      format: 'glb',
      scale: 1,
      placeholder: false,
      collider: {
        type: 'box',
        centerOffset: [0, 0.7, 0],
        size: [1.9, 1.4, 4.3],
      },
    },
  },
  ground: {
    // No ground texture shipped yet: solid color + grid is the expected fallback.
    tex_ground_asphalt: {
      path: 'assets/textures/ground/asphalt_512.jpg',
      format: 'jpg',
      scale: 8,
      placeholder: true,
    },
  },
  audio: {
    // audio pending — no sound files in the repo yet; the game stays silent.
    snd_engine_hero: {
      path: 'assets/audio/snd_engine_hero.ogg',
      format: 'ogg',
      placeholder: true,
      loop: true,
    },
    // Recorded car horn: "Car Honk" by DRAGON-STUDIO (Pixabay Content License).
    // Shared by every vehicle entry (`cars[*].audio.horn`), so all cars honk.
    snd_horn: {
      path: 'assets/audio/dragon-studio-car-honk-386166.mp3',
      format: 'mp3',
      placeholder: false,
      loop: true,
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
export function getAudioAsset(audioId: string): AudioAssetEntry | null {
  return ASSET_MANIFEST.audio[audioId] ?? null;
}
