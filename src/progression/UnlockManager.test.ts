import { describe, expect, it } from 'vitest';
import {
  UnlockManager,
  highestUnlockedLevel,
  isLevelUnlocked,
  levelIdFor,
  listUnlockedLevels,
  TOTAL_LEVELS,
  totalStarsEarned,
} from './UnlockManager';

describe('UnlockManager', () => {
  const unlocks = new UnlockManager();

  it('locks a vehicle below the level threshold', () => {
    // hatch-sport: minLevel 2, minStars 6
    expect(unlocks.isUnlocked('hatch-sport', { playerLevel: 1, totalStars: 20 })).toBe(false);
  });

  it('locks a vehicle below the star threshold', () => {
    expect(unlocks.isUnlocked('hatch-sport', { playerLevel: 20, totalStars: 5 })).toBe(false);
  });

  it('unlocks a vehicle once both gates are satisfied', () => {
    expect(unlocks.isUnlocked('hatch-sport', { playerLevel: 2, totalStars: 6 })).toBe(true);
    expect(unlocks.isUnlocked('hatch-sport', { playerLevel: 5, totalStars: 12 })).toBe(true);
  });

  it('always unlocks the starter vehicle', () => {
    expect(unlocks.isUnlocked('sedan-starter', { playerLevel: 0, totalStars: 0 })).toBe(true);
    expect(unlocks.isUnlocked('sedan-starter', { playerLevel: 1, totalStars: 1 })).toBe(true);
  });

  it('reports missing level/star requirements', () => {
    // suv-trail: minLevel 4, minStars 14
    const status = unlocks.getStatus('suv-trail', { playerLevel: 1, totalStars: 4 });

    expect(status.unlocked).toBe(false);
    expect(status.missingLevels).toBe(3);
    expect(status.missingStars).toBe(10);

    expect(unlocks.getStatus('suv-trail', { playerLevel: 4, totalStars: 14 }).unlocked).toBe(true);
  });

  it('keeps unknown vehicle ids locked', () => {
    expect(unlocks.isUnlocked('not-a-car', { playerLevel: 99, totalStars: 999 })).toBe(false);
  });

  it('lists unlocked vehicles for a given progress', () => {
    const ids = unlocks.listUnlocked({ playerLevel: 2, totalStars: 6 });

    expect(ids).toContain('sedan-starter');
    expect(ids).toContain('hatch-sport');
    expect(ids).not.toContain('super-gt');
  });

  it('supports custom requirement tables', () => {
    const custom = new UnlockManager([{ vehicleId: 'free-car', minLevel: 0, minStars: 0 }]);

    expect(custom.isUnlocked('free-car', { playerLevel: 0, totalStars: 0 })).toBe(true);
    expect(custom.isUnlocked('hatch-sport', { playerLevel: 99, totalStars: 99 })).toBe(false);
    expect(custom.listVehicleIds()).toEqual(['free-car']);
  });
});

describe('level unlock chain (1..50)', () => {
  it('exposes 50 levels and level_001 is always open', () => {
    expect(TOTAL_LEVELS).toBe(50);
    expect(levelIdFor(7)).toBe('level_007');
    expect(levelIdFor(50)).toBe('level_050');

    expect(isLevelUnlocked(1, {})).toBe(true);
    expect(isLevelUnlocked(2, {})).toBe(false);
    expect(listUnlockedLevels({})).toEqual(['level_001']);
  });

  it('unlocks the next level once the previous one is completed', () => {
    // 48 not completed -> 49 stays locked.
    expect(isLevelUnlocked(49, {})).toBe(false);
    expect(isLevelUnlocked(49, { level_048: 0 })).toBe(false);

    // 48 completed with 1 star -> 49 opens (and 50 still locked).
    const afterFortyEight = { level_048: 1 } as const;
    expect(isLevelUnlocked(49, afterFortyEight)).toBe(true);
    expect(isLevelUnlocked(50, afterFortyEight)).toBe(false);

    // Completing 49 opens 50.
    expect(isLevelUnlocked(50, { level_048: 1, level_049: 3 })).toBe(true);
  });

  it('stops at the first unfinished level', () => {
    const stars = {
      level_001: 3,
      level_002: 2,
      level_003: 1,
      // level_004 missing on purpose
      level_005: 3,
    };

    expect(highestUnlockedLevel(stars)).toBe(4);
    expect(listUnlockedLevels(stars)).toEqual([
      'level_001',
      'level_002',
      'level_003',
      'level_004',
    ]);
  });

  it('unlocks the whole chain when every level is completed', () => {
    const all = Object.fromEntries(
      Array.from({ length: 50 }, (_value, index) => [levelIdFor(index + 1), 1]),
    );

    expect(listUnlockedLevels(all)).toHaveLength(50);
    expect(highestUnlockedLevel(all)).toBe(50);
    expect(totalStarsEarned(all)).toBe(50);
  });

  it('ignores out-of-range levels and caps stars at 3', () => {
    expect(isLevelUnlocked(0, {})).toBe(false);
    expect(isLevelUnlocked(51, {})).toBe(false);
    expect(totalStarsEarned({ level_001: 9, level_002: -2 })).toBe(3);
  });
});
