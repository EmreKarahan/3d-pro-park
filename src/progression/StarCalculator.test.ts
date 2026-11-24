import { describe, expect, it } from 'vitest';
import {
  DEFAULT_STAR_CONFIG,
  StarCalculator,
  calculateStars,
  calculateTimeStars,
} from './StarCalculator';

describe('StarCalculator', () => {
  const calculator = new StarCalculator();

  // DEFAULT_STAR_CONFIG: 3-star <= 45s, 2-star <= 60s, 1-star <= 90s, floor 1.
  it('awards 3 stars for a fast, clean run', () => {
    const result = calculator.calculate({ timeSeconds: 38, collisions: 0 });

    expect(result.timeStars).toBe(3);
    expect(result.penalty).toBe(0);
    expect(result.stars).toBe(3);
    expect(result.withinTimeLimit).toBe(true);
  });

  it('awards 2 stars for a mid-pace clean run', () => {
    const result = calculator.calculate({ timeSeconds: 55, collisions: 0 });

    expect(result.timeStars).toBe(2);
    expect(result.penalty).toBe(0);
    expect(result.stars).toBe(2);
  });

  it('awards 1 star for a slow clean run', () => {
    const result = calculator.calculate({ timeSeconds: 120, collisions: 0 });

    expect(result.timeStars).toBe(0); // over the 90s limit
    expect(result.stars).toBe(1); // completion floor
    expect(result.withinTimeLimit).toBe(false);
  });

  it('drops stars when the collision penalty applies', () => {
    const clean = calculator.calculate({ timeSeconds: 40, collisions: 0 });
    const messy = calculator.calculate({ timeSeconds: 40, collisions: 2 });

    expect(clean.stars).toBe(3);
    expect(messy.stars).toBe(1);
    expect(messy.stars).toBeLessThan(clean.stars);
    expect(messy.penalty).toBe(2);
  });

  it('never drops below the completion floor', () => {
    const result = calculator.calculate({ timeSeconds: 40, collisions: 9 });

    expect(result.penalty).toBe(9);
    expect(result.stars).toBe(DEFAULT_STAR_CONFIG.minimumStars);
    expect(result.stars).toBe(1);
  });

  it('treats time thresholds as inclusive boundaries', () => {
    expect(calculateTimeStars(45, DEFAULT_STAR_CONFIG)).toBe(3);
    expect(calculateTimeStars(45.01, DEFAULT_STAR_CONFIG)).toBe(2);
    expect(calculateTimeStars(60, DEFAULT_STAR_CONFIG)).toBe(2);
    expect(calculateTimeStars(90, DEFAULT_STAR_CONFIG)).toBe(1);
    expect(calculateTimeStars(90.01, DEFAULT_STAR_CONFIG)).toBe(0);
  });

  it('honours per-level config injected into the calculator', () => {
    const easy = new StarCalculator({ ...DEFAULT_STAR_CONFIG, threeStarTime: 90, twoStarTime: 120, oneStarTime: 180 });

    expect(easy.calculate({ timeSeconds: 80, collisions: 0 }).stars).toBe(3);
    expect(calculator.calculate({ timeSeconds: 80, collisions: 0 }).stars).toBe(1);
  });

  it('matches the standalone helper and returns stars in 0..3', () => {
    expect(calculateStars({ timeSeconds: 40, collisions: 0 }).stars).toBe(
      calculator.calculate({ timeSeconds: 40, collisions: 0 }).stars,
    );

    for (const timeSeconds of [10, 45, 60, 90, 200]) {
      for (const collisions of [0, 1, 3, 10]) {
        const { stars } = calculator.calculate({ timeSeconds, collisions });
        expect(stars).toBeGreaterThanOrEqual(0);
        expect(stars).toBeLessThanOrEqual(3);
        expect(Number.isInteger(stars)).toBe(true);
      }
    }
  });

  it('does not crash on invalid numbers', () => {
    expect(() => calculator.calculate({ timeSeconds: Number.NaN, collisions: 0 })).not.toThrow();
    expect(() => calculator.calculate({ timeSeconds: -5, collisions: -3 })).not.toThrow();
    expect(calculator.calculate({ timeSeconds: Number.NaN, collisions: 0 }).stars).toBe(1);
  });
});
