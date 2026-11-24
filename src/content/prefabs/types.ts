/**
 * Prefab data model (schemaVersion 1).
 *
 * A prefab is a reusable primitive description (box/cylinder/plane) used by
 * `MapBuilder` until real models arrive. No Three.js types here.
 */

import type { ColliderShape, Vec3Tuple } from '../maps/types';

export type PrefabPrimitive = 'box' | 'cylinder' | 'plane';
export type PrefabType = 'vehicle' | 'obstacle' | 'decoration' | 'marker';

export interface PrefabCollider {
  shape: ColliderShape;
  /** Full extents `[width, height, depth]`. */
  size: Vec3Tuple;
}

export interface Prefab {
  schemaVersion: 1;
  id: string;
  type: PrefabType;
  label: string;
  primitive: PrefabPrimitive;
  /** `box`: [w,h,d] · `cylinder`: [diameter,height,diameter] · `plane`: [w,0,d]. */
  size: Vec3Tuple;
  /** `#rrggbb` tint. */
  color: string;
  /** Collider derived for props that do not reference one explicitly. */
  collider?: PrefabCollider;
  /** `true` = primitive stand-in for a future model/asset. */
  placeholder: boolean;
}

/** Fast lookup used by MapBuilder (id -> prefab). */
export type PrefabRegistry = ReadonlyMap<string, Prefab>;

export interface PrefabRepository {
  getPrefab(prefabId: string): Promise<Prefab | null>;
  listPrefabs(): Promise<Prefab[]>;
}
