/**
 * Vehicle unlock gates for the offline MVP.
 *
 * A vehicle unlocks when BOTH conditions hold:
 * - player level >= `minLevel`
 * - profile total stars >= `minStars`
 *
 * Requirements are pure data so later phases can move them into content
 * manifests without touching the gate logic.
 */

export interface VehicleUnlockRequirement {
  vehicleId: string;
  /** Minimum player level (0 = available from the start). */
  minLevel: number;
  /** Minimum total stars across all levels. */
  minStars: number;
}

/** Current player state used to evaluate gates. */
export interface UnlockContext {
  playerLevel: number;
  totalStars: number;
}

export interface UnlockStatus {
  vehicleId: string;
  unlocked: boolean;
  /** Level points still missing (0 when satisfied). */
  missingLevels: number;
  /** Stars still missing (0 when satisfied). */
  missingStars: number;
}

/** Starter garage plus progressive unlocks. Unknown ids stay locked. */
export const DEFAULT_VEHICLE_UNLOCKS: readonly VehicleUnlockRequirement[] = Object.freeze([
  { vehicleId: 'sedan-starter', minLevel: 0, minStars: 0 },
  { vehicleId: 'hatch-sport', minLevel: 2, minStars: 6 },
  { vehicleId: 'suv-trail', minLevel: 4, minStars: 14 },
  { vehicleId: 'van-cargo', minLevel: 6, minStars: 24 },
  { vehicleId: 'coupe-rs', minLevel: 8, minStars: 36 },
  { vehicleId: 'super-gt', minLevel: 12, minStars: 54 },
]);

export class UnlockManager {
  private readonly requirements: Map<string, VehicleUnlockRequirement>;

  constructor(requirements: readonly VehicleUnlockRequirement[] = DEFAULT_VEHICLE_UNLOCKS) {
    this.requirements = new Map(requirements.map((requirement) => [requirement.vehicleId, requirement]));
  }

  /** Requirement for a vehicle, or `null` when the id is unknown. */
  getRequirement(vehicleId: string): VehicleUnlockRequirement | null {
    return this.requirements.get(vehicleId) ?? null;
  }

  /** True only when every gate is satisfied; unknown vehicles are locked. */
  isUnlocked(vehicleId: string, context: UnlockContext): boolean {
    const requirement = this.requirements.get(vehicleId);
    if (!requirement) return false;
    const level = Number.isFinite(context.playerLevel) ? context.playerLevel : 0;
    const stars = Number.isFinite(context.totalStars) ? context.totalStars : 0;
    return level >= requirement.minLevel && stars >= requirement.minStars;
  }

  /** Full gate report for UI (locked cards, "need X more stars" hints). */
  getStatus(vehicleId: string, context: UnlockContext): UnlockStatus {
    const requirement = this.requirements.get(vehicleId);
    if (!requirement) {
      return { vehicleId, unlocked: false, missingLevels: Number.POSITIVE_INFINITY, missingStars: Number.POSITIVE_INFINITY };
    }
    const level = Number.isFinite(context.playerLevel) ? context.playerLevel : 0;
    const stars = Number.isFinite(context.totalStars) ? context.totalStars : 0;
    const missingLevels = Math.max(0, requirement.minLevel - level);
    const missingStars = Math.max(0, requirement.minStars - stars);
    return {
      vehicleId,
      unlocked: missingLevels === 0 && missingStars === 0,
      missingLevels,
      missingStars,
    };
  }

  /** Ids currently available to the player. */
  listUnlocked(context: UnlockContext): string[] {
    return [...this.requirements.keys()].filter((id) => this.isUnlocked(id, context));
  }

  /** All known vehicle ids (garage ordering follows insertion order). */
  listVehicleIds(): string[] {
    return [...this.requirements.keys()];
  }
}

// ---------------------------------------------------------------------------
// Level progression chain (Phase 6.7)
// ---------------------------------------------------------------------------

/** Total playable levels in the 1..50 progression. */
export const TOTAL_LEVELS = 50;

/** `level_007` style id for a 1-based index. */
export function levelIdFor(index: number): string {
  return `level_${String(index).padStart(3, '0')}`;
}

/** Stars recorded per level (`level_001` -> 3). Progress-only data. */
export type StarsByLevel = Readonly<Record<string, number>>;

/** True once a level has been completed with at least one star. */
export function isLevelCompleted(starsByLevel: StarsByLevel, levelIndex: number): boolean {
  const stars = starsByLevel[levelIdFor(levelIndex)];
  return typeof stars === 'number' && stars >= 1;
}

/**
 * Level N unlocks when level N-1 was completed with >= 1 star.
 * `level_001` is always open, so the chain never dead-ends.
 */
export function isLevelUnlocked(levelIndex: number, starsByLevel: StarsByLevel): boolean {
  if (!Number.isFinite(levelIndex) || levelIndex < 1 || levelIndex > TOTAL_LEVELS) return false;
  if (levelIndex === 1) return true;
  return isLevelCompleted(starsByLevel, levelIndex - 1);
}

/** Index of the furthest unlocked level (always >= 1). */
export function highestUnlockedLevel(starsByLevel: StarsByLevel): number {
  let highest = 1;
  for (let index = 2; index <= TOTAL_LEVELS; index += 1) {
    if (!isLevelUnlocked(index, starsByLevel)) break;
    highest = index;
  }
  return highest;
}

/**
 * Every unlocked level id, in order.
 *
 * The chain is sequential: the list stops at the first locked level, so a
 * gap in progress (impossible in practice) can never leak later levels.
 */
export function listUnlockedLevels(starsByLevel: StarsByLevel): string[] {
  const ids: string[] = [];
  for (let index = 1; index <= TOTAL_LEVELS; index += 1) {
    if (!isLevelUnlocked(index, starsByLevel)) break;
    ids.push(levelIdFor(index));
  }
  return ids;
}

/** Total stars across the progression (capped per level at 3). */
export function totalStarsEarned(starsByLevel: StarsByLevel): number {
  let total = 0;
  for (let index = 1; index <= TOTAL_LEVELS; index += 1) {
    const stars = starsByLevel[levelIdFor(index)];
    if (typeof stars === 'number' && Number.isFinite(stars)) {
      total += Math.min(3, Math.max(0, Math.floor(stars)));
    }
  }
  return total;
}
