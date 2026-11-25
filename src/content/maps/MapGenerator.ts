import type {
  Collider,
  GameMap,
  MapPreset,
  Prop,
  StarRules,
  Vec3Tuple,
} from './types';

/**
 * Procedural level generator — **regular mall parking lot**.
 *
 * Pure logic only: no Three.js, no DOM, no `fetch`. Output is a plain
 * `GameMap` that `validateMap()` accepts, so `MapBuilder`, `CollisionSystem`
 * and `ParkingObjective` need no special cases.
 *
 * Layout (top-down, -Z is "far", +Z is "near"):
 *
 *   ┌──────────────────────────── grass frame ────────────────────────────┐
 *   │ ┌───────────────── asphalt lot (drivable) ─────────────────────────┐│
 *   │ │  row 2 (back)   [s][s][s][s]  + curb_redwhite behind             ││
 *   │ │  row 1 (front)  [s][s][T][s]  + curb strip behind                ││
 *   │ │  ══════════ driving lane: cones + signs, grid aligned ═════════  ││
 *   │ │  row 1 (front)  [s][s][s][s]                                     ││
 *   │ │  row 2 (back)   [s][s][s][s]                                     ││
 *   │ └──────────────────────────────────────────────────────────────────┘│
 *   │  trees + street lamps in evenly spaced rows along the grass edge    │
 *   └─────────────────────────────────────────────────────────────────────┘
 *
 * Everything the car can drive on is inside the asphalt rectangle; grass and
 * decoration live strictly outside it.
 */

export interface LevelConfig {
  /** 1..50, used as `level_00N`. */
  id: number;
  /** Visible level name (Turkish). */
  name: string;
  /** Stalls per side (each side of the lane). */
  slots: number;
  /** 1 = one stall row per side, 2 = two rows per side (back-to-back). */
  rows: 1 | 2;
  /** Drivable lane width in world units (>= 3.4). */
  corridorWidth: number;
  /** Cones/signs along the lane (grid aligned, never blocking). */
  obstacleCount: number;
  treeCount: number;
  lampCount: number;
  /** Parked cars in the stalls (target stall always stays free). */
  parkedCount: number;
  angleToleranceDeg: number;
  posTolerance: number;
  requiredSeconds: number;
  timeLimit: number;
  preset: MapPreset;
  /** Deterministic placement seed. */
  colliderSeed: number;
}

/** Car width: the lane must never be narrower than this + margin. */
export const CAR_WIDTH = 1.85;
export const MIN_CORRIDOR = 3.4;
/** Parking stall footprint. */
export const SLOT_WIDTH = 2.6;
export const SLOT_DEPTH = 5.2;
/** Width of the grey curb strip behind each stall row. */
const CURB_DEPTH = 0.9;
/** Grass frame thickness around the asphalt lot. */
const GRASS_MARGIN = 7;
/** Level count for the 1..50 progression. */
export const LEVEL_COUNT = 50;

/** Parked-car asset keys cycled for colour variety. */
const PARKED_ASSETS = [
  'prop_parked_sedan',
  'prop_parked_pickup',
  'prop_parked_truck',
  'prop_parked_suv4',
  'prop_parked_compact',
] as const;

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Deterministic PRNG (mulberry32): one seed ⇒ one layout. */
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

/** One parking stall in world space. */
interface Stall {
  x: number;
  z: number;
  /** Stall faces the lane: 0 for the +X side, PI for the -X side. */
  rotation: number;
  side: 1 | -1;
  row: number;
}

/**
 * Builds a complete, validated-ready map from `config`.
 * Deterministic: same config ⇒ same map (seed-driven timing of cones/trees).
 */
