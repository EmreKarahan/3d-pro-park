import type {
  Collider,
  ColliderShape,
  Environment,
  GameMap,
  MapIndexEntry,
  Objective,
  ParkingSpot,
  Prop,
  Rules,
  SpawnPoint,
  StarRules,
  Vec3Tuple,
} from './types';

/**
 * Pure map validation + migration.
 *
 * No JSON imports, no fetch, no Three.js: this module is fully unit-testable
 * in a node environment. `JsonMapRepository` layers I/O on top of it.
 */

export class MapValidationError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`map validation failed: ${issues.join('; ')}`);
    this.name = 'MapValidationError';
    this.issues = [...issues];
  }
}

export class MapNotFoundError extends Error {
  constructor(mapId: string) {
    super(`map "${mapId}" was not found locally and could not be fetched`);
    this.name = 'MapNotFoundError';
  }
}

/** Storage-agnostic map source consumed by the engine/UI. */
export interface MapRepository {
  listMaps(): Promise<MapIndexEntry[]>;
  getMap(mapId: string): Promise<GameMap>;
}

// ---------------------------------------------------------------------------
// Primitive readers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function readString(value: unknown, path: string, issues: string[], fallback: string): string {
  if (typeof value === 'string' && value.trim().length > 0) return value;
  issues.push(`${path}: required non-empty string`);
  return fallback;
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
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

function readOptionalNumber(value: unknown): number | null {
  return isFiniteNumber(value) ? value : null;
}

function readEnum<T extends string>(
  value: unknown,
  path: string,
  issues: string[],
  allowed: readonly T[],
  fallback: T,
): T {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  issues.push(`${path}: expected one of [${allowed.join(', ')}]`);
  return fallback;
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
  const [x, y, z] = vec;
  if (x <= 0 || y <= 0 || z <= 0) {
    issues.push(`${path}: components must be greater than 0`);
    return [...fallback];
  }
  return vec;
}

// ---------------------------------------------------------------------------
// Migration: schemaVersion 0 -> 1
// ---------------------------------------------------------------------------

function legacyObstacleToCollider(value: unknown, index: number): Collider {
  const raw = isRecord(value) ? value : {};
  const x = isFiniteNumber(raw['x']) ? raw['x'] : 0;
  const z = isFiniteNumber(raw['z']) ? raw['z'] : 0;
  const width = isFiniteNumber(raw['w']) ? raw['w'] : 1;
  const height = isFiniteNumber(raw['h']) ? raw['h'] : 1;
  const depth = isFiniteNumber(raw['d']) ? raw['d'] : 1;
  const rotationY = isFiniteNumber(raw['rotationY']) ? raw['rotationY'] : 0;

  return {
    id: typeof raw['id'] === 'string' ? raw['id'] : `obstacle_${index}`,
    shape: 'box',
    position: [x, height / 2, z],
    size: [width, height, depth],
    rotationY,
    solid: true,
    tag: 'obstacle',
  };
}

function legacyParkingToSpot(value: unknown): ParkingSpot {
  const raw = isRecord(value) ? value : {};
  const x = isFiniteNumber(raw['x']) ? raw['x'] : 0;
  const z = isFiniteNumber(raw['z']) ? raw['z'] : 0;
  return {
    id: typeof raw['id'] === 'string' ? raw['id'] : 'spot_legacy',
    position: [x, 0, z],
    rotationY: isFiniteNumber(raw['rotationY']) ? raw['rotationY'] : 0,
    size: {
      width: isFiniteNumber(raw['width']) ? raw['width'] : 3,
      depth: isFiniteNumber(raw['depth']) ? raw['depth'] : 5.5,
    },
  };
}

function legacyEnvironment(value: unknown): Partial<Environment> {
  const raw = isRecord(value) ? value : {};
  return {
    preset: raw['preset'] as Environment['preset'] | undefined,
    timeOfDay: isFiniteNumber(raw['timeOfDay']) ? raw['timeOfDay'] : 12,
    weather: 'clear',
    ground: {
      size: 120,
      gridDivisions: 60,
      color: '#2f3640',
    },
    fog: raw['fog'] === true,
  };
}

/**
 * Upgrades a raw map payload to schemaVersion 1.
 *
 * - version 1 is returned untouched
 * - version 0 (or a missing version) is converted from the legacy shape
 *   (`mapId`/`title`/`start`/`lighting`/`obstacles`/`parking`)
 * - future versions throw instead of silently mis-parsing
 */
