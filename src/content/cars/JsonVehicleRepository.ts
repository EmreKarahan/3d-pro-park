import type { Vec3Tuple } from '../maps/types';
import type {
  VehicleCameraConfig,
  VehicleCollider,
  VehicleDef,
  VehicleHandling,
  VehicleSkinTargets,
} from './types';
import type { VehicleRepository } from './VehicleRepository';
import compactGreenSedan from './compact_green_sedan.json';
import sportRed from './sport_red.json';
import pickupTarp from './pickup_tarp.json';
import truckCargo from './truck_cargo.json';
import suv4Door from './suv_4door.json';
import suvTwoDoor from './suv_twodoor.json';

/**
 * Vehicle JSON validation + migration (pure, no I/O).
 *
 * Every failure is reported with a dotted path so content authors can find the
 * offending field (`handling.accel: required finite number`).
 */

export class VehicleValidationError extends Error {
  readonly issues: readonly string[];

  constructor(vehicleId: string, issues: readonly string[]) {
    super(`vehicle "${vehicleId || 'unknown'}" validation failed: ${issues.join('; ')}`);
    this.name = 'VehicleValidationError';
    this.issues = [...issues];
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function readString(value: unknown, path: string, issues: string[], fallback = ''): string {
  if (typeof value === 'string' && value.trim().length > 0) return value;
  issues.push(`${path}: required non-empty string`);
  return fallback;
}

function readNumber(
  value: unknown,
  path: string,
  issues: string[],
  fallback: number,
  bounds?: { min?: number; max?: number },
): number {
  if (!isFiniteNumber(value)) {
    issues.push(`${path}: required finite number`);
    return fallback;
  }
  if (bounds?.min !== undefined && value < bounds.min) {
    issues.push(`${path}: must be >= ${bounds.min}`);
    return fallback;
  }
  if (bounds?.max !== undefined && value > bounds.max) {
    issues.push(`${path}: must be <= ${bounds.max}`);
    return fallback;
  }
  return value;
}

function readVec3(
  value: unknown,
  path: string,
  issues: string[],
  fallback: Vec3Tuple = [0, 0, 0],
): Vec3Tuple {
  if (!Array.isArray(value) || value.length !== 3) {
    issues.push(`${path}: expected [x, y, z]`);
    return [...fallback];
  }
  const [x, y, z] = value;
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z)) {
    issues.push(`${path}: components must be finite numbers`);
    return [...fallback];
  }
  return [x, y, z];
}

function readPositiveVec3(
  value: unknown,
  path: string,
  issues: string[],
  fallback: Vec3Tuple = [1, 1, 1],
): Vec3Tuple {
  const vec = readVec3(value, path, issues, fallback);
  if (vec[0] <= 0 || vec[1] <= 0 || vec[2] <= 0) {
    issues.push(`${path}: components must be greater than 0`);
    return [...fallback];
  }
  return vec;
}

function readStringArray(value: unknown, path: string, issues: string[]): string[] {
  if (!Array.isArray(value)) {
    issues.push(`${path}: required string array`);
    return [];
  }
  const strings = value.filter((entry): entry is string => typeof entry === 'string');
  if (strings.length !== value.length) {
    issues.push(`${path}: every entry must be a string`);
  }
  return strings;
}

function readCollider(value: unknown, issues: string[]): VehicleCollider {
  if (!isRecord(value)) {
    issues.push('collider: required object');
    return { type: 'box', centerOffset: [0, 0.75, 0], size: [1.8, 1.5, 4.2] };
  }
  if (value['type'] !== 'box') {
    issues.push('collider.type: expected "box"');
  }
  return {
    type: 'box',
    centerOffset: readVec3(value['centerOffset'], 'collider.centerOffset', issues, [0, 0.75, 0]),
    size: readPositiveVec3(value['size'], 'collider.size', issues, [1.8, 1.5, 4.2]),
  };
}

function readHandling(value: unknown, issues: string[]): VehicleHandling {
  if (!isRecord(value)) {
    issues.push('handling: required object');
    return {
      maxSpeed: 100,
      accel: 30,
      brake: 60,
      steerRate: 1.2,
      steerResponse: 6,
      drag: 0.4,
      rollFriction: 8,
      turnRadius: 6,
    };
  }
  return {
    maxSpeed: readNumber(value['maxSpeed'], 'handling.maxSpeed', issues, 100, { min: 1 }),
    accel: readNumber(value['accel'], 'handling.accel', issues, 30, { min: 0.1 }),
    brake: readNumber(value['brake'], 'handling.brake', issues, 60, { min: 0.1 }),
    steerRate: readNumber(value['steerRate'], 'handling.steerRate', issues, 1.2, { min: 0.01 }),
    steerResponse: readNumber(value['steerResponse'], 'handling.steerResponse', issues, 6, { min: 0.01 }),
    drag: readNumber(value['drag'], 'handling.drag', issues, 0.4, { min: 0 }),
    rollFriction: readNumber(value['rollFriction'], 'handling.rollFriction', issues, 8, { min: 0 }),
    turnRadius: readNumber(value['turnRadius'], 'handling.turnRadius', issues, 6, { min: 0.5 }),
  };
}

function readSkinTargets(value: unknown, issues: string[]): VehicleSkinTargets {
  if (!isRecord(value)) {
    issues.push('skinTargets: required object');
    return { body: [], wheels: [] };
  }
  return {
    body: readStringArray(value['body'], 'skinTargets.body', issues),
    wheels: readStringArray(value['wheels'], 'skinTargets.wheels', issues),
  };
}

