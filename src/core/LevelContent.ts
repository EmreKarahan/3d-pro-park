import type * as THREE from 'three';

/**
 * Contract between the engine and any level source.
 *
 * Phase 4 ships `PlaceholderLevel`; Phase 5 supplies a `MapBuilder`-backed
 * loader with the exact same shape, so `GameEngine` never changes.
 */
export interface LevelContent {
  /** Id passed to the loader (used for logging/persistence keys). */
  readonly levelId: string;
  /** Root object attached under `SceneManager.worldRoot`. */
  readonly root: THREE.Object3D;
  /** Object the follow camera should track (usually the vehicle). */
  readonly cameraTarget?: THREE.Object3D;
  /** Optional deterministic update, called from the fixed timestep. */
  update?(fixedDelta: number): void;
  /** Releases geometries/materials/listeners; returns release labels. */
  dispose(): string[];
}

/** Produces level content by id (sync or async). */
export type LevelLoader = (levelId: string) => LevelContent | Promise<LevelContent>;
