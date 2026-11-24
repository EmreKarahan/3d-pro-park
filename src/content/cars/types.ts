/**
 * Vehicle definition (schemaVersion 1).
 *
 * Pure data: no Three.js, no DOM. `VehicleController` consumes `handling` and
 * `collider`; `VehicleFactory`/`SkinManager` consume `model` and `skinTargets`.
 */

import type { Vec3Tuple } from '../maps/types';

export type VehicleColliderType = 'box';

export interface VehicleCollider {
  type: VehicleColliderType;
  /** Center relative to the vehicle origin, in meters. */
  centerOffset: Vec3Tuple;
  /** Full extents `[width, height, depth]` in meters. */
  size: Vec3Tuple;
}

export interface VehicleHandling {
  /** Top forward speed in km/h. */
  maxSpeed: number;
  /** Acceleration in km/h per second at full throttle. */
  accel: number;
  /** Braking deceleration in km/h per second at full brake. */
  brake: number;
  /** Maximum yaw rate in rad/s at full steering lock. */
  steerRate: number;
  /** How quickly steering approaches the target (1/s). */
  steerResponse: number;
  /** Air drag coefficient (1/s), proportional to speed. */
  drag: number;
  /** Constant rolling friction in km/h per second. */
  rollFriction: number;
  /** Minimum turning radius in meters. */
  turnRadius: number;
}

export interface VehicleSkinTargets {
  /** Mesh/material names that receive body paint. */
  body: string[];
  /** Mesh/material names for the four wheels. */
  wheels: string[];
}

export interface VehicleCameraConfig {
  /** Follow distance behind the vehicle, in world units. */
  distance: number;
  /** Camera height above the vehicle. */
  height: number;
  /** Look-ahead distance in front of the vehicle. */
  lookAhead: number;
  /** Field of view in degrees. */
  fov: number;
}

export interface VehicleDef {
  schemaVersion: 1;
  id: string;
  name: string;
  /**
   * Manifest car key (`ASSET_MANIFEST.cars.<model>`). Not a file path: the
   * manifest owns paths so dropping an asset needs no code/JSON edits.
   */
  model: string;
  collider: VehicleCollider;
  handling: VehicleHandling;
  skinTargets: VehicleSkinTargets;
  camera: VehicleCameraConfig;
  /** `true` while the vehicle renders as primitives (no GLB). */
  placeholder: boolean;
}
