import { describe, expect, it } from 'vitest';
import { UnlockManager } from './UnlockManager';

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
