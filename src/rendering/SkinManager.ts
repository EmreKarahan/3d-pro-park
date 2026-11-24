import * as THREE from 'three';
import type { VehicleSkinTargets } from '../content/cars/types';

/**
 * Applies paint/tire skins to a loaded vehicle model.
 *
 * Works on both GLB models and primitive placeholders: targets are matched by
 * mesh name *or* material name, because exporters differ. Missing targets are
 * skipped silently so an asset re-export can never crash the game.
 */

export interface SkinOptions {
  /** Body paint (`#rrggbb` or `0xrrggbb`). */
  bodyColor?: string | number;
  /** Wheel/tire color. */
  wheelColor?: string | number;
  roughness?: number;
  metalness?: number;
}

/** Fixed keys returned by `apply`:
 * `body` plus `wheel_fl`, `wheel_fr`, `wheel_rl`, `wheel_rr`. */
export type MaterialTargets = Map<string, THREE.MeshStandardMaterial>;

const WHEEL_KEYS = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] as const;

const DEFAULT_BODY_COLOR = 0x2ecc71;
const DEFAULT_WHEEL_COLOR = 0x14181d;

interface MeshEntry {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
}

function isStandardMaterial(value: unknown): value is THREE.MeshStandardMaterial {
  return value instanceof THREE.MeshStandardMaterial;
}

/** First material on a mesh that can be skinned (clones arrays away). */
function primaryMaterial(mesh: THREE.Mesh): THREE.MeshStandardMaterial | null {
  const material = mesh.material;
  if (Array.isArray(material)) {
    const first = material.find(isStandardMaterial);
    return first ?? null;
  }
  return isStandardMaterial(material) ? material : null;
}

function collectEntries(root: THREE.Object3D): MeshEntry[] {
  const entries: MeshEntry[] = [];
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = primaryMaterial(object);
    if (!material) return;
    entries.push({ mesh: object, material });
  });
  return entries;
}

function matches(entry: MeshEntry, names: readonly string[]): boolean {
  if (names.length === 0) return false;
  const objectName = entry.mesh.name;
  const materialName = entry.material.name;
  return names.some((name) => name === objectName || name === materialName);
}

function cloneMaterial(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const clone = material.clone();
  clone.name = material.name;
  return clone;
}

/**
 * Applies skins and returns the resolved targets.
 *
 * @returns map with `body` and any found `wheel_*` keys. Absent targets are
 *          simply not present (never an error).
 */
export function applySkin(
  root: THREE.Object3D,
  skinTargets: VehicleSkinTargets,
  options: SkinOptions = {},
): MaterialTargets {
  const targets: MaterialTargets = new Map();
  const entries = collectEntries(root);

  const bodyColor = options.bodyColor ?? DEFAULT_BODY_COLOR;
  const wheelColor = options.wheelColor ?? DEFAULT_WHEEL_COLOR;
  const roughness = options.roughness ?? 0.45;
  const metalness = options.metalness ?? 0.2;

  // --- body ---------------------------------------------------------------
  const bodyEntry = entries.find((entry) => matches(entry, skinTargets.body));
  if (bodyEntry) {
    const material = cloneMaterial(bodyEntry.material);
    material.color = new THREE.Color(bodyColor);
    material.roughness = roughness;
    material.metalness = metalness;
    material.needsUpdate = true;
    bodyEntry.mesh.material = material;
    targets.set('body', material);
  }

  // --- wheels -------------------------------------------------------------
  // Positional mapping: skinTargets.wheels[i] -> wheel_fl/fr/rl/rr.
  // Falls back to any unused mesh whose name starts with "wheel".
  const usedMeshes = new Set<THREE.Mesh>();
  if (bodyEntry) usedMeshes.add(bodyEntry.mesh);

  for (let index = 0; index < WHEEL_KEYS.length; index += 1) {
    const key = WHEEL_KEYS[index]!;
    const preferredName = skinTargets.wheels[index];

    const entry =
      entries.find(
        (candidate) =>
          !usedMeshes.has(candidate.mesh) &&
          (candidate.mesh.name === key ||
            (preferredName !== undefined &&
              (candidate.mesh.name === preferredName ||
                candidate.material.name === preferredName))),
      ) ??
      entries.find(
        (candidate) => !usedMeshes.has(candidate.mesh) && candidate.mesh.name.startsWith('wheel'),
      );

    if (!entry) continue;
    usedMeshes.add(entry.mesh);

    const material = cloneMaterial(entry.material);
    material.color = new THREE.Color(wheelColor);
    material.roughness = 0.9;
    material.metalness = 0;
    material.needsUpdate = true;
    entry.mesh.material = material;
    targets.set(key, material);
  }

  return targets;
}

/** Thin OO facade so callers can keep one skinner per vehicle. */
export class SkinManager {
  /** Applies skins to `root` and returns the resolved material targets. */
  apply(
    root: THREE.Object3D,
    skinTargets: VehicleSkinTargets,
    options: SkinOptions = {},
  ): MaterialTargets {
    return applySkin(root, skinTargets, options);
  }

  /** Releases every material in the map. */
  dispose(targets: MaterialTargets): string[] {
    const released: string[] = [];
    for (const [key, material] of targets) {
      material.dispose();
      released.push(`skin:${key}`);
    }
    targets.clear();
    return released;
  }
}