export function migrateMap(raw: unknown): unknown {
  if (!isRecord(raw)) return raw;

  const version = isFiniteNumber(raw['schemaVersion']) ? raw['schemaVersion'] : 0;
  if (version === 1) return raw;
  if (version > 1) {
    throw new MapValidationError([`schemaVersion: unsupported version ${version}`]);
  }

  const obstacles = Array.isArray(raw['obstacles']) ? raw['obstacles'] : [];
  const legacySpawn = isRecord(raw['start']) ? raw['start'] : null;
  const spawn: SpawnPoint = {
    position: legacySpawn ? readVec3Loose(legacySpawn['position']) : [0, 0, 0],
    rotationY: legacySpawn && isFiniteNumber(legacySpawn['rotationY']) ? legacySpawn['rotationY'] : 0,
  };

  const environmentSource = isRecord(raw['environment']) ? raw['environment'] : raw['lighting'];

  const migrated: Record<string, unknown> = {
    schemaVersion: 1,
    id: raw['id'] ?? raw['mapId'],
    name: raw['name'] ?? raw['title'] ?? raw['mapId'] ?? raw['id'],
    description: typeof raw['description'] === 'string' ? raw['description'] : '',
    spawn: raw['spawn'] ?? spawn,
    environment: raw['environment'] ?? legacyEnvironment(environmentSource),
    colliders:
      raw['colliders'] ??
      obstacles.map((obstacle, index) => legacyObstacleToCollider(obstacle, index)),
    props: raw['props'] ?? [],
    objective:
      raw['objective'] ??
      {
        type: 'parking',
        parkingSpot: legacyParkingToSpot(raw['parking']),
        timeLimitSeconds: isFiniteNumber(raw['timeLimit']) ? raw['timeLimit'] : null,
      },
    rules: raw['rules'] ?? { starConfig: null, maxCollisions: null, failOnCollision: false },
  };

  return migrated;
}

function readVec3Loose(value: unknown): Vec3Tuple {
  if (Array.isArray(value) && value.length === 3) {
    const [x, y, z] = value;
    if (isFiniteNumber(x) && isFiniteNumber(y) && isFiniteNumber(z)) return [x, y, z];
  }
  if (isRecord(value)) {
    const { x, y, z } = value;
    if (isFiniteNumber(x) && isFiniteNumber(y) && isFiniteNumber(z)) return [x, y, z];
  }
  return [0, 0, 0];
}

// ---------------------------------------------------------------------------
// Parsing / validation
// ---------------------------------------------------------------------------

function readSpawn(value: unknown, issues: string[]): SpawnPoint {
  if (!isRecord(value)) {
    issues.push('spawn: required object');
    return { position: [0, 0, 0], rotationY: 0 };
  }
  return {
    position: readVec3(value['position'], 'spawn.position', issues),
    rotationY: readNumber(value['rotationY'], 'spawn.rotationY', issues, 0),
  };
}

function readEnvironment(value: unknown, issues: string[]): Environment {
  if (!isRecord(value)) {
    issues.push('environment: required object');
    return {
      preset: 'day',
      timeOfDay: 12,
      weather: 'clear',
      ground: { size: 120, gridDivisions: 60, color: '#2f3640' },
      fog: false,
    };
  }

  const groundRaw = isRecord(value['ground']) ? value['ground'] : null;
  if (!groundRaw) issues.push('environment.ground: required object');

  return {
    preset: readEnum(
      value['preset'],
      'environment.preset',
      issues,
      ['day', 'dusk', 'night', 'nite', 'overcast'] as const,
      'day',
    ),
    timeOfDay: readNumber(value['timeOfDay'], 'environment.timeOfDay', issues, 12, { min: 0, max: 24 }),
    weather: readEnum(value['weather'], 'environment.weather', issues, ['clear', 'rain', 'fog'] as const, 'clear'),
    ground: {
      size: readNumber(groundRaw?.['size'], 'environment.ground.size', issues, 120, { min: 1 }),
      gridDivisions: readNumber(groundRaw?.['gridDivisions'], 'environment.ground.gridDivisions', issues, 60, { min: 1 }),
      color:
        typeof groundRaw?.['color'] === 'string' && groundRaw['color'].length > 0
          ? groundRaw['color']
          : '#2f3640',
      textureId: readOptionalString(groundRaw?.['textureId']),
      base:
        groundRaw?.['base'] === 'grass' || groundRaw?.['base'] === 'asphalt'
          ? groundRaw['base']
          : undefined,
    },
    fog: typeof value['fog'] === 'boolean' ? value['fog'] : false,
    showGrid: typeof value['showGrid'] === 'boolean' ? value['showGrid'] : undefined,
    groundNoise: typeof value['groundNoise'] === 'boolean' ? value['groundNoise'] : false,
  };
}

