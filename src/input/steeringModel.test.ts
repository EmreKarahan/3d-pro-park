import { describe, expect, it } from 'vitest';
import {
  WHEEL_CENTER_DETENT_DEG,
  WHEEL_HALF_LOCK_DEG,
  WHEEL_LOCK_TO_LOCK_TURNS,
  applyCenterDetent,
  clampWheelDeg,
  decayWheelDeg,
  normalizeAngleDelta,
  rotateWheelBy,
  steerToFrontWheelDeg,
  steerToWheelDeg,
  steeringRatio,
  wheelDegToSteer,
} from './steeringModel';

/** Physics lock used by RoadGameplay.PHYS.maxSteer. */
const MAX_STEER_RAD = 0.62;

describe('steering geometry', () => {
  it('turns 1.5 turns lock-to-lock (540 degrees)', () => {
    expect(WHEEL_LOCK_TO_LOCK_TURNS).toBe(1.5);
    expect(WHEEL_HALF_LOCK_DEG).toBe(270);
    expect(WHEEL_HALF_LOCK_DEG * 2).toBe(540);
  });

  it('maps the wheel ends to full steer and clamps beyond the lock', () => {
    expect(wheelDegToSteer(0)).toBe(0);
    expect(wheelDegToSteer(-270)).toBe(1); // clockwise-negative? no: -deg = left
    expect(wheelDegToSteer(270)).toBe(-1);
    expect(wheelDegToSteer(400)).toBe(-1);
    expect(wheelDegToSteer(-400)).toBe(1);
  });

  it('round-trips steer <-> wheel degrees', () => {
    for (const steer of [-1, -0.5, -0.25, 0, 0.25, 0.5, 1]) {
      expect(wheelDegToSteer(steerToWheelDeg(steer))).toBeCloseTo(steer, 10);
    }
  });

  it('turns the wheel clockwise for a right turn and counter-clockwise for left', () => {
    // steer +1 = left = counter-clockwise = negative CSS rotation.
    expect(steerToWheelDeg(1)).toBe(-270);
    expect(steerToWheelDeg(-1)).toBe(270);
  });

  it('is proportional: half a turn of the wheel is half the tyre lock', () => {
    expect(steerToFrontWheelDeg(1, MAX_STEER_RAD) / steerToFrontWheelDeg(0.5, MAX_STEER_RAD)).toBeCloseTo(2, 10);
    expect(steerToFrontWheelDeg(1, MAX_STEER_RAD)).toBeCloseTo(35.52, 2);
    expect(steerToFrontWheelDeg(0, MAX_STEER_RAD)).toBe(0);
    expect(steerToFrontWheelDeg(-1, MAX_STEER_RAD)).toBeCloseTo(-35.52, 2);
  });

  it('reports a plausible steering ratio', () => {
    // 270 deg of wheel per 35.5 deg of tyre.
    expect(steeringRatio(MAX_STEER_RAD)).toBeCloseTo(7.6, 1);
  });

  it('detects full lock exactly at the ends', () => {
    expect(clampWheelDeg(270)).toBe(270);
    expect(clampWheelDeg(-270)).toBe(-270);
    expect(clampWheelDeg(271)).toBe(270);
    expect(clampWheelDeg(Number.NaN)).toBe(0);
  });
});

describe('touch rotation', () => {
  it('applies the touch gain to finger movement', () => {
    // One finger degree = 2.25 wheel degrees.
    expect(rotateWheelBy(0, 10)).toBeCloseTo(22.5, 10);
  });

  it('reaches full lock with a comfortable ~120 degree sweep and clamps', () => {
    expect(rotateWheelBy(0, 120)).toBe(270);
    expect(rotateWheelBy(0, -120)).toBe(-270);
    // 179° is the largest unambiguous sweep; it clamps instead of over-rotating.
    expect(rotateWheelBy(0, 179)).toBe(270);
    expect(rotateWheelBy(0, -179)).toBe(-270);
  });

  it('treats a >180 degree sweep as its shortest equivalent', () => {
    // 240° clockwise is the same gesture as 120° counter-clockwise.
    expect(rotateWheelBy(0, 240)).toBe(-270);
  });

  it('crosses the atan2 seam without jumping a full turn', () => {
    // 179 -> -179 is a +2 degree move, not -358.
    expect(normalizeAngleDelta(-179 - 179)).toBeCloseTo(2, 10);
    expect(normalizeAngleDelta(179 - -179)).toBeCloseTo(-2, 10);
    expect(rotateWheelBy(0, -179 - 179)).toBeCloseTo(4.5, 10);
  });

  it('is stable for a pointer that barely moves', () => {
    const start = rotateWheelBy(0, 30);
    const same = rotateWheelBy(start, 0);
    expect(same).toBe(start);
  });
});

describe('auto-centre', () => {
  it('decays towards zero and snaps under the detent', () => {
    const once = decayWheelDeg(270, 0.016);
    expect(once).toBeLessThan(270);
    expect(once).toBeGreaterThan(0);

    // Over ~1 s the wheel is back at exactly zero.
    let deg = 270;
    for (let i = 0; i < 70; i += 1) deg = decayWheelDeg(deg, 1 / 60);
    expect(deg).toBe(0);
  });

  it('never overshoots and is frame-rate independent', () => {
    const at60 = (() => {
      let deg = 200;
      for (let i = 0; i < 30; i += 1) deg = decayWheelDeg(deg, 1 / 60);
      return deg;
    })();
    const at120 = (() => {
      let deg = 200;
      for (let i = 0; i < 60; i += 1) deg = decayWheelDeg(deg, 1 / 120);
      return deg;
    })();
    expect(at60).toBeGreaterThan(0);
    expect(Math.abs(at60 - at120)).toBeLessThan(1); // same wall-clock time
  });

  it('snaps tiny angles to straight (no jitter)', () => {
    expect(decayWheelDeg(WHEEL_CENTER_DETENT_DEG, 0.016)).toBe(0);
    expect(decayWheelDeg(-0.1, 0.016)).toBe(0);
  });
});

describe('center detent', () => {
  it('reads angles under the detent as straight', () => {
    expect(applyCenterDetent(4.9, 5)).toBe(0);
    expect(applyCenterDetent(-4.9, 5)).toBe(0);
    expect(applyCenterDetent(5, 5)).toBe(5);
    expect(applyCenterDetent(-12, 5)).toBe(-12);
  });

  it('does not swallow a slow drag (regression)', () => {
    // A slow thumb move adds ~3.75 deg per frame; if the detent were written
    // back into the accumulator the wheel would never leave straight.
    let acc = 0;
    const perFrame = 3.75;
    for (let i = 0; i < 24; i += 1) {
      acc = rotateWheelBy(acc, perFrame / 2.25);
      // The displayed angle may read 0 early on...
      applyCenterDetent(acc, 5);
    }
    // ...but the accumulator must have kept every degree.
    expect(acc).toBeCloseTo(perFrame * 24, 6);
    expect(applyCenterDetent(acc, 5)).toBeCloseTo(90, 6);
  });
});
