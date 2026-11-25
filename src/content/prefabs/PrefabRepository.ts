import type {
  Prefab,
  PrefabCollider,
  PrefabPart,
  PrefabPrimitive,
  PrefabRegistry,
  PrefabRepository,
  PrefabType,
} from './types';
import type { Vec3Tuple } from '../maps/types';
import parkedSedan from './parked_sedan.json';
import pillar from './pillar.json';
import barrier from './barrier.json';
import parkingLine from './parking_line.json';
import curb from './curb.json';
import blockBuilding from './block_building.json';
import blockWide from './block_wide.json';
import tree from './tree.json';
import streetlamp from './streetlamp.json';
import curbRedWhite from './curb_redwhite.json';
import grassPatch from './grass_patch.json';
import lineDashed from './line_dashed.json';
import fence from './fence.json';
import trafficCone from './traffic_cone.json';
import lotAsphalt from './lot_asphalt.json';
import sign from './sign.json';

/**
 * Prefab loading/validation.
 *
 * Prefabs are tiny, fully bundled and read synchronously once at load time so
 * `MapBuilder.build()` can stay synchronous. Missing prefabs are *not* fatal:
 * MapBuilder substitutes a solid fallback box and warns.
 */

export class PrefabValidationError extends Error {
  constructor(prefabId: string, issues: readonly string[]) {
    super(`prefab "${prefabId}" validation failed: ${issues.join('; ')}`);
    this.name = 'PrefabValidationError';
  }
}

const PRIMITIVES: readonly PrefabPrimitive[] = ['box', 'cylinder', 'plane', 'cone'];
const TYPES: readonly PrefabType[] = ['vehicle', 'obstacle', 'decoration', 'marker'];

