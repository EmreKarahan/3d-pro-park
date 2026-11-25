import type {
  Collider,
  GameMap,
  MapPreset,
  Prop,
  StarRules,
  Vec3Tuple,
} from './types';

/**
 * Procedural level generator.
 *
 * Pure logic only: no Three.js, no DOM, no `fetch`. It turns a `LevelConfig`
 * into a plain `GameMap` that `validateMap()` accepts, so `MapBuilder`,
 * `CollisionSystem` and `ParkingObjective` need no special cases.
 *
 * Layout (FAZ 5.5 style, parameterised, low-poly):
 *
 *        -Z  north wall
 *            ┌──────── rear row (rows === 2, scenery) ────────┐
 *            │ curb (red/white)                               │
 *            │ [slot][slot][slot]   <- main row, target = mid │
 *            │ curb (grey) + grass patches + trees            │
 *            │ fence   ┌──── corridor (narrowing walls) ───┐  │
 *            │         │  dashed centre line              │  │
 *            │ lamp    │  slalom pillars (alternating)    │  │
 *            │ tree    │                                 │  │
 *            │         └────────── spawn (far end) ───────┘  │
 *        +Z  south wall
 */

export interface LevelConfig {
  /** 1..50, used as `level_00N`. */
  id: number;
  /** Visible level name (Turkish). */
  name: string;
  /** Stalls in the main parking row. */
  slots: number;
  /** 1 = single row, 2 = extra scenery row behind the curb. */
  rows: 1 | 2;
  /** Drivable corridor width in world units (>= 3.4). */
  corridorWidth: number;
  /** Slalom obstacles between spawn and the bay. */
  obstacleCount: number;
  treeCount: number;
  lampCount: number;
  /** Parked cars in the row (target stall always stays free). */
  parkedCount: number;
  angleToleranceDeg: number;
  posTolerance: number;
  requiredSeconds: number;
  timeLimit: number;
  preset: MapPreset;
  /** Deterministic placement seed. */
  colliderSeed: number;
}

/** Car half width + margin: the corridor must never be narrower than this. */
export const CAR_WIDTH = 1.85;
export const MIN_CORRIDOR = 3.4;
const PILLAR_SIZE = 1;
/** Half the car's collider width. */
const CAR_WIDTH_HALF = CAR_WIDTH / 2;
/** Car centre window opens on the other side only past this offset. */
const WINDOW_OVERLAP_OFFSET = CAR_WIDTH_HALF + PILLAR_SIZE / 2;
export const SLOT_WIDTH = 2.6;
export const SLOT_DEPTH = 5.2;
/** Minimum Z distance between slalom pillars (must exceed the car length). */
const PILLAR_SPACING = 5;

