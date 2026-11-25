import { describe, expect, it } from 'vitest';
import { difficultyForLevel, LEVEL_CONFIGS, levelConfigFor, levelConfigForMapId } from './levelConfigs';
import { LEVEL_COUNT, MIN_CORRIDOR } from './MapGenerator';

describe('levelConfigs', () => {
  it('exposes exactly 50 configs with unique, ordered ids', () => {
    expect(LEVEL_COUNT).toBe(50);
    expect(LEVEL_CONFIGS).toHaveLength(50);

    const ids = LEVEL_CONFIGS.map((config) => config.id);
    expect(ids).toEqual(Array.from({ length: 50 }, (_value, index) => index + 1));
    expect(new Set(ids).size).toBe(50);
  });

  it('has names matching the level id', () => {
    for (const config of LEVEL_CONFIGS) {
      expect(config.name).toBe(`Bölüm ${String(config.id).padStart(2, '0')}`);
      expect(config.colliderSeed).toBeGreaterThan(0);
    }
  });

  it('ramps every difficulty axis monotonically', () => {
    for (let index = 1; index < LEVEL_CONFIGS.length; index += 1) {
      const previous = LEVEL_CONFIGS[index - 1]!;
      const current = LEVEL_CONFIGS[index]!;

      expect(current.obstacleCount).toBeGreaterThanOrEqual(previous.obstacleCount);
      expect(current.treeCount).toBeGreaterThanOrEqual(previous.treeCount);
      expect(current.lampCount).toBeGreaterThanOrEqual(previous.lampCount);
      expect(current.parkedCount).toBeGreaterThanOrEqual(previous.parkedCount);
      expect(current.slots * current.rows).toBeGreaterThanOrEqual(previous.slots * previous.rows);

      expect(current.corridorWidth).toBeLessThanOrEqual(previous.corridorWidth);
      expect(current.angleToleranceDeg).toBeLessThanOrEqual(previous.angleToleranceDeg);
      expect(current.posTolerance).toBeLessThanOrEqual(previous.posTolerance);
      expect(current.timeLimit).toBeLessThanOrEqual(previous.timeLimit);
    }
  });

  it('keeps the corridor physically drivable and the target stall free', () => {
    for (const config of LEVEL_CONFIGS) {
      expect(config.corridorWidth).toBeGreaterThanOrEqual(MIN_CORRIDOR);
      // At least one stall must stay free for the target.
      expect(config.parkedCount).toBeLessThanOrEqual(config.slots * config.rows - 1);
      expect(config.parkedCount).toBeGreaterThanOrEqual(1);
    }
  });

  it('switches to two rows in the middle of the ramp', () => {
    expect(levelConfigFor(24).rows).toBe(1);
    expect(levelConfigFor(25).rows).toBe(1);
    expect(levelConfigFor(26).rows).toBe(2);
    expect(levelConfigFor(50).rows).toBe(2);
  });

  it('uses only day/dusk presets and alternates them', () => {
    const presets = new Set(LEVEL_CONFIGS.map((config) => config.preset));
    expect([...presets].sort()).toEqual(['day', 'dusk']);
    expect(levelConfigFor(1).preset).toBe('day');
    expect(levelConfigFor(2).preset).toBe('dusk');
  });

  it('clamps ids outside 1..50', () => {
    expect(levelConfigFor(0).id).toBe(1);
    expect(levelConfigFor(999).id).toBe(50);
    expect(difficultyForLevel(1)).toBe(0);
    expect(difficultyForLevel(50)).toBe(1);
  });

  it('resolves configs from map ids', () => {
    expect(levelConfigForMapId('level_007')?.id).toBe(7);
    expect(levelConfigForMapId('level_050')?.id).toBe(50);
    expect(levelConfigForMapId('level_051')).toBeNull();
    expect(levelConfigForMapId('mall_lot_01')).toBeNull();
    expect(levelConfigForMapId('nonsense')).toBeNull();
  });
});