function readColliders(value: unknown, issues: string[]): Collider[] {
  if (!Array.isArray(value)) {
    issues.push('colliders: required array');
    return [];
  }

  const colliders: Collider[] = [];
  value.forEach((entry, index) => {
    const path = `colliders[${index}]`;
    if (!isRecord(entry)) {
      issues.push(`${path}: expected object`);
      return;
    }
    const shape: ColliderShape = readEnum(
      entry['shape'],
      `${path}.shape`,
      issues,
      ['box', 'cylinder'] as const,
      'box',
    );
    colliders.push({
      id: readString(entry['id'], `${path}.id`, issues, `collider_${index}`),
      shape,
      position: readVec3(entry['position'], `${path}.position`, issues),
      size: readPositiveVec3(entry['size'], `${path}.size`, issues, [1, 1, 1]),
      rotationY: readNumber(entry['rotationY'], `${path}.rotationY`, issues, 0),
      solid: typeof entry['solid'] === 'boolean' ? entry['solid'] : true,
      tag: readOptionalString(entry['tag']) ?? 'collider',
    });
  });
  return colliders;
}

function readProps(value: unknown, issues: string[]): Prop[] {
  if (!Array.isArray(value)) {
    issues.push('props: required array');
    return [];
  }

  const props: Prop[] = [];
  value.forEach((entry, index) => {
    const path = `props[${index}]`;
    if (!isRecord(entry)) {
      issues.push(`${path}: expected object`);
      return;
    }
    props.push({
      id: readString(entry['id'], `${path}.id`, issues, `prop_${index}`),
      prefabId: readString(entry['prefabId'], `${path}.prefabId`, issues, ''),
      position: readVec3(entry['position'], `${path}.position`, issues),
      rotationY: readNumber(entry['rotationY'], `${path}.rotationY`, issues, 0),
      scale: readPositiveVec3(entry['scale'], `${path}.scale`, issues, [1, 1, 1]),
      colliderId: readOptionalString(entry['colliderId']),
      assetId: readOptionalString(entry['assetId']),
    });
  });
  return props;
}

function readParkingSpot(value: unknown, issues: string[]): ParkingSpot {
  if (!isRecord(value)) {
    issues.push('objective.parkingSpot: required object');
    return { id: 'spot_0', position: [0, 0, 0], rotationY: 0, size: { width: 3, depth: 5.5 } };
  }
  const sizeRaw = isRecord(value['size']) ? value['size'] : null;
  if (!sizeRaw) issues.push('objective.parkingSpot.size: required object');

  return {
    id: readString(value['id'], 'objective.parkingSpot.id', issues, 'spot_0'),
    position: readVec3(value['position'], 'objective.parkingSpot.position', issues),
    rotationY: readNumber(value['rotationY'], 'objective.parkingSpot.rotationY', issues, 0),
    size: {
      width: readNumber(sizeRaw?.['width'], 'objective.parkingSpot.size.width', issues, 3, { min: 0.5 }),
      depth: readNumber(sizeRaw?.['depth'], 'objective.parkingSpot.size.depth', issues, 5.5, { min: 0.5 }),
    },
  };
}

function readObjective(value: unknown, issues: string[]): Objective {
  if (!isRecord(value)) {
    issues.push('objective: required object');
    return {
      type: 'parking',
      parkingSpot: { id: 'spot_0', position: [0, 0, 0], rotationY: 0, size: { width: 3, depth: 5.5 } },
      timeLimitSeconds: null,
    };
  }
  const objective: Objective = {
    type: readEnum(value['type'], 'objective.type', issues, ['parking'] as const, 'parking'),
    parkingSpot: readParkingSpot(value['parkingSpot'], issues),
    timeLimitSeconds: readOptionalNumber(value['timeLimitSeconds']),
  };

  // Optional per-map difficulty overrides (absent keeps the engine defaults).
  if (isFiniteNumber(value['posTolerance'])) {
    objective.posTolerance = readNumber(
      value['posTolerance'],
      'objective.posTolerance',
      issues,
      1,
      { min: 0.1 },
    );
  }
  if (isFiniteNumber(value['angleToleranceDeg'])) {
    objective.angleToleranceDeg = readNumber(
      value['angleToleranceDeg'],
      'objective.angleToleranceDeg',
      issues,
      25,
      { min: 1, max: 90 },
    );
  }
  if (isFiniteNumber(value['requiredSecondsInside'])) {
    objective.requiredSecondsInside = readNumber(
      value['requiredSecondsInside'],
      'objective.requiredSecondsInside',
      issues,
      2,
      { min: 0.1 },
    );
  }

  return objective;
}

