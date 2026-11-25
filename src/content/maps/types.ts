/**
 * Map data model (schemaVersion 1).
 *
 * Everything here is plain JSON-serializable data: no Three.js, no DOM.
 * `MapBuilder` turns it into scene objects; `validateMap()` in
 * `MapRepository.ts` guarantees the shape before that happens.
 */

/** Fixed-length `[x, y, z]` tuple used by every transform in the data model. */
export type Vec3Tuple = [number, number, number];

export type MapPreset = 'day' | 'dusk' | 'night' | 'nite' | 'overcast';
export type WeatherKind = 'clear' | 'rain' | 'fog';
export type ColliderShape = 'box' | 'cylinder';

export interface GroundConfig {
  /** Ground plane edge length in world units. */
  size: number;
  /** Grid helper subdivisions per side. */
  gridDivisions: number;
  /** Solid fallback color (`#rrggbb`). */
  color: string;
  /** Optional texture id resolved through the texture manifest. */
  textureId?: string;
  /**
   * Ground base look. `asphalt` (default) keeps the current behaviour;
   * `grass` tints the base green and lets asphalt patches sit on top.
   */
  base?: 'asphalt' | 'grass';
}

export interface Environment {
  preset: MapPreset;
  /** 0..24 hours; drives sun elevation/intensity. */
  timeOfDay: number;
  weather: WeatherKind;
  ground: GroundConfig;
  /** Extra distance fog on top of the weather defaults. */
  fog: boolean;
  /**
   * Debug grid helper. Default `true` (backwards compatible). Real levels set
   * `false` and rely on painted parking lines instead.
   */
  showGrid?: boolean;
  /**
   * Subtle procedural asphalt grain on the ground (CanvasTexture, render only).
   * Default `false`. Never fails: falls back to the solid color.
   */
  groundNoise?: boolean;
}

/**
 * Static world collision volume.
 *
 * `position` is the collider center, `size` the full extents. This matches the
 * axis-aligned box format the Phase 6 collision system consumes.
 */
export interface Collider {
  id: string;
  shape: ColliderShape;
  position: Vec3Tuple;
  size: Vec3Tuple;
  /** Rotation around the Y axis, radians. */
  rotationY: number;
  /** `false` = trigger/decoration, ignored by the solid collision pass. */
  solid: boolean;
  /** Free-form tag (`boundary`, `vehicle`, `obstacle`, ...). */
  tag: string;
}

/** Placement of a prefab inside the map. */
export interface Prop {
  id: string;
  prefabId: string;
  position: Vec3Tuple;
  rotationY: number;
  scale: Vec3Tuple;
  /** Optional link to an explicit collider; otherwise derived from the prefab. */
  colliderId?: string;
  /**
   * Optional asset-manifest prop key (`ASSET_MANIFEST.props.<assetId>`).
   * When present and not a placeholder, `MapBuilder.buildAsync` loads the real
   * GLB and falls back to the prefab primitive on any failure.
   */
  assetId?: string;
}

export interface ParkingSpot {
  id: string;
  position: Vec3Tuple;
  rotationY: number;
  size: { width: number; depth: number };
}

export interface Objective {
  type: 'parking';
  parkingSpot: ParkingSpot;
  /** `null` = no time limit. */
  timeLimitSeconds: number | null;
  /**
   * Optional difficulty override for the parking tolerance. Absent = the
   * engine default (derived from the spot size) so older maps are unchanged.
   */
  posTolerance?: number;
  /** Max heading error in degrees. Absent = engine default (25). */
  angleToleranceDeg?: number;
  /** Seconds that must be held inside the spot. Absent = engine default (2). */
  requiredSecondsInside?: number;
}

export interface StarRules {
  threeStarTime: number;
  twoStarTime: number;
  oneStarTime: number;
  freeCollisions: number;
  collisionPenalty: number;
  minimumStars: number;
}

export interface Rules {
  /** `null` = use the engine default star config. */
  starConfig: StarRules | null;
  /** `null` = unlimited collisions. */
  maxCollisions: number | null;
  failOnCollision: boolean;
}

export interface SpawnPoint {
  position: Vec3Tuple;
  /** Heading in radians (0 = facing -Z). */
  rotationY: number;
}

export interface GameMap {
  schemaVersion: 1;
  id: string;
  name: string;
  description: string;
  spawn: SpawnPoint;
  environment: Environment;
  colliders: Collider[];
  props: Prop[];
  objective: Objective;
  rules: Rules;
}

/** Entry in `index.json`. */
export interface MapIndexEntry {
  id: string;
  file: string;
  name: string;
  order: number;
  /** `true` = extra map outside the 1..50 progression (e.g. mall_lot_01). */
  bonus?: boolean;
}

export interface MapIndex {
  schemaVersion: number;
  levels: MapIndexEntry[];
}
