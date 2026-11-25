import type { LevelConfig } from './MapGenerator';
import { LEVEL_COUNT } from './MapGenerator';
import { layoutForLevel, presetForLevel } from './layoutTypes';

export type { LayoutType } from './layoutTypes';
export { layoutForLevel, presetForLevel } from './layoutTypes';

/**
 * The 50 level configs driving `MapGenerator`.
 *
 * `level_001` stays handcrafted (`level_001.json`); the repository prefers the
 * bundled file and only falls back to the generator for ids without one. The
 * config for id 1 exists so the ramp is complete and testable.
 *
 * Monotonic ramp (id 1 -> 50):
 * - slots      2 -> 3            (rows 1 -> 2 at the midpoint)
 * - obstacles  1 -> 12
 * - corridor   9 -> 3.5 m        (never below 3.4 m, car is 1.85 m)
 * - tolerance  30° -> 8°,  1.2 -> 0.5 m
 * - time       120 s -> 45 s
 * - parked     1 -> 5
 */

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Difficulty factor 0..1 for a 1-based level id. */
export function difficultyForLevel(id: number): number {
  return clamp((id - 1) / (LEVEL_COUNT - 1), 0, 1);
}

/** Builds the config for one level id (1..50). Deterministic. */
export function levelConfigFor(id: number): LevelConfig {
  const clampedId = clamp(Math.round(id), 1, LEVEL_COUNT);
  const t = difficultyForLevel(clampedId);

  // Slots grow in two steps; the second row appears in the second half.
  const slots = clampedId <= 14 ? 2 : clampedId <= 34 ? 3 : 4;
  const rows: 1 | 2 = clampedId >= 26 ? 2 : 1;
  const totalStalls = slots * rows;

  const obstacleCount = Math.round(1 + t * 11);
  const corridorWidth = round(Math.max(3.5, 9 - t * 5.5), 2);
  const parkedDesired = Math.round(1 + t * 6);

  return {
    id: clampedId,
    name: `Bölüm ${String(clampedId).padStart(2, '0')}`,
    layoutType: layoutForLevel(clampedId),
    slots,
    rows,
    corridorWidth,
    obstacleCount,
    treeCount: Math.round(4 + t * 6),
    lampCount: Math.round(2 + t * 4),
    parkedCount: Math.min(parkedDesired, totalStalls - 1),
    angleToleranceDeg: round(30 - t * 22, 1),
    posTolerance: round(1.2 - t * 0.7, 2),
    requiredSeconds: round(2 + t * 0.5, 2),
    timeLimit: Math.round(120 - t * 75),
    preset: presetForLevel(clampedId),
    colliderSeed: 1000 + clampedId * 37,
  };
}

/** All 50 configs, ordered by id. */
export const LEVEL_CONFIGS: readonly LevelConfig[] = Array.from(
  { length: LEVEL_COUNT },
  (_value, index) => levelConfigFor(index + 1),
);

/** Config for a `level_00N` id, or `null` for anything else. */
export function levelConfigForMapId(mapId: string): LevelConfig | null {
  const match = /^level_(\d{3})$/.exec(mapId);
  if (!match) return null;
  const id = Number(match[1]);
  if (!Number.isFinite(id) || id < 1 || id > LEVEL_COUNT) return null;
  return levelConfigFor(id);
}