/** Where the generated levels start/end. */
export const LEVEL_COUNT = 50;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Small deterministic PRNG (mulberry32) so a seed always yields one layout. */
function seededRandom(seed: number): () => number {
  let state = (seed >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function box(
  id: string,
  position: Vec3Tuple,
  size: Vec3Tuple,
  tag: string,
  solid = true,
): Collider {
  return { id, shape: 'box', position, size, rotationY: 0, solid, tag };
}

function prop(
  id: string,
  prefabId: string,
  position: Vec3Tuple,
  rotationY = 0,
  extra: Partial<Prop> = {},
): Prop {
  return { id, prefabId, position, rotationY, scale: [1, 1, 1], ...extra };
}

function starRulesFor(timeLimit: number): StarRules {
  return {
    threeStarTime: Math.max(10, Math.round(timeLimit * 0.5)),
    twoStarTime: Math.max(15, Math.round(timeLimit * 0.67)),
    oneStarTime: timeLimit,
    freeCollisions: 0,
    collisionPenalty: 1,
    minimumStars: 1,
  };
}

/**
 * Layout archetypes. Every one keeps obstacles hugging the corridor edges, so
 * the drivable gap stays at least `corridorWidth - PILLAR_SIZE` (always wider
 * than the car) while the *shape* of the challenge changes a lot.
 */
export type LevelLayout = 'slalom' | 'grid' | 'chicane' | 'spaced';

/** Deterministic archetype per level, cycling through all four. */
export function layoutForLevel(id: number): LevelLayout {
  switch (id % 4) {
    case 0:
      return 'slalom';
    case 1:
      return 'grid';
    case 2:
      return 'chicane';
    default:
      return 'spaced';
  }
}

/** Parked-car asset keys cycled for colour variety. */
const PARKED_ASSETS = [
  'prop_parked_sedan',
  'prop_parked_pickup',
  'prop_parked_truck',
  'prop_parked_suv4',
  'prop_parked_compact',
] as const;

/**
 * Builds a complete, validated-ready map from `config`.
 * Deterministic: same config ⇒ same map (seed-driven placement).
 */
export function generateMap(config: LevelConfig): GameMap {
  const random = seededRandom(config.colliderSeed);
  const id = `level_${String(config.id).padStart(3, '0')}`;

  const corridorWidth = Math.max(MIN_CORRIDOR, config.corridorWidth);
  const halfCorridor = corridorWidth / 2;

  const mainRowWidth = config.slots * SLOT_WIDTH;
  const bayHalfWidth = Math.max(mainRowWidth / 2 + 2.4, halfCorridor + 2.4);

  // --- Z layout ------------------------------------------------------------
  const targetZ = 0;
  const mainCurbZ = targetZ - SLOT_DEPTH / 2 - 0.8;
  const hasRearRow = config.rows === 2;
  const rearZ = mainCurbZ - 3.2;
  const rearCurbZ = rearZ - SLOT_DEPTH / 2 - 0.8;
  const minZ = (hasRearRow ? rearCurbZ : mainCurbZ) - 3;

  const corridorStartZ = targetZ + SLOT_DEPTH / 2 + 2.2;
  /**
   * Pillars are spaced at least `PILLAR_SPACING` apart in Z. The car is 4.3
   * long, so a tighter spacing would squeeze it between two pillars placed on
   * opposite sides — that is what makes a corridor genuinely impassable.
   */
  const corridorLength = clamp(12 + config.obstacleCount * PILLAR_SPACING, 18, 82);
  const spawnZ = corridorStartZ + corridorLength;
  const maxZ = spawnZ + 4.5;
  const centerZ = (maxZ + minZ) / 2;
  const mapLength = maxZ - minZ;

  const colliders: Collider[] = [];
  const props: Prop[] = [];

  // --- outer walls ---------------------------------------------------------
  colliders.push(
    box('wall_north', [0, 1.5, minZ - 0.5], [bayHalfWidth * 2 + 2, 3, 1], 'boundary'),
    box('wall_south', [0, 1.5, maxZ + 0.5], [bayHalfWidth * 2 + 2, 3, 1], 'boundary'),
    box('wall_east', [bayHalfWidth + 0.5, 1.5, centerZ], [1, 3, mapLength + 2], 'boundary'),
    box('wall_west', [-bayHalfWidth - 0.5, 1.5, centerZ], [1, 3, mapLength + 2], 'boundary'),
  );

  // --- corridor narrowing walls -------------------------------------------
  const narrowHalf = halfCorridor + 0.25;
  const narrowLength = Math.max(1, maxZ - corridorStartZ);
  const narrowZ = (corridorStartZ + maxZ) / 2;
  colliders.push(
    box('corridor_east', [narrowHalf, 1.5, narrowZ], [0.5, 3, narrowLength], 'boundary'),
    box('corridor_west', [-narrowHalf, 1.5, narrowZ], [0.5, 3, narrowLength], 'boundary'),
    // Side walls fill the gap between the corridor and the outer boundary.
  );

  // --- main parking row ----------------------------------------------------
  const firstSlotX = -mainRowWidth / 2 + SLOT_WIDTH / 2;
  const targetSlot = Math.floor(config.slots / 2);
  const targetX = firstSlotX + targetSlot * SLOT_WIDTH;

  for (let slot = 0; slot <= config.slots; slot += 1) {
    const lineX = -mainRowWidth / 2 + slot * SLOT_WIDTH;
    props.push(prop(`line_main_${slot}`, 'parking_line', [lineX, 0, targetZ]));
    colliders.push(
      box(`line_main_${slot}`, [lineX, 0.02, targetZ], [0.12, 0.04, SLOT_DEPTH], 'line', false),
    );
  }

  // Grey curb behind the main row.
  props.push(
    prop('curb_main', 'curb', [0, 0, mainCurbZ], 0, { colliderId: 'curb_main' }),
  );
  colliders.push(box('curb_main', [0, 0.25, mainCurbZ], [mainRowWidth + 1.6, 0.5, 1.2], 'curb'));

  // --- optional rear scenery row ------------------------------------------
  if (hasRearRow) {
    for (let slot = 0; slot <= config.slots; slot += 1) {
      const lineX = -mainRowWidth / 2 + slot * SLOT_WIDTH;
      props.push(prop(`line_rear_${slot}`, 'parking_line', [lineX, 0, rearZ], Math.PI));
      colliders.push(
        box(`line_rear_${slot}`, [lineX, 0.02, rearZ], [0.12, 0.04, SLOT_DEPTH], 'line', false),
      );
    }
    props.push(
      prop('curb_rear', 'curb_redwhite', [0, 0, rearCurbZ], 0, { colliderId: 'curb_rear' }),
    );
    colliders.push(
      box('curb_rear', [0, 0.25, rearCurbZ], [mainRowWidth + 1.6, 0.5, 1.2], 'curb'),
    );
  }

  // --- parked cars: the parking row is busy with traffic -------------------
  // Target stall always stays empty; everything else can be occupied.
  const freeStalls: Array<{ x: number; z: number; rotation: number }> = [];
  for (let slot = 0; slot < config.slots; slot += 1) {
    if (slot === targetSlot) continue;
    freeStalls.push({ x: firstSlotX + slot * SLOT_WIDTH, z: targetZ, rotation: 0 });
  }
  if (hasRearRow) {
    for (let slot = 0; slot < config.slots; slot += 1) {
      if (slot === targetSlot) continue;
      freeStalls.push({ x: firstSlotX + slot * SLOT_WIDTH, z: rearZ, rotation: Math.PI });
    }
  }

  const parkedTotal = Math.min(config.parkedCount, freeStalls.length);
  for (let index = 0; index < parkedTotal; index += 1) {
    const stall = freeStalls[index];
    if (!stall) break;
    const assetId = PARKED_ASSETS[index % PARKED_ASSETS.length];
    props.push(
      prop(`parked_${index}`, 'parked_sedan', [stall.x, 0, stall.z], stall.rotation, {
        assetId,
        colliderId: `parked_${index}`,
      }),
    );
    colliders.push(
      box(`parked_${index}`, [stall.x, 0.75, stall.z], [1.95, 1.5, 4.4], 'vehicle'),
    );
  }

  // --- slalom / grid / chicane / spaced obstacles --------------------------
  const obstacleStart = corridorStartZ + 2;
  const obstacleEnd = Math.max(obstacleStart + 1, spawnZ - 5);
  const obstacleSpan = obstacleEnd - obstacleStart;
  const layout = layoutForLevel(config.id);

  /**
   * Pillar placement must be both passable and steerable.
   *
   * A pillar at `x` on the +side occupies `[x-0.5, x+0.5]`, so the car centre
   * window is `[0.925 - halfCorridor, x - 1.425]` — and mirrored on the other
   * side. Two opposite-side windows overlap only when `x >= 1.425`; then the car
   * can weave with normal steering. On narrower corridors we therefore keep
   * pillars on the same side in runs of two (chicane), which needs half the
   * lateral swing per metre travelled.
   */
  const maxOffset = Math.max(0, halfCorridor - PILLAR_SIZE / 2);
  const windowOverlap = maxOffset >= WINDOW_OVERLAP_OFFSET;
  const runLength = windowOverlap ? 1 : 2;
  /** Gate (pair) layout needs a gap wider than the car between two pillars. */
  const gateFits = 2 * (maxOffset - PILLAR_SIZE / 2) >= CAR_WIDTH + 0.5;
  const effectiveLayout: LevelLayout = layout === 'grid' && !gateFits ? 'chicane' : layout;

  for (let index = 0; index < config.obstacleCount; index += 1) {
    const ratio = config.obstacleCount === 1 ? 0.5 : (index + 0.5) / config.obstacleCount;
    let z = clamp(obstacleStart + ratio * obstacleSpan, obstacleStart, obstacleEnd);
    let offset = maxOffset;
    let side: 1 | -1 = Math.floor(index / runLength) % 2 === 0 ? 1 : -1;

    switch (effectiveLayout) {
      case 'grid':
        // Gate: two pillars at the same depth leaving a passable gap between.
        z = clamp(
          obstacleStart + (Math.floor(index / 2) + 0.5) * (obstacleSpan / Math.max(1, Math.ceil(config.obstacleCount / 2))),
          obstacleStart,
          obstacleEnd,
        );
        break;
      case 'spaced':
        // Same geometry as slalom, with a small organic drift towards centre.
        offset = Math.max(maxOffset * 0.82, WINDOW_OVERLAP_OFFSET);
        break;
      default:
        break;
    }

    const x = side * Math.max(0, offset);
    props.push(prop(`pillar_${index}`, 'pillar', [x, 0, z]));
    colliders.push(
      box(`pillar_${index}`, [x, 1.6, z], [PILLAR_SIZE, 3.2, PILLAR_SIZE], 'obstacle'),
    );
  }

  // --- traffic cones lining the bay entrance (decoration, no collider) -----
  const coneCount = Math.min(6, Math.round(1 + config.id / 8));
  for (let index = 0; index < coneCount; index += 1) {
    const t = coneCount === 1 ? 0.5 : index / (coneCount - 1);
    const x = -mainRowWidth / 2 + t * mainRowWidth;
    props.push(prop(`cone_${index}`, 'traffic_cone', [x, 0, corridorStartZ - 0.8]));
  }

  // --- dashed centre line down the corridor --------------------------------
  const dashCount = Math.max(2, Math.round(corridorLength / 4));
  for (let index = 0; index < dashCount; index += 1) {
    const z = corridorStartZ + 2 + index * ((corridorLength - 3) / dashCount);
    props.push(prop(`dash_${index}`, 'line_dashed', [0, 0, z]));
  }

  // --- grass patches + trees + lamps (decoration, no colliders) ------------
  const grassZ = mainCurbZ - 10;
  props.push(
    prop('grass_w', 'grass_patch', [-bayHalfWidth + 4.2, 0, grassZ]),
    prop('grass_e', 'grass_patch', [bayHalfWidth - 4.2, 0, grassZ]),
  );

  for (let index = 0; index < config.treeCount; index += 1) {
    const side = index % 2 === 0 ? 1 : -1;
    const row = Math.floor(index / 2);
    const x = side * (bayHalfWidth - 1.6);
    const z = mainCurbZ - 4 - row * 4.5 - random() * 1.2;
    props.push(prop(`tree_${index}`, 'tree', [x, 0, z]));
  }

  for (let index = 0; index < config.lampCount; index += 1) {
    const side = index % 2 === 0 ? 1 : -1;
    const x = side * (bayHalfWidth - 1.1);
    const z = corridorStartZ + 1.5 + (index / Math.max(1, config.lampCount)) * (corridorLength - 2);
    props.push(prop(`lamp_${index}`, 'streetlamp', [x, 0, z]));
  }

  // --- perimeter fence + blocks --------------------------------------------
  props.push(
    prop('fence_w', 'fence', [-bayHalfWidth + 0.9, 0, targetZ - 1.5], Math.PI / 2, { colliderId: 'fence_w' }),
    prop('fence_e', 'fence', [bayHalfWidth - 0.9, 0, targetZ - 1.5], Math.PI / 2, { colliderId: 'fence_e' }),
  );
  colliders.push(
    box('fence_w', [-bayHalfWidth + 0.9, 0.8, targetZ - 1.5], [6, 1.6, 0.35], 'block'),
    box('fence_e', [bayHalfWidth - 0.9, 0.8, targetZ - 1.5], [6, 1.6, 0.35], 'block'),
  );

  const blockX = bayHalfWidth - 2.2;
  const blockZ = hasRearRow ? rearCurbZ - 2.6 : mainCurbZ - 2.6;
  props.push(
    prop('block_w', 'block_building', [-blockX, 0, blockZ], 0, { colliderId: 'block_w' }),
    prop('block_e', 'block_building', [blockX, 0, blockZ], 0, { colliderId: 'block_e' }),
  );
  colliders.push(
    box('block_w', [-blockX, 2, blockZ], [3, 4, 3], 'block'),
    box('block_e', [blockX, 2, blockZ], [3, 4, 3], 'block'),
  );

  // --- environment ---------------------------------------------------------
  const useGrassBase = config.id % 3 === 0;

  return {
    schemaVersion: 1,
    id,
    name: config.name,
    description: `Üretilmiş park görevi ${config.id}/50 · koridor ${round(corridorWidth, 1)}m · ${config.parkedCount} parklı araç.`,
    spawn: { position: [0, 0, spawnZ], rotationY: 0 },
    environment: {
      preset: config.preset,
      timeOfDay: config.preset === 'night' ? 22 : config.preset === 'dusk' ? 19 : 11,
      weather: 'clear',
      ground: {
        size: Math.max(70, Math.round(mapLength * 2 + bayHalfWidth * 2) + 20),
        gridDivisions: 40,
        color: '#2b2b2b',
        textureId: 'tex_ground_asphalt',
        base: useGrassBase ? 'grass' : 'asphalt',
      },
      fog: config.preset !== 'day',
      showGrid: false,
      groundNoise: !useGrassBase,
    },
    colliders,
    props,
    objective: {
      type: 'parking',
      parkingSpot: {
        id: `spot_${id}`,
        position: [targetX, 0, targetZ],
        rotationY: 0,
        size: { width: SLOT_WIDTH, depth: SLOT_DEPTH },
      },
      timeLimitSeconds: config.timeLimit,
      posTolerance: config.posTolerance,
      angleToleranceDeg: config.angleToleranceDeg,
      requiredSecondsInside: config.requiredSeconds,
    },
    rules: {
      starConfig: starRulesFor(config.timeLimit),
      maxCollisions: null,
      failOnCollision: false,
    },
  };
}

/** Parses `level_007` -> 7, anything else -> `null`. */
export function levelIndexFromId(mapId: string): number | null {
  const match = /^level_(\d{3})$/.exec(mapId);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

/** True for `level_001`..`level_050`. */
export function isLevelMapId(mapId: string): boolean {
  const index = levelIndexFromId(mapId);
  return index !== null && index >= 1 && index <= LEVEL_COUNT;
}
