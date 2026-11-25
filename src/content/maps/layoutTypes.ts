/**
 * Layout families and themes for the 50 generated levels.
 *
 * Kept in its own module (no imports) so both `MapGenerator` and
 * `levelConfigs` can use it without a circular dependency.
 */

/** How the parking stalls / lanes are arranged inside the asphalt lot. */
export type LayoutType = 'parallel' | 'perpendicular' | 'angled' | 'corridor' | 'l-shape';

/** Every layout the generator knows how to build. */
export const LAYOUT_TYPES: readonly LayoutType[] = [
  'parallel',
  'perpendicular',
  'angled',
  'corridor',
  'l-shape',
];

/** Visual theme of a level. */
export type LevelPreset = 'day' | 'dusk' | 'nite' | 'overcast';

export const LEVEL_PRESETS: readonly LevelPreset[] = ['day', 'dusk', 'nite', 'overcast'];

/**
 * Deterministic, difficulty-ordered layout assignment.
 *
 * Early levels stay simple (parallel stalls), then a driving-only corridor,
 * then progressively harder stall angles, and finally two-lane L shapes.
 */
export function layoutForLevel(id: number): LayoutType {
  if (id <= 12) return 'parallel';
  if (id <= 20) return 'corridor';
  if (id <= 30) return 'angled';
  if (id <= 40) return 'perpendicular';
  return 'l-shape';
}

/**
 * Theme for a level: mostly daylight, dusk in the middle, moonlit nights and
 * occasional overcast days for visual variety.
 */
export function presetForLevel(id: number): LevelPreset {
  if (id % 11 === 0) return 'nite';
  if (id % 7 === 0) return 'overcast';
  if (id >= 26 && id % 3 === 0) return 'dusk';
  if (id >= 13 && id % 5 === 0) return 'dusk';
  return 'day';
}

/** True when the layout places parked cars in stalls. */
export function hasParkingStalls(layout: LayoutType): boolean {
  return layout !== 'corridor';
}