function readStarRules(value: unknown, issues: string[]): StarRules | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) {
    issues.push('rules.starConfig: expected object or null');
    return null;
  }
  return {
    threeStarTime: readNumber(value['threeStarTime'], 'rules.starConfig.threeStarTime', issues, 45, { min: 1 }),
    twoStarTime: readNumber(value['twoStarTime'], 'rules.starConfig.twoStarTime', issues, 60, { min: 1 }),
    oneStarTime: readNumber(value['oneStarTime'], 'rules.starConfig.oneStarTime', issues, 90, { min: 1 }),
    freeCollisions: readNumber(value['freeCollisions'], 'rules.starConfig.freeCollisions', issues, 0, { min: 0 }),
    collisionPenalty: readNumber(value['collisionPenalty'], 'rules.starConfig.collisionPenalty', issues, 1, { min: 0 }),
    minimumStars: readNumber(value['minimumStars'], 'rules.starConfig.minimumStars', issues, 1, { min: 0, max: 3 }),
  };
}

function readRules(value: unknown, issues: string[]): Rules {
  if (!isRecord(value)) {
    issues.push('rules: required object');
    return { starConfig: null, maxCollisions: null, failOnCollision: false };
  }
  return {
    starConfig: readStarRules(value['starConfig'], issues),
    maxCollisions: readOptionalNumber(value['maxCollisions']),
    failOnCollision: typeof value['failOnCollision'] === 'boolean' ? value['failOnCollision'] : false,
  };
}

interface ParsedMap {
  map: GameMap;
  issues: string[];
}

function parseMap(raw: unknown): ParsedMap {
  const issues: string[] = [];
  if (!isRecord(raw)) {
    return {
      issues: ['map: expected an object'],
      map: {
        schemaVersion: 1,
        id: '',
        name: '',
        description: '',
        spawn: { position: [0, 0, 0], rotationY: 0 },
        environment: {
          preset: 'day',
          timeOfDay: 12,
          weather: 'clear',
          ground: { size: 120, gridDivisions: 60, color: '#2f3640' },
          fog: false,
        },
        colliders: [],
        props: [],
        objective: {
          type: 'parking',
          parkingSpot: { id: 'spot_0', position: [0, 0, 0], rotationY: 0, size: { width: 3, depth: 5.5 } },
          timeLimitSeconds: null,
        },
        rules: { starConfig: null, maxCollisions: null, failOnCollision: false },
      },
    };
  }

  return {
    issues,
    map: {
      schemaVersion: 1,
      id: readString(raw['id'], 'id', issues, ''),
      name: readString(raw['name'], 'name', issues, ''),
      description: typeof raw['description'] === 'string' ? raw['description'] : '',
      spawn: readSpawn(raw['spawn'], issues),
      environment: readEnvironment(raw['environment'], issues),
      colliders: readColliders(raw['colliders'], issues),
      props: readProps(raw['props'], issues),
      objective: readObjective(raw['objective'], issues),
      rules: readRules(raw['rules'], issues),
    },
  };
}

/**
 * Migrates (if needed) then validates a raw map payload.
 *
 * @throws {MapValidationError} when any required field is missing or invalid.
 */
export function validateMap(raw: unknown): GameMap {
  const migrated = migrateMap(raw);
  const { map, issues } = parseMap(migrated);
  if (issues.length > 0) throw new MapValidationError(issues);
  return map;
}

/** Non-throwing variant for tooling/editor previews. */
export function tryValidateMap(raw: unknown): { map: GameMap | null; issues: string[] } {
  try {
    return { map: validateMap(raw), issues: [] };
  } catch (error) {
    if (error instanceof MapValidationError) return { map: null, issues: [...error.issues] };
    return { map: null, issues: [error instanceof Error ? error.message : String(error)] };
  }
}