export function generateMap(config: LevelConfig): GameMap {
  const random = seededRandom(config.colliderSeed);
  const id = `level_${String(config.id).padStart(3, '0')}`;

  // --- dimensions ----------------------------------------------------------
  const laneWidth = Math.max(MIN_CORRIDOR, config.corridorWidth);
  const laneHalf = laneWidth / 2;
  const stallsPerSide = Math.max(2, config.slots);
  const rowsPerSide = config.rows;

  /** Total depth of the stall block on one side of the lane. */
  const blockDepth = rowsPerSide * SLOT_DEPTH + CURB_DEPTH;

  /** Stall rows run along Z, so their length is slots × SLOT_WIDTH. */
  const rowLength = stallsPerSide * SLOT_WIDTH;

  /** Lane runs along Z; give it room for the parked rows plus entry/exit. */
  const laneLength = Math.max(rowLength + 14, 20 + config.obstacleCount * 3.2);
  const laneStartZ = laneLength / 2;
  const laneEndZ = -laneLength / 2;

  /** Asphalt rectangle (the whole drivable area). */
  const lotHalfWidth = laneHalf + blockDepth;
  const lotHalfLength = laneLength / 2 + 5;
  const lotWidth = lotHalfWidth * 2;
  const lotLength = lotHalfLength * 2;

  /** Grass frame + outer boundary. */
  const frameHalfWidth = lotHalfWidth + GRASS_MARGIN;
  const frameHalfLength = lotHalfLength + GRASS_MARGIN;

  const colliders: Collider[] = [];
  const props: Prop[] = [];

  // --- asphalt lot slab + grass frame (visual) -----------------------------
  props.push(
    prop('lot_asphalt', 'lot_asphalt', [0, 0, 0], 0, {
      scale: [lotWidth, 1, lotLength],
    }),
    // Grass frame drawn as four strips around the slab (cheap, no holes).
    prop('grass_n', 'grass_patch', [0, 0, -(lotHalfLength + GRASS_MARGIN / 2)], 0, {
      scale: [lotWidth + GRASS_MARGIN * 2, 1, GRASS_MARGIN],
    }),
    prop('grass_s', 'grass_patch', [0, 0, lotHalfLength + GRASS_MARGIN / 2], 0, {
      scale: [lotWidth + GRASS_MARGIN * 2, 1, GRASS_MARGIN],
    }),
    prop('grass_w', 'grass_patch', [-(lotHalfWidth + GRASS_MARGIN / 2), 0, 0], 0, {
      scale: [GRASS_MARGIN, 1, lotLength],
    }),
    prop('grass_e', 'grass_patch', [lotHalfWidth + GRASS_MARGIN / 2, 0, 0], 0, {
      scale: [GRASS_MARGIN, 1, lotLength],
    }),
  );
  // --- outer boundary walls (invisible; sit on the grass frame) ------------
  colliders.push(
    box('wall_north', [0, 1.5, -frameHalfLength], [frameHalfWidth * 2, 3, 0.6], 'boundary'),
    box('wall_south', [0, 1.5, frameHalfLength], [frameHalfWidth * 2, 3, 0.6], 'boundary'),
    box('wall_east', [frameHalfWidth, 1.5, 0], [0.6, 3, frameHalfLength * 2], 'boundary'),
    box('wall_west', [-frameHalfWidth, 1.5, 0], [0.6, 3, frameHalfLength * 2], 'boundary'),
  );

  // --- stalls: two mirrored blocks along the lane --------------------------
  const stalls: Stall[] = [];
  const firstStallZ = rowLength / 2 - SLOT_WIDTH / 2;

  for (const side of [-1, 1] as const) {
    for (let row = 0; row < rowsPerSide; row += 1) {
      const x = side * (laneHalf + row * SLOT_DEPTH + SLOT_DEPTH / 2);
      for (let slot = 0; slot < stallsPerSide; slot += 1) {
        stalls.push({
          x,
          z: firstStallZ - slot * SLOT_WIDTH,
          // Cars park nose-in, i.e. facing away from the lane.
          rotation: side > 0 ? -Math.PI / 2 : Math.PI / 2,
          side,
          row,
        });
      }
    }
  }

  // Target: a middle stall in the front row on the left (-X) side.
  const frontRowStalls = stalls.filter((stall) => stall.side === -1 && stall.row === 0);
  const targetIndex = Math.floor(frontRowStalls.length / 2);
  const target = frontRowStalls[targetIndex]!;

  // --- white stall dividers (regular, equal spacing) -----------------------
  for (const side of [-1, 1] as const) {
    for (let slot = 0; slot <= stallsPerSide; slot += 1) {
      const z = rowLength / 2 - slot * SLOT_WIDTH;
      const x = side * (laneHalf + blockDepth / 2 - CURB_DEPTH / 2);
      const lineId = `line_${side > 0 ? 'e' : 'w'}_${slot}`;
      props.push(prop(lineId, 'parking_line', [x, 0, z], 0, { scale: [1, 1, 1] }));
      colliders.push(box(lineId, [x, 0.02, z], [blockDepth, 0.04, 0.12], 'line', false));
    }
  }

  // --- curbs: red/white at the lot edge, grey strip behind the stalls ------
  for (const side of [-1, 1] as const) {
    const outerX = side * (lotHalfWidth - CURB_DEPTH / 2);
    const curbId = `curb_${side > 0 ? 'e' : 'w'}`;
    props.push(
      // Runs along Z: rotate the X-aligned prefab 90° and stretch its length.
      prop(curbId, 'curb_redwhite', [outerX, 0, 0], Math.PI / 2, {
        scale: [lotLength / 12, 1, 1],
        colliderId: curbId,
      }),
    );
    colliders.push(box(curbId, [outerX, 0.25, 0], [CURB_DEPTH, 0.5, lotLength], 'curb'));
  }

  // Front/back lot edges get a low grey curb so the car cannot leave the slab.
  for (const zSign of [-1, 1] as const) {
    const z = zSign * (lotHalfLength - CURB_DEPTH / 2);
    const curbId = `curb_${zSign > 0 ? 's' : 'n'}`;
    props.push(
      prop(curbId, 'curb', [0, 0, z], 0, {
        scale: [lotWidth / 12, 1, 1],
        colliderId: curbId,
      }),
    );
    colliders.push(box(curbId, [0, 0.25, z], [lotWidth, 0.5, CURB_DEPTH], 'curb'));
  }

  // --- parked cars: regular, coloured, never on the target stall -----------
  const freeStalls = stalls.filter((stall) => stall !== target);
  const parkedTotal = Math.min(config.parkedCount, freeStalls.length);
  // Deterministic but spread across the lot: every other stall, then wrap.
  const stride = Math.max(1, Math.floor(freeStalls.length / Math.max(1, parkedTotal)));
  const parkedStalls: Stall[] = [];
  for (let i = 0; i < parkedTotal; i += 1) {
    const index = (i * stride + (i % 2 === 0 ? 0 : Math.floor(stride / 2))) % freeStalls.length;
    const stall = freeStalls[index];
    if (stall && !parkedStalls.includes(stall)) parkedStalls.push(stall);
  }
  // Fill any remainder sequentially so `parkedCount` is always honoured.
  for (const stall of freeStalls) {
    if (parkedStalls.length >= parkedTotal) break;
    if (!parkedStalls.includes(stall)) parkedStalls.push(stall);
  }

  parkedStalls.forEach((stall, index) => {
    const assetId = PARKED_ASSETS[index % PARKED_ASSETS.length];
    const propId = `parked_${index}`;
    props.push(
      prop(propId, 'parked_sedan', [stall.x, 0, stall.z], stall.rotation, {
        assetId,
        colliderId: propId,
      }),
    );
    // Stalls are perpendicular to the lane, so the car footprint is turned
    // 90°: length along X, width along Z. Keep the collider axis-aligned to
    // match `CollisionSystem`'s AABB approximation.
    colliders.push(box(propId, [stall.x, 0.75, stall.z], [4.3, 1.5, 1.9], 'vehicle'));
  });

  // --- lane: cones + signs in a regular, grid-aligned pattern --------------
  const conePairs = Math.max(1, Math.ceil(config.obstacleCount / 2));
  const coneSpanStart = laneEndZ + 6;
  const coneSpanEnd = laneStartZ - 6;
  const coneSpan = Math.max(1, coneSpanEnd - coneSpanStart);
  const coneX = Math.max(0, laneHalf - 0.55);

  for (let i = 0; i < config.obstacleCount; i += 1) {
    const pairIndex = Math.floor(i / 2);
    const zStep = coneSpan / Math.max(1, conePairs);
    const z = coneSpanStart + (pairIndex + 0.5) * zStep;
    const side = i % 2 === 0 ? 1 : -1;
    const coneId = `cone_${i}`;
    props.push(prop(coneId, 'traffic_cone', [side * coneX, 0, z]));
    // Cones are decorative but still reported to the collider list (non-solid).
    colliders.push(box(coneId, [side * coneX, 0.35, z], [0.45, 0.7, 0.45], 'cone', false));
  }

  // Signs at the lane entrance, mirrored, evenly spaced.
  const signZ = laneStartZ - 1.2;
  for (const side of [-1, 1] as const) {
    const signId = `sign_${side > 0 ? 'e' : 'w'}`;
    props.push(prop(signId, 'sign', [side * (laneHalf - 0.4), 0, signZ], side > 0 ? -0.3 : 0.3));
  }

  // Dashed centre line down the lane (regular spacing, no randomness).
  const dashCount = Math.max(2, Math.round(coneSpan / 6));
  for (let i = 0; i < dashCount; i += 1) {
    const z = coneSpanStart + (i + 0.5) * (coneSpan / dashCount);
    props.push(prop(`dash_${i}`, 'line_dashed', [0, 0, z]));
  }

  // --- trees + lamps: evenly spaced on the grass frame ---------------------
  const treeStep = (lotLength + GRASS_MARGIN * 2) / (config.treeCount + 1);
  for (let i = 0; i < config.treeCount; i += 1) {
    const z = -frameHalfLength + (i + 1) * treeStep;
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (lotHalfWidth + GRASS_MARGIN * 0.55);
    props.push(prop(`tree_${i}`, 'tree', [x, 0, z], random() * 0.4 - 0.2));
  }

  const lampStep = (lotLength + GRASS_MARGIN * 2) / (config.lampCount + 1);
  for (let i = 0; i < config.lampCount; i += 1) {
    const z = -frameHalfLength + (i + 1) * lampStep;
    const side = i % 2 === 0 ? 1 : -1;
    const x = side * (lotHalfWidth + GRASS_MARGIN * 0.35);
    props.push(prop(`lamp_${i}`, 'streetlamp', [x, 0, z]));
  }

  // Fence along the far and near grass edges (visual + solid perimeter).
  for (const zSign of [-1, 1] as const) {
    const fenceId = `fence_${zSign > 0 ? 's' : 'n'}`;
    const z = zSign * (frameHalfLength - 0.3);
    props.push(
      prop(fenceId, 'fence', [0, 0, z], Math.PI / 2, {
        scale: [1, 1, (frameHalfWidth * 2) / 6],
        colliderId: fenceId,
      }),
    );
    colliders.push(box(fenceId, [0, 0.8, z], [frameHalfWidth * 2, 1.6, 0.35], 'fence'));
  }

  // --- objective + environment --------------------------------------------
  const timeLimit = config.timeLimit;

  return {
    schemaVersion: 1,
    id,
    name: config.name,
    description: `Otopark ${config.id}/50 · ${stallsPerSide * rowsPerSide * 2} park yeri · şerit ${round(laneWidth, 1)} m.`,
    spawn: { position: [0, 0, laneStartZ], rotationY: 0 },
    environment: {
      preset: config.preset,
      timeOfDay: config.preset === 'night' ? 22 : config.preset === 'dusk' ? 19 : 11,
      weather: 'clear',
      ground: {
        size: Math.max(frameHalfWidth, frameHalfLength) * 2 + 20,
        gridDivisions: 40,
        // Grass frame base; the asphalt slab is drawn on top by the lot prop.
        color: '#3f6b32',
        base: 'grass',
        textureId: 'tex_ground_asphalt',
      },
      fog: config.preset !== 'day',
      showGrid: false,
      groundNoise: false,
    },
    colliders,
    props,
    objective: {
      type: 'parking',
      parkingSpot: {
        id: `spot_${id}`,
        position: [target.x, 0, target.z],
        rotationY: target.rotation,
        size: { width: SLOT_WIDTH, depth: SLOT_DEPTH },
      },
      timeLimitSeconds: timeLimit,
      posTolerance: config.posTolerance,
      angleToleranceDeg: config.angleToleranceDeg,
      requiredSecondsInside: config.requiredSeconds,
    },
    rules: {
      starConfig: starRulesFor(timeLimit),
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
