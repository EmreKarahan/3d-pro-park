import type {
  Collider,
  GameMap,
  MapPreset,
  Prop,
  StarRules,
  Vec3Tuple,
} from './types';
import { layoutForLevel, hasParkingStalls, type LayoutType } from './layoutTypes';

/**
 * Procedural level generator — regular parking lots with **varied layouts**.
 *
 * Pure logic only: no Three.js, no DOM, no `fetch`. Output is a plain
 * `GameMap` that `validateMap()` accepts, so `MapBuilder`, `CollisionSystem`
 * and `ParkingObjective` need no special cases.
 *
 * Every layout keeps the same discipline:
 * - one asphalt slab covering the whole drivable area (grass only outside),
 * - grass frame + red/white curb on the lot edges,
 * - regular white stall dividers, cones and a dashed centre line,
 * - trees + street lamps evenly spaced on the grass,
 * - parked cars in stalls (never on the target stall).
 *
 * What changes per layout is how the stalls are oriented and how the lane runs:
 *
 * | layoutType      | stalls                        | lane            |
 * |-----------------|-------------------------------|-----------------|
 * | `parallel`      | parallel to the lane          | straight        |
 * | `perpendicular` | 90° to the lane               | straight        |
 * | `angled`        | 45° to the lane               | straight        |
 * | `corridor`      | none (driving-only slalom)    | straight        |
 * | `l-shape`       | 90°, in a second arm          | turns a corner  |
 */

