import { describe, expect, it } from 'vitest';
import { ParkingObjective, angleDifference, type LevelEventSink, type ParkingObjectiveConfig } from './ParkingObjective';
import { ScoringSystem } from './ScoringSystem';
import type { LevelCompletedPayload } from './ScoringSystem';

const FIXED_DT = 1 / 60;

function sink(): { events: LevelEventSink; calls: LevelCompletedPayload[] } {
  const calls: LevelCompletedPayload[] = [];
  return {
    calls,
    events: {
      emit: (_event, payload) => {
        calls.push(payload);
      },
    },
  };
}

function config(overrides: Partial<ParkingObjectiveConfig> = {}): ParkingObjectiveConfig {
  return {
    spotPos: { x: 10, z: -4 },
    headingY: Math.PI / 2,
    posTolerance: 1.5,
    angleToleranceDeg: 10,
    requiredSecondsInside: 1,
    ...overrides,
  };
}

function run(objective: ParkingObjective, seconds: number, vehicle: { x: number; z: number; heading: number }): void {
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i += 1) objective.update(FIXED_DT, vehicle);
}

describe('ParkingObjective', () => {
  it('completes after the required hold time inside the slot and aligned', () => {
    const { events, calls } = sink();
    const objective = new ParkingObjective(config(), { levelId: 'level_001', events });
    const parked = { x: 10, z: -4, heading: Math.PI / 2 };

    run(objective, 0.9, parked);
    expect(objective.isCompleted).toBe(false);
    expect(calls).toHaveLength(0);
    expect(objective.state.progress).toBeGreaterThan(0.8);

    run(objective, 0.2, parked);

    expect(objective.isCompleted).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.levelId).toBe('level_001');
    expect(calls[0]?.stars).toBeGreaterThanOrEqual(1);
    expect(calls[0]?.timeMs).toBeGreaterThanOrEqual(1000);
  });

  it('never completes when the heading is outside the angle tolerance', () => {
    const { events, calls } = sink();
    const objective = new ParkingObjective(config(), { levelId: 'level_001', events });
    // 45° off the required 90° heading.
    const misaligned = { x: 10, z: -4, heading: Math.PI / 2 + Math.PI / 4 };

    run(objective, 3, misaligned);

    expect(objective.state.inRange).toBe(true);
    expect(objective.state.aligned).toBe(false);
    expect(objective.state.inside).toBe(false);
    expect(objective.state.angleErrorDeg).toBeCloseTo(45, 4);
    expect(objective.state.progress).toBe(0);
    expect(objective.isCompleted).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('drains progress when the vehicle leaves before the timer elapses', () => {
    const { events, calls } = sink();
    const objective = new ParkingObjective(config(), { levelId: 'level_001', events });
    const parked = { x: 10, z: -4, heading: Math.PI / 2 };
    const outside = { x: 30, z: 30, heading: Math.PI / 2 };

    run(objective, 0.6, parked);
    const peak = objective.state.progress;
    expect(peak).toBeGreaterThan(0.5);

    run(objective, 0.3, outside);

    expect(objective.state.progress).toBeLessThan(peak);
    expect(objective.state.inRange).toBe(false);
    expect(objective.isCompleted).toBe(false);
    expect(calls).toHaveLength(0);

    // Full drain back to zero after enough time outside.
    run(objective, 2, outside);
    expect(objective.state.progress).toBe(0);
  });

  it('keeps progress while the vehicle only wiggles inside the tolerance', () => {
    const { events, calls } = sink();
    const objective = new ParkingObjective(config(), { levelId: 'level_001', events });

    run(objective, 0.5, { x: 10.2, z: -3.9, heading: Math.PI / 2 });
    run(objective, 0.6, { x: 9.8, z: -4.1, heading: Math.PI / 2 + 0.1 });

    expect(objective.isCompleted).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it('emits level:completed exactly once', () => {
    const { events, calls } = sink();
    const objective = new ParkingObjective(config(), { levelId: 'level_001', events });
    const parked = { x: 10, z: -4, heading: Math.PI / 2 };

    run(objective, 3, parked);

    expect(calls).toHaveLength(1);
    expect(objective.state.completed).toBe(true);
  });

  it('uses the injected scoring system for the star payload', () => {
    const { events, calls } = sink();
    const scoring = new ScoringSystem();
    scoring.begin(0);
    scoring.addCollision();
    scoring.addCollision();

    const objective = new ParkingObjective(config({ requiredSecondsInside: 0.5 }), {
      levelId: 'level_001',
      events,
      scoring,
      collisionCount: () => scoring.collisionCount,
    });

    run(objective, 1, { x: 10, z: -4, heading: Math.PI / 2 });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.collisionCount).toBe(2);
    // 1s run, 2 collisions with 0 free collisions ⇒ 3 - 2 = 1 star.
    expect(calls[0]?.stars).toBe(1);
  });

  it('resets cleanly for a retry', () => {
    const { events } = sink();
    const objective = new ParkingObjective(config(), { levelId: 'level_001', events });
    run(objective, 1.5, { x: 10, z: -4, heading: Math.PI / 2 });
    expect(objective.isCompleted).toBe(true);

    objective.reset();

    expect(objective.isCompleted).toBe(false);
    expect(objective.state.progress).toBe(0);
    expect(objective.state.elapsedSeconds).toBe(0);
  });

  it('ignores non-positive dt', () => {
    const { events } = sink();
    const objective = new ParkingObjective(config(), { levelId: 'level_001', events });
    const before = objective.state.elapsedSeconds;

    objective.update(0, { x: 10, z: -4, heading: Math.PI / 2 });
    objective.update(Number.NaN, { x: 10, z: -4, heading: Math.PI / 2 });

    expect(objective.state.elapsedSeconds).toBe(before);
  });

  it('computes the shortest angular difference across the ±PI seam', () => {
    expect(angleDifference(0.1, -0.1)).toBeCloseTo(0.2, 6);
    // 3.0416 vs -3.0416 is +6.0832 raw ⇒ wrapped to -0.2 (short way round).
    expect(Math.abs(angleDifference(Math.PI - 0.1, -Math.PI + 0.1))).toBeCloseTo(0.2, 6);
    expect(angleDifference(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(-0.2, 6);
    expect(Math.abs(angleDifference(Math.PI, 0))).toBeCloseTo(Math.PI, 6);
  });
});
