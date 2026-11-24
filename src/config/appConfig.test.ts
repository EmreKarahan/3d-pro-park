import { describe, expect, it } from 'vitest';
import { APP_CONFIG } from './appConfig';

describe('APP_CONFIG', () => {
  it('defines WORLD_SPEED_SCALE as a usable number', () => {
    expect(APP_CONFIG.WORLD_SPEED_SCALE).toBeDefined();
    expect(typeof APP_CONFIG.WORLD_SPEED_SCALE).toBe('number');
    expect(Number.isFinite(APP_CONFIG.WORLD_SPEED_SCALE)).toBe(true);
    expect(APP_CONFIG.WORLD_SPEED_SCALE).toBeGreaterThan(0);
    expect(APP_CONFIG.WORLD_SPEED_SCALE).toBeLessThanOrEqual(1);
  });

  it('keeps mobile-first performance limits sane', () => {
    expect(APP_CONFIG.MIN_TARGET_FPS).toBeGreaterThan(0);
    expect(APP_CONFIG.MAX_PIXEL_RATIO).toBeGreaterThan(0);
    expect(APP_CONFIG.MAX_PIXEL_RATIO).toBeLessThanOrEqual(2);
    expect(APP_CONFIG.SAFE_AREA).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
  });

  it('is immutable at runtime', () => {
    expect(Object.isFrozen(APP_CONFIG)).toBe(true);
    expect(Object.isFrozen(APP_CONFIG.SAFE_AREA)).toBe(true);
  });
});