function readCamera(value: unknown, issues: string[]): VehicleCameraConfig {
  if (!isRecord(value)) {
    issues.push('camera: required object');
    return { distance: 7, height: 3.2, lookAhead: 3, fov: 60 };
  }
  return {
    distance: readNumber(value['distance'], 'camera.distance', issues, 7, { min: 1 }),
    height: readNumber(value['height'], 'camera.height', issues, 3.2, { min: 0.2 }),
    lookAhead: readNumber(value['lookAhead'], 'camera.lookAhead', issues, 3, { min: 0 }),
    fov: readNumber(value['fov'], 'camera.fov', issues, 60, { min: 20, max: 110 }),
  };
}

/**
 * Upgrades legacy vehicle payloads to schemaVersion 1.
 *
 * - v1 returned untouched
 * - v0 (or missing version) maps `modelPath`->`model`, `topSpeed`->`handling.maxSpeed`,
 *   `acceleration`->`handling.accel`, ... and fills missing groups with defaults
 * - future versions throw
 */
export function migrateVehicle(raw: unknown): unknown {
  if (!isRecord(raw)) return raw;
  const version = isFiniteNumber(raw['schemaVersion']) ? raw['schemaVersion'] : 0;
  if (version === 1) return raw;
  if (version > 1) {
    throw new VehicleValidationError(String(raw['id'] ?? ''), [
      `schemaVersion: unsupported version ${version}`,
    ]);
  }

  const legacyHandling = isRecord(raw['handling']) ? raw['handling'] : {};
  const migratedHandling = {
    maxSpeed: raw['topSpeed'] ?? legacyHandling['maxSpeed'],
    accel: raw['acceleration'] ?? legacyHandling['accel'],
    brake: raw['braking'] ?? legacyHandling['brake'],
    steerRate: raw['steerRate'] ?? legacyHandling['steerRate'],
    steerResponse: raw['steerResponse'] ?? legacyHandling['steerResponse'],
    drag: raw['drag'] ?? legacyHandling['drag'],
    rollFriction: raw['rollFriction'] ?? legacyHandling['rollFriction'],
    turnRadius: raw['turnRadius'] ?? legacyHandling['turnRadius'],
  };

  const legacyCollider = isRecord(raw['collider']) ? raw['collider'] : {};

  return {
    schemaVersion: 1,
    id: raw['id'] ?? raw['vehicleId'],
    name: raw['name'] ?? raw['title'],
    model: raw['model'] ?? raw['modelPath'] ?? 'car_hero',
    collider: {
      type: legacyCollider['type'] ?? 'box',
      centerOffset: legacyCollider['centerOffset'] ?? [0, 0.75, 0],
      size: legacyCollider['size'] ?? legacyCollider['dimensions'],
    },
    handling: migratedHandling,
    skinTargets: raw['skinTargets'] ?? { body: [], wheels: [] },
    camera: raw['camera'] ?? { distance: 7, height: 3.2, lookAhead: 3, fov: 60 },
    placeholder: raw['placeholder'] ?? true,
  };
}

/** Validates one raw vehicle payload. Throws `VehicleValidationError`. */
export function validateVehicle(raw: unknown): VehicleDef {
  if (!isRecord(raw)) {
    throw new VehicleValidationError('unknown', ['vehicle: expected an object']);
  }

  const issues: string[] = [];
  const id = readString(raw['id'], 'id', issues, '');

  let placeholder = true;
  if (typeof raw['placeholder'] === 'boolean') {
    placeholder = raw['placeholder'];
  } else {
    issues.push('placeholder: required boolean');
  }

  const def: VehicleDef = {
    schemaVersion: 1,
    id,
    name: readString(raw['name'], 'name', issues, ''),
    model: readString(raw['model'], 'model', issues, 'car_hero'),
    collider: readCollider(raw['collider'], issues),
    handling: readHandling(raw['handling'], issues),
    skinTargets: readSkinTargets(raw['skinTargets'], issues),
    camera: readCamera(raw['camera'], issues),
    placeholder,
  };

  if (issues.length > 0) throw new VehicleValidationError(id, issues);
  return def;
}

/** Migrates then validates. */
export function loadVehicleDefinition(raw: unknown): VehicleDef {
  return validateVehicle(migrateVehicle(raw));
}

const DEFAULT_VEHICLES: readonly unknown[] = [
  compactGreenSedan as unknown,
  sportRed as unknown,
  pickupTarp as unknown,
  truckCargo as unknown,
  suv4Door as unknown,
  suvTwoDoor as unknown,
];

export interface JsonVehicleRepositoryOptions {
  /** Override the bundled list (tests). */
  vehicles?: readonly unknown[];
}

/** Bundled-JSON vehicle repository (validates every entry, skips bad ones). */
export class JsonVehicleRepository implements VehicleRepository {
  private readonly byId = new Map<string, VehicleDef>();

  constructor(options: JsonVehicleRepositoryOptions = {}) {
    for (const raw of options.vehicles ?? DEFAULT_VEHICLES) {
      try {
        const def = loadVehicleDefinition(raw);
        this.byId.set(def.id, def);
      } catch (error) {
        console.warn('[vehicles] skipping invalid vehicle definition', error);
      }
    }
  }

  async listVehicles(): Promise<VehicleDef[]> {
    return [...this.byId.values()];
  }

  async getVehicle(vehicleId: string): Promise<VehicleDef | null> {
    return this.byId.get(vehicleId) ?? null;
  }

  /** Synchronous lookup for builders that cannot await. */
  getVehicleSync(vehicleId: string): VehicleDef | null {
    return this.byId.get(vehicleId) ?? null;
  }
}
