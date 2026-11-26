/**
 * Typed adapter over the authoritative 2D street level data.
 *
 * `content/street/levelsData.ts` is the verbatim port of the reference
 * `levels_data.js` (validated with val.js / idle.js / plan.js). This module
 * adds the reference coordinate helpers (`SCALE_3D = 0.1`, world 1200x650) and
 * deep-copies levels so gameplay never mutates the source arrays.
 */

export { SCALE_3D, WORLD_2D_WIDTH, WORLD_2D_HEIGHT, to3DX, to3DZ } from '../street/streetConstants';
export {
  CAR_2D_LENGTH as CAR_LENGTH,
  CAR_2D_WIDTH as CAR_WIDTH,
  CAR_2D_COLLISION_LENGTH as CAR_COLLIDER_LENGTH,
  CAR_2D_COLLISION_WIDTH as CAR_COLLIDER_WIDTH,
} from '../street/streetConstants';

import { LEVELS } from '../street/levelsData';
import type {
  StreetMover,
  StreetParkedCar,
  StreetCone,
  StreetWall,
} from '../street/streetLevel';

export interface RoadStart {
  x: number;
  y: number;
  angle: number;
}

export interface RoadTarget extends RoadStart {
  w: number;
  h: number;
  tolD: number;
  tolA: number;
}

export interface RoadLevel {
  name: string;
  parTime: number;
  start: RoadStart;
  target: RoadTarget;
  walls: StreetWall[];
  parkedCars: StreetParkedCar[];
  cones: StreetCone[];
  movers: StreetMover[];
  decor?: { paint: unknown[]; props: unknown[] };
}

const RAW = LEVELS as unknown as RoadLevel[];

export const ROAD_LEVEL_COUNT = RAW.length;

/** 1-based index from `level_00N`, or `null`. */
export function roadIndexFromId(levelId: string): number | null {
  const match = /^level_(\d{3})$/.exec(levelId);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value < 1 || value > ROAD_LEVEL_COUNT) return null;
  return value;
}

/** Deep copy of level `index` (0-based). */
export function roadLevelAt(index: number): RoadLevel {
  const source = RAW[Math.min(RAW.length - 1, Math.max(0, index))] as RoadLevel;
  return {
    name: source.name,
    parTime: source.parTime ?? 30,
    start: { ...source.start },
    target: { ...source.target },
    walls: source.walls.map((w: StreetWall) => ({ ...w })),
    parkedCars: source.parkedCars.map((c: StreetParkedCar) => ({ ...c })),
    cones: source.cones.map((c: StreetCone) => ({ ...c })),
    movers: source.movers.map((m: StreetMover) => ({ ...m })),
    decor: {
      paint: source.decor?.paint?.map((p) => [...(p as unknown[])]) ?? [],
      props: source.decor?.props?.map((p) => [...(p as unknown[])]) ?? [],
    },
  };
}

/** Level + 0-based index for a map id, or `null`. */
export function roadLevelFromId(levelId: string): { index: number; level: RoadLevel } | null {
  const oneBased = roadIndexFromId(levelId);
  if (oneBased === null) return null;
  const index = oneBased - 1;
  return { index, level: roadLevelAt(index) };
}

/** Turkish display name for a 1-based level index ('' when out of range). */
export function roadLevelName(index: number): string {
  return RAW[index - 1]?.name ?? '';
}
