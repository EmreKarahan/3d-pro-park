import type { Collider, GameMap, Vec3Tuple } from '../maps/types';
import { LEVELS } from './levelsData';
import {
  CAR_2D_COLLISION_LENGTH,
  CAR_2D_COLLISION_WIDTH,
  CONE_2D_RADIUS,
  headingFrom2D,
  toWorldLength,
  toWorldX,
  toWorldZ,
} from './streetConstants';

/**
 * Adapter between the 2D street level data (single source of truth) and the
 * game's `GameMap` / `Collider` contract.
 *
 * The SAME arrays (`walls`, `parkedCars`, `cones`, `movers`) drive both the 3D
 * scenery and the collision list — there is no second, hand-placed collision
 * geometry, which is what caused the "I'm not touching anything but it says I
 * crashed" bug in the reference project.
 */

export interface StreetWall {
  /** Top-left corner in 2D units (y down). */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StreetParkedCar {
  /** Center in 2D units. */
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  color?: string;
}

export interface StreetCone {
  x: number;
  y: number;
  r?: number;
}

export interface StreetMover extends StreetParkedCar {
  vx: number;
  vy: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface StreetTarget {
  x: number;
  y: number;
  angle: number;
  /** Visual bay size (2D units). */
  w: number;
  h: number;
  /** Position tolerance (2D units). */
  tolD: number;
  /** Heading tolerance (radians, 2D). */
  tolA: number;
}

export type StreetPaint = [string, ...unknown[]];
export type StreetProp = [string, ...unknown[]];

export interface StreetDecor {
  paint?: StreetPaint[];
  props?: StreetProp[];
}

export interface StreetLevel {
  name: string;
  parTime?: number;
  start: { x: number; y: number; angle: number };
  target: StreetTarget;
  walls: StreetWall[];
  parkedCars: StreetParkedCar[];
  cones: StreetCone[];
  movers: StreetMover[];
  decor?: StreetDecor;
}

/** All 50 street levels (2D data, reference order). */
const STREET_LEVELS = (LEVELS as unknown as StreetLevel[]) ?? [];

export const STREET_LEVEL_COUNT = STREET_LEVELS.length;

/** 1-based level index from a `level_00N` id. */
export function streetIndexFromMapId(mapId: string): number | null {
  const match = /^level_(\d{3})$/.exec(mapId);
  if (!match) return null;
  const index = Number(match[1]);
  if (!Number.isFinite(index) || index < 1 || index > STREET_LEVEL_COUNT) return null;
  return index;
}

/** Level data for a 1-based index, or `null` when out of range. */
export function getStreetLevel(index: number): StreetLevel | null {
  if (!Number.isFinite(index)) return null;
  return STREET_LEVELS[Math.round(index) - 1] ?? null;
}

/** Level data for a `level_00N` id, or `null`. */
export function getStreetLevelForMapId(mapId: string): StreetLevel | null {
  const index = streetIndexFromMapId(mapId);
  return index === null ? null : getStreetLevel(index);
}

function wallHeight3d(): number {
  return 3;
}

/**
 * Solid collision boxes derived from the level's 2D arrays.
 *
 * - `walls` are authored as top-left rects, so the center is `x + w/2`.
 * - `parkedCars` and `movers` are authored as centers with a 2D heading.
 * - `cones` are circles in 2D, approximated here by their bounding square.
 */
export function streetColliders(level: StreetLevel): Collider[] {
  const colliders: Collider[] = [];

  level.walls.forEach((wall, index) => {
    const cx = wall.x + wall.w / 2;
    const cy = wall.y + wall.h / 2;
    colliders.push({
      id: `wall_${index}`,
      shape: 'box',
      position: [toWorldX(cx), wallHeight3d() / 2, toWorldZ(cy)] as Vec3Tuple,
      size: [toWorldLength(wall.w), wallHeight3d(), toWorldLength(wall.h)] as Vec3Tuple,
      rotationY: 0,
      solid: true,
      tag: 'wall',
    });
  });

  level.parkedCars.forEach((car, index) => {
    colliders.push({
      id: `parked_${index}`,
      shape: 'box',
      position: [toWorldX(car.x), 0.8, toWorldZ(car.y)] as Vec3Tuple,
      // 2D body: w along the heading, h across it.
      size: [
        toWorldLength(CAR_2D_COLLISION_LENGTH),
        1.6,
        toWorldLength(CAR_2D_COLLISION_WIDTH),
      ] as Vec3Tuple,
      rotationY: -car.angle,
      solid: true,
      tag: 'vehicle',
    });
  });

  level.cones.forEach((cone, index) => {
    const radius = toWorldLength(cone.r ?? CONE_2D_RADIUS);
    colliders.push({
      id: `cone_${index}`,
      shape: 'cylinder',
      position: [toWorldX(cone.x), 0.5, toWorldZ(cone.y)] as Vec3Tuple,
      size: [radius * 2, 1, radius * 2] as Vec3Tuple,
      rotationY: 0,
      solid: true,
      tag: 'cone',
    });
  });

  return colliders;
}

/**
 * Mover collision boxes. They are returned separately because they move; the
 * caller pushes these very objects into the collider array and updates their
 * `position` each fixed step (the collision system reads them by reference).
 */
export function moverColliders(level: StreetLevel): Collider[] {
  return level.movers.map((mover, index) => ({
    id: `mover_${index}`,
    shape: 'box',
    position: [toWorldX(mover.x), 0.8, toWorldZ(mover.y)] as Vec3Tuple,
    size: [
      toWorldLength(CAR_2D_COLLISION_LENGTH),
      1.6,
      toWorldLength(CAR_2D_COLLISION_WIDTH),
    ] as Vec3Tuple,
    rotationY: -mover.angle,
    solid: true,
    tag: 'vehicle',
  }));
}

/** Star thresholds derived from the level's par time. */
function starConfigForPar(parTime: number) {
  return {
    threeStarTime: Math.max(8, Math.round(parTime * 1.15)),
    twoStarTime: Math.max(12, Math.round(parTime * 1.6)),
    oneStarTime: Math.max(20, Math.round(parTime * 2.4)),
    freeCollisions: 0,
    collisionPenalty: 1,
    minimumStars: 1,
  };
}

/**
 * Builds a `GameMap`-compatible view of a street level, so the existing
 * gameplay pipeline (spawn, objective, scoring) works unchanged.
 */
export function streetToGameMap(level: StreetLevel, index: number): GameMap {
  const id = `level_${String(index).padStart(3, '0')}`;
  const parTime = level.parTime ?? 30;
  const tolA = level.target.tolA ?? 0.2;

  return {
    schemaVersion: 1,
    id,
    name: level.name,
    description: `Sokak bölümü ${index} · ${level.walls.length} duvar · ${level.parkedCars.length} araç.`,
    spawn: {
      position: [toWorldX(level.start.x), 0, toWorldZ(level.start.y)],
      rotationY: headingFrom2D(level.start.angle),
    },
    environment: {
      preset: 'day',
      timeOfDay: 11,
      weather: 'clear',
      ground: {
        size: 200,
        gridDivisions: 40,
        color: '#74ad56',
        base: 'grass',
      },
      fog: false,
      showGrid: false,
      groundNoise: false,
    },
    // Collision boxes come from the street adapter, not from this view.
    colliders: [],
    props: [],
    objective: {
      type: 'parking',
      parkingSpot: {
        id: `spot_${id}`,
        position: [toWorldX(level.target.x), 0, toWorldZ(level.target.y)],
        rotationY: headingFrom2D(level.target.angle),
        size: {
          width: toWorldLength(level.target.w),
          depth: toWorldLength(level.target.h),
        },
      },
      timeLimitSeconds: Math.round(parTime * 2.5),
      // Tolerances are authored per level tier (2D units -> metres).
      posTolerance: Math.max(0.35, toWorldLength(level.target.tolD)),
      angleToleranceDeg: Math.max(4, (tolA * 180) / Math.PI),
      requiredSecondsInside: 1.5,
    },
    rules: {
      starConfig: starConfigForPar(parTime),
      maxCollisions: null,
      failOnCollision: false,
    },
  };
}
