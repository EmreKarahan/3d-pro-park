import { LEVELS } from './levelsData';
import {
  CAR_2D_COLLISION_LENGTH,
  CAR_2D_COLLISION_WIDTH,
  CAR_2D_LENGTH,
  CAR_2D_WIDTH,
  CONE_2D_RADIUS,
} from './streetConstants';

/**
 * Typed shapes for the authoritative 2D level data (`levelsData.ts`).
 *
 * `levelsData.ts` is the verbatim port of the reference `levels_data.js`
 * (validated with val.js / idle.js / plan.js). The road system
 * (`content/roads/levels.ts`) wraps it with world helpers + deep copies.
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
  /**
   * Road car model rendered (and colliding) here. Assigned by the engine when
   * it picks the traffic GLB; the collider uses the model's measured body
   * shape. Synthetic/test data without a model falls back to the default
   * shape.
   */
  model?: string;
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
export const STREET_LEVELS = (LEVELS as unknown as StreetLevel[]) ?? [];

export const STREET_LEVEL_COUNT = STREET_LEVELS.length;

/** Reference body/collision sizes, re-exported for the road adapter. */
export const STREET_CAR_SIZES = {
  bodyLength: CAR_2D_LENGTH,
  bodyWidth: CAR_2D_WIDTH,
  colliderLength: CAR_2D_COLLISION_LENGTH,
  colliderWidth: CAR_2D_COLLISION_WIDTH,
  coneRadius: CONE_2D_RADIUS,
} as const;
