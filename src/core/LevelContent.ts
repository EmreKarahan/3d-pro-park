import type * as THREE from 'three';
import type { Collider } from '../content/maps/types';
import type { GameInputState } from '../input/types';

/**
 * Contract between the engine and any level source.
 *
 * Phase 4's `PlaceholderLevel` and Phase 5's JSON-map loader both implement
 * this, so `GameEngine` never needs to know where content came from.
 */

/** Per-map lighting/ground/fog produced by `EnvironmentFactory`. */
export interface LevelEnvironment {
  /** Group holding lights, ground and grid; attached via SceneManager. */
  readonly root: THREE.Object3D;
  /** `0xrrggbb` scene background. */
  readonly background: number;
  readonly fog: { readonly color: number; readonly near: number; readonly far: number } | null;
  /** Exponential haze density (0 = none). Optional for backwards compatibility. */
  readonly fogDensity?: number;
}

/**
 * Simulation attached to a level (Phase 6: vehicle physics, collisions,
 * parking objective, scoring). Called from the fixed 1/60 s step.
 */
export interface LevelGameplay {
  update(dt: number, input: GameInputState): void;
  /** Releases gameplay-owned resources; returns release labels. */
  dispose(): string[];
}

export interface LevelContent {
  /** Id passed to the loader (used for logging/persistence keys). */
  readonly levelId: string;
  /** Root object attached under `SceneManager.worldRoot`. */
  readonly root: THREE.Object3D;
  /** Object the follow camera should track (usually the vehicle). */
  readonly cameraTarget?: THREE.Object3D;
  /** Solid colliders for the collision system (world space). */
  readonly colliders?: readonly Collider[];
  /** Per-map environment; when absent the scene default is rebuilt. */
  readonly environment?: LevelEnvironment;
  /** Fixed-step simulation for this level. */
  readonly gameplay?: LevelGameplay;
  /** Optional deterministic update, called from the fixed timestep. */
  update?(fixedDelta: number): void;
  /** Optional per-frame camera update (road levels use their own rig). */
  cameraUpdate?(delta: number): void;
  /** Cycles the level's camera mode and returns the new mode name. */
  cameraCycle?(): string;
  /** Drag-to-orbit for the active camera (dx,dy in CSS pixels). */
  cameraDrag?(dx: number, dy: number): void;
  /** Live vehicle state for HUD/debug (road levels expose their 2D state). */
  getVehicleState?(): {
    x: number;
    y: number;
    z: number;
    speed: number;
    heading: number;
    forwardX: number;
    forwardZ: number;
  } | null;
  /** Releases geometries/materials/listeners; returns release labels. */
  dispose(): string[];
}

/** Produces level content by id (sync or async). */
export type LevelLoader = (levelId: string) => LevelContent | Promise<LevelContent>;