export interface LevelConfig {
  /** 1..50, used as `level_00N`. */
  id: number;
  /** Visible level name (Turkish). */
  name: string;
  /** Stall/lane arrangement (see `LayoutType`). */
  layoutType: LayoutType;
  /** Stalls per side (each side of the lane). */
  slots: number;
  /** 1 = one stall row per side, 2 = two rows per side (back-to-back). */
  rows: 1 | 2;
  /** Drivable lane width in world units (>= 3.4). */
  corridorWidth: number;
  /** Cones along the lane (grid aligned, never blocking). */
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
/** Parking stall footprint (parallel layout uses it as width × depth). */
export const SLOT_WIDTH = 2.6;
export const SLOT_DEPTH = 5.2;
/** Car body footprint used for parked-car colliders. */
const CAR_LENGTH = 4.3;
const CAR_BODY_WIDTH = 1.9;
/** Width of the curb strip at the lot edges. */
const CURB_DEPTH = 0.9;
/** Grass frame thickness around the asphalt lot. */
const GRASS_MARGIN = 7;
/** Level count for the 1..50 progression. */
export const LEVEL_COUNT = 50;
/** Angled stalls need wider frontage so rotated cars do not overlap. */
const ANGLED_FRONTAGE_FACTOR = 1.85;

/** Parked-car asset keys cycled for colour variety. */
const PARKED_ASSETS = [
  'prop_parked_sedan',
  'prop_parked_pickup',
  'prop_parked_truck',
  'prop_parked_suv4',
  'prop_parked_compact',
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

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

/** Axis-aligned footprint of a car at `rotationY` (AABB of the rotated box). */
function carFootprint(rotationY: number): [number, number] {
  const cos = Math.abs(Math.cos(rotationY));
  const sin = Math.abs(Math.sin(rotationY));
  // Forward is -Z, so the car's length runs along Z at rotation 0.
  const halfLength = CAR_LENGTH / 2;
  const halfWidth = CAR_BODY_WIDTH / 2;
  return [
    round(halfLength * sin + halfWidth * cos, 3) * 2,
    round(halfLength * cos + halfWidth * sin, 3) * 2,
  ];
}

/** Stall block geometry for a given layout. */
interface StallGeometry {
  /** Stall depth measured from the lane edge into the block (X). */
  depthX: number;
  /** Stall frontage measured along the lane (Z). */
  frontage: number;
  /** Car heading inside the stall. */
  rotation: (side: 1 | -1) => number;
}

function stallGeometry(layout: LayoutType): StallGeometry {
  switch (layout) {
    case 'parallel':
      // Cars park along the lane: depth = car width, frontage = car length.
      return { depthX: SLOT_WIDTH, frontage: SLOT_DEPTH, rotation: () => 0 };
    case 'angled':
      return {
        depthX: SLOT_DEPTH,
        frontage: round(SLOT_WIDTH * ANGLED_FRONTAGE_FACTOR, 2),
        rotation: (side) => (side > 0 ? -Math.PI / 4 : Math.PI / 4),
      };
    case 'perpendicular':
    case 'l-shape':
    default:
      return {
        depthX: SLOT_DEPTH,
        frontage: SLOT_WIDTH,
        rotation: (side) => (side > 0 ? -Math.PI / 2 : Math.PI / 2),
      };
  }
}

/** A parking stall in world space. */
interface Stall {
  x: number;
  z: number;
  rotation: number;
  side: 1 | -1;
  row: number;
}

/**
 * Builds a complete, validated-ready map from `config`.
 * Deterministic: same config ⇒ same map (seed-driven timing of decoration).
 */
export function generateMap(config: LevelConfig): GameMap {
  const random = seededRandom(config.colliderSeed);
  const id = `level_${String(config.id).padStart(3, '0')}`;
  const layout = config.layoutType;

  const laneWidth = Math.max(MIN_CORRIDOR, config.corridorWidth);
  const laneHalf = laneWidth / 2;
  const stallsPerSide = Math.max(2, config.slots);
  const geometry = stallGeometry(layout);
  const blockDepth = config.rows * geometry.depthX + CURB_DEPTH;
  const rowLength = stallsPerSide * geometry.frontage;

  // --- overall extents (bounding box of the asphalt slab) ------------------
  /** Extra arm length for the L-shaped layouts. */
  const armLength = layout === 'l-shape' ? Math.max(18, rowLength + 6) : 0;

  const laneLength = clamp(
    rowLength + 16 + config.obstacleCount * 2.4,
    26,
    96,
  );

  const hasStalls = hasParkingStalls(layout);
  const sideDepth = hasStalls ? blockDepth : 2.2;

  const xMin = -(laneHalf + sideDepth) - armLength;
  const xMax = laneHalf + sideDepth;
  const zMax = laneLength / 2 + 4;
  const zMin = -(laneLength / 2 + (layout === 'l-shape' ? blockDepth : 2));

  const lotWidth = xMax - xMin;
  const lotLength = zMax - zMin;
  const lotCenterX = (xMin + xMax) / 2;
  const lotCenterZ = (zMin + zMax) / 2;

  const frameHalfWidth = Math.max(Math.abs(xMin), Math.abs(xMax)) + GRASS_MARGIN;
  const frameHalfLength = Math.max(Math.abs(zMin), Math.abs(zMax)) + GRASS_MARGIN;

  const colliders: Collider[] = [];
  const props: Prop[] = [];

  // --- asphalt slab + grass frame -----------------------------------------
  props.push(
    prop('lot_asphalt', 'lot_asphalt', [lotCenterX, 0, lotCenterZ], 0, {
      scale: [lotWidth, 1, lotLength],
    }),
    prop('grass_n', 'grass_patch', [0, 0, -frameHalfLength + GRASS_MARGIN / 2], 0, {
      scale: [frameHalfWidth * 2, 1, GRASS_MARGIN],
    }),
    prop('grass_s', 'grass_patch', [0, 0, frameHalfLength - GRASS_MARGIN / 2], 0, {
      scale: [frameHalfWidth * 2, 1, GRASS_MARGIN],
    }),
    prop('grass_w', 'grass_patch', [-frameHalfWidth + GRASS_MARGIN / 2, 0, 0], 0, {
      scale: [GRASS_MARGIN, 1, lotLength],
    }),
    prop('grass_e', 'grass_patch', [frameHalfWidth - GRASS_MARGIN / 2, 0, 0], 0, {
      scale: [GRASS_MARGIN, 1, lotLength],
    }),
  );

  // --- boundary walls (invisible, on the grass frame) ----------------------
  colliders.push(
    box('wall_north', [0, 1.5, -frameHalfLength], [frameHalfWidth * 2, 3, 0.6], 'boundary'),
    box('wall_south', [0, 1.5, frameHalfLength], [frameHalfWidth * 2, 3, 0.6], 'boundary'),
    box('wall_east', [frameHalfWidth, 1.5, 0], [0.6, 3, frameHalfLength * 2], 'boundary'),
    box('wall_west', [-frameHalfWidth, 1.5, 0], [0.6, 3, frameHalfLength * 2], 'boundary'),
  );

  // --- curbs on the asphalt edges -----------------------------------------
  for (const side of [-1, 1] as const) {
    const outerX = side > 0 ? xMax - CURB_DEPTH / 2 : xMin + CURB_DEPTH / 2;
    const curbId = `curb_${side > 0 ? 'e' : 'w'}`;
    props.push(
      prop(curbId, 'curb_redwhite', [outerX, 0, lotCenterZ], Math.PI / 2, {
        scale: [lotLength / 12, 1, 1],
        colliderId: curbId,
      }),
    );
    colliders.push(box(curbId, [outerX, 0.25, lotCenterZ], [CURB_DEPTH, 0.5, lotLength], 'curb'));
  }
  for (const zSign of [-1, 1] as const) {
    const z = zSign > 0 ? zMax - CURB_DEPTH / 2 : zMin + CURB_DEPTH / 2;
    const curbId = `curb_${zSign > 0 ? 's' : 'n'}`;
    props.push(
      prop(curbId, 'curb', [lotCenterX, 0, z], 0, {
        scale: [lotWidth / 12, 1, 1],
        colliderId: curbId,
      }),
    );
    colliders.push(box(curbId, [lotCenterX, 0.25, z], [lotWidth, 0.5, CURB_DEPTH], 'curb'));
  }

  // --- stalls --------------------------------------------------------------
  const stalls: Stall[] = [];
  const firstStallZ = rowLength / 2 - geometry.frontage / 2;

  if (layout === 'l-shape') {
    // Second arm along -X at the north end, stalls on its far (north) side.
    const armZ = zMin + sideDepth + laneHalf;
    const armStalls = Math.max(2, config.slots);
    const armStartX = -laneHalf - geometry.frontage / 2 - 1;
    for (let slot = 0; slot < armStalls; slot += 1) {
      const x = armStartX - slot * geometry.frontage;
      if (x - geometry.depthX / 2 < xMin + 1) break;
      stalls.push({
        x,
        z: armZ - laneHalf - geometry.depthX / 2,
        rotation: 0,
        side: -1,
        row: 0,
      });
    }
    // Main arm keeps a few stalls on the east side for traffic.
    for (let slot = 0; slot < Math.min(4, stallsPerSide); slot += 1) {
      stalls.push({
        x: laneHalf + geometry.depthX / 2,
        z: firstStallZ - slot * geometry.frontage,
        rotation: geometry.rotation(1),
        side: 1,
        row: 0,
      });
    }
  } else if (hasStalls) {
    for (const side of [-1, 1] as const) {
      for (let row = 0; row < config.rows; row += 1) {
        const x = side * (laneHalf + row * geometry.depthX + geometry.depthX / 2);
        for (let slot = 0; slot < stallsPerSide; slot += 1) {
          stalls.push({
            x,
            z: firstStallZ - slot * geometry.frontage,
            rotation: geometry.rotation(side),
            side,
            row,
          });
        }
      }
    }
  }

  // Target stall: middle of the first row on the -X side (or arm middle for L).
  const targetCandidates = stalls.filter((stall) => stall.side === -1 && stall.row === 0);
  const target =
    targetCandidates[Math.floor(targetCandidates.length / 2)] ??
    stalls[Math.floor(stalls.length / 2)];

  // --- white stall dividers ------------------------------------------------
  if (hasStalls) {
    const dividerDepth = layout === 'l-shape' ? geometry.depthX : blockDepth;
    for (const side of [-1, 1] as const) {
      const lineX = side * (laneHalf + dividerDepth / 2);
      for (let slot = 0; slot <= stallsPerSide; slot += 1) {
        const z = rowLength / 2 - slot * geometry.frontage;
        const lineId = `line_${side > 0 ? 'e' : 'w'}_${slot}`;
        props.push(
          prop(lineId, 'parking_line', [lineX, 0, z], 0, {
            scale: [1, 1, (geometry.frontage / SLOT_DEPTH) * 1],
          }),
        );
        colliders.push(box(lineId, [lineX, 0.02, z], [dividerDepth, 0.04, 0.12], 'line', false));
      }
    }
  }

  // --- parked cars (regular stalls, never on the target) -------------------
  const parkedPropIds: string[] = [];
  if (hasStalls && target) {
    const freeStalls = stalls.filter((stall) => stall !== target);
    const parkedTotal = Math.min(config.parkedCount, freeStalls.length);
    const stride = Math.max(1, Math.floor(freeStalls.length / Math.max(1, parkedTotal)));

    const chosen: Stall[] = [];
    for (let i = 0; i < parkedTotal; i += 1) {
      const index = (i * stride + (i % 2 === 0 ? 0 : Math.floor(stride / 2))) % freeStalls.length;
      const stall = freeStalls[index];
      if (stall && !chosen.includes(stall)) chosen.push(stall);
    }
    for (const stall of freeStalls) {
      if (chosen.length >= parkedTotal) break;
      if (!chosen.includes(stall)) chosen.push(stall);
    }

    chosen.forEach((stall, index) => {
      const assetId = PARKED_ASSETS[index % PARKED_ASSETS.length];
      const propId = `parked_${index}`;
      parkedPropIds.push(propId);
      props.push(
        prop(propId, 'parked_sedan', [stall.x, 0, stall.z], stall.rotation, {
          assetId,
          colliderId: propId,
        }),
      );
      const [sizeX, sizeZ] = carFootprint(stall.rotation);
      colliders.push(box(propId, [stall.x, 0.75, stall.z], [sizeX, 1.5, sizeZ], 'vehicle'));
    });
  }

  // --- lane: cones (regular pairs), signs, dashed centre line --------------
  const laneNearZ = zMax - 6;
  const laneFarZ = layout === 'l-shape' ? zMin + sideDepth + laneHalf * 2 + 2 : zMin + 6;
  const laneSpan = Math.max(1, laneNearZ - laneFarZ);
  const coneX = Math.max(0, laneHalf - 0.55);
  const conePairs = Math.max(1, Math.ceil(config.obstacleCount / 2));

  for (let i = 0; i < config.obstacleCount; i += 1) {
    const pairIndex = Math.floor(i / 2);
    const zStep = laneSpan / Math.max(1, conePairs);
    const z = laneNearZ - (pairIndex + 0.5) * zStep;
    const side = i % 2 === 0 ? 1 : -1;
    const coneId = `cone_${i}`;
    props.push(prop(coneId, 'traffic_cone', [side * coneX, 0, z]));
    colliders.push(box(coneId, [side * coneX, 0.35, z], [0.45, 0.7, 0.45], 'cone', false));
  }

  const signZ = zMax - 1.6;
  for (const side of [-1, 1] as const) {
    props.push(
      prop(`sign_${side > 0 ? 'e' : 'w'}`, 'sign', [side * (laneHalf - 0.4), 0, signZ], side > 0 ? -0.3 : 0.3),
    );
  }

  const dashCount = Math.max(2, Math.round(laneSpan / 6));
  for (let i = 0; i < dashCount; i += 1) {
    const z = laneNearZ - (i + 0.5) * (laneSpan / dashCount);
    props.push(prop(`dash_${i}`, 'line_dashed', [0, 0, z]));
  }

  // --- trees + lamps on the grass frame (evenly spaced) -------------------
  const treeStep = (frameHalfLength * 2) / (config.treeCount + 1);
  for (let i = 0; i < config.treeCount; i += 1) {
    const z = -frameHalfLength + (i + 1) * treeStep;
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (frameHalfWidth - GRASS_MARGIN * 0.45);
    props.push(prop(`tree_${i}`, 'tree', [x, 0, z], random() * 0.4 - 0.2));
  }

  const lampStep = (frameHalfLength * 2) / (config.lampCount + 1);
  for (let i = 0; i < config.lampCount; i += 1) {
    const z = -frameHalfLength + (i + 1) * lampStep;
    const side = i % 2 === 0 ? 1 : -1;
    const x = side * (frameHalfWidth - GRASS_MARGIN * 0.25);
    props.push(prop(`lamp_${i}`, 'streetlamp', [x, 0, z]));
  }

  // --- fences on the far/near grass edges --------------------------------
  for (const zSign of [-1, 1] as const) {
    const fenceId = `fence_${zSign > 0 ? 's' : 'n'}`;
    const z = zSign * (frameHalfLength - 0.4);
    props.push(
      prop(fenceId, 'fence', [0, 0, z], Math.PI / 2, {
        scale: [1, 1, (frameHalfWidth * 2) / 6],
        colliderId: fenceId,
      }),
    );
    colliders.push(box(fenceId, [0, 0.8, z], [frameHalfWidth * 2, 1.6, 0.35], 'fence'));
  }

  // --- objective + environment --------------------------------------------
  // Keep the spawn clear of the south curb (car half-length 2.15 + margin).
  const spawnZ = zMax - CURB_DEPTH - 3.6;
  const spawnX = 0;

  const targetX = target ? target.x : 0;
  const targetZPos = target ? target.z : laneFarZ + SLOT_DEPTH / 2;
  const targetRotation = target ? target.rotation : 0;

  const timeLimit = config.timeLimit;

  return {
    schemaVersion: 1,
    id,
    name: config.name,
    description: `Otopark ${config.id}/50 · ${layout} · ${stalls.length} park yeri · şerit ${round(laneWidth, 1)} m.`,
    spawn: { position: [spawnX, 0, spawnZ], rotationY: 0 },
    environment: {
      preset: config.preset,
      timeOfDay: timeOfDayFor(config.preset),
      weather: 'clear',
      ground: {
        size: Math.max(frameHalfWidth, frameHalfLength) * 2 + 20,
        gridDivisions: 40,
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
        position: [targetX, 0, targetZPos],
        rotationY: targetRotation,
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

function timeOfDayFor(preset: MapPreset): number {
  switch (preset) {
    case 'nite':
      return 22;
    case 'night':
      return 21;
    case 'dusk':
      return 19;
    case 'overcast':
      return 14;
    default:
      return 11;
  }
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

/** Layout used by a given level id (single source of truth). */
export function layoutForLevelId(id: number): LayoutType {
  return layoutForLevel(id);
}