const DEFAULT_PREFABS: readonly unknown[] = [
  parkedSedan as unknown,
  pillar as unknown,
  barrier as unknown,
  parkingLine as unknown,
  curb as unknown,
  blockBuilding as unknown,
  blockWide as unknown,
  tree as unknown,
  streetlamp as unknown,
  curbRedWhite as unknown,
  grassPatch as unknown,
  lineDashed as unknown,
  fence as unknown,
  trafficCone as unknown,
  lotAsphalt as unknown,
  sign as unknown,
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function readVec3(value: unknown, issues: string[]): Vec3Tuple {
  if (Array.isArray(value) && value.length === 3) {
    const [x, y, z] = value;
    if (isFiniteNumber(x) && isFiniteNumber(y) && isFiniteNumber(z)) {
      if (x > 0 && y >= 0 && z > 0) return [x, y, z];
    }
  }
  issues.push('size: expected [width>0, height>=0, depth>0]');
  return [1, 1, 1];
}

/** Validates one raw prefab payload. Throws `PrefabValidationError`. */
export function validatePrefab(raw: unknown): Prefab {
  if (!isRecord(raw)) {
    throw new PrefabValidationError('unknown', ['prefab: expected object']);
  }

  const id = typeof raw['id'] === 'string' && raw['id'].length > 0 ? raw['id'] : '';
  const issues: string[] = [];
  if (!id) issues.push('id: required non-empty string');

  const type = raw['type'];
  if (typeof type !== 'string' || !(TYPES as readonly string[]).includes(type)) {
    issues.push(`type: expected one of [${TYPES.join(', ')}]`);
  }

  const primitive = raw['primitive'];
  if (typeof primitive !== 'string' || !(PRIMITIVES as readonly string[]).includes(primitive)) {
    issues.push(`primitive: expected one of [${PRIMITIVES.join(', ')}]`);
  }

  const size = readVec3(raw['size'], issues);

  const color = raw['color'];
  if (typeof color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(color)) {
    issues.push('color: expected #rrggbb');
  }

  if (typeof raw['label'] !== 'string' || raw['label'].length === 0) {
    issues.push('label: required non-empty string');
  }

  if (typeof raw['placeholder'] !== 'boolean') {
    issues.push('placeholder: required boolean');
  }

  let collider: PrefabCollider | undefined;
  if (raw['collider'] !== undefined) {
    const colliderRaw = raw['collider'];
    if (!isRecord(colliderRaw)) {
      issues.push('collider: expected object');
    } else {
      const shape = colliderRaw['shape'];
      if (shape !== 'box' && shape !== 'cylinder') {
        issues.push('collider.shape: expected box or cylinder');
      }
      collider = {
        shape: shape === 'cylinder' ? 'cylinder' : 'box',
        size: readVec3(colliderRaw['size'], issues),
      };
    }
  }

  if (issues.length > 0) throw new PrefabValidationError(id || 'unknown', issues);

  const rawParts = raw['parts'];
  let parts: PrefabPart[] | undefined;
  if (rawParts !== undefined) {
    if (!Array.isArray(rawParts) || rawParts.length === 0) {
      throw new PrefabValidationError(id || 'unknown', ['parts: expected non-empty array']);
    }
    const partIssues: string[] = [];
    parts = rawParts.map((entry, index) => {
      const path = `parts[${index}]`;
      if (!isRecord(entry)) {
        partIssues.push(`${path}: expected object`);
        return { primitive: 'box' as PrefabPrimitive, size: [1, 1, 1] as Vec3Tuple, color: '#ffffff', position: [0, 0, 0] as Vec3Tuple };
      }
      const partPrimitive = entry['primitive'];
      if (typeof partPrimitive !== 'string' || !(PRIMITIVES as readonly string[]).includes(partPrimitive)) {
        partIssues.push(`${path}.primitive: expected one of [${PRIMITIVES.join(', ')}]`);
      }
      const partColor = entry['color'];
      if (typeof partColor !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(partColor)) {
        partIssues.push(`${path}.color: expected #rrggbb`);
      }
      const partPosition = entry['position'];
      if (
        !Array.isArray(partPosition) ||
        partPosition.length !== 3 ||
        !partPosition.every((value) => isFiniteNumber(value))
      ) {
        partIssues.push(`${path}.position: expected [x, y, z]`);
      }
      return {
        primitive: (partPrimitive as PrefabPrimitive) ?? 'box',
        size: readVec3(entry['size'], partIssues),
        color: (partColor as string) ?? '#ffffff',
        position: (Array.isArray(partPosition) ? partPosition : [0, 0, 0]) as Vec3Tuple,
        rotationY: isFiniteNumber(entry['rotationY']) ? entry['rotationY'] : undefined,
      };
    });
    if (partIssues.length > 0) throw new PrefabValidationError(id || 'unknown', partIssues);
  }

  return {
    schemaVersion: 1,
    id,
    type: type as PrefabType,
    label: raw['label'] as string,
    primitive: primitive as PrefabPrimitive,
    size,
    color: color as string,
    collider,
    placeholder: raw['placeholder'] as boolean,
    parts,
    opacity:
      isFiniteNumber(raw['opacity']) && raw['opacity'] >= 0 && raw['opacity'] <= 1
        ? raw['opacity']
        : undefined,
  };
}

/** Validates a list; invalid prefabs are skipped with a warning (no crash). */
export function buildPrefabRegistry(rawPrefabs: readonly unknown[]): PrefabRegistry {
  const registry = new Map<string, Prefab>();
  for (const raw of rawPrefabs) {
    try {
      const prefab = validatePrefab(raw);
      registry.set(prefab.id, prefab);
    } catch (error) {
      console.warn('[prefabs] skipping invalid prefab', error);
    }
  }
  return registry;
}

export interface JsonPrefabRepositoryOptions {
  prefabs?: readonly unknown[];
}

/** Synchronous-friendly repository over bundled prefab JSON. */
export class JsonPrefabRepository implements PrefabRepository {
  private readonly registry: PrefabRegistry;

  constructor(options: JsonPrefabRepositoryOptions = {}) {
    this.registry = buildPrefabRegistry(options.prefabs ?? DEFAULT_PREFABS);
  }

  async getPrefab(prefabId: string): Promise<Prefab | null> {
    return this.registry.get(prefabId) ?? null;
  }

  async listPrefabs(): Promise<Prefab[]> {
    return [...this.registry.values()];
  }

  /** Direct registry access for synchronous builders. */
  get registrySnapshot(): PrefabRegistry {
    return this.registry;
  }
}
