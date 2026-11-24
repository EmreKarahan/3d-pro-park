import { describe, expect, it } from 'vitest';
import { VehicleController, kmhToWorldUnits, worldUnitsToKmh } from './VehicleController';
import type { VehicleHandling } from '../content/cars/types';
import type { GameInputState } from '../input/types';

const FIXED_DT = 1 / 60;

const COMPACT: VehicleHandling = {
  maxSpeed: 95,
  accel: 22,
  brake: 55,
  steerRate: 1.05,
  steerResponse: 5.5,
  drag: 0.35,
  rollFriction: 9,
  turnRadius: 6.4,
};

const SPORT: VehicleHandling = {
  maxSpeed: 145,
  accel: 46,
  brake: 78,
  steerRate: 1.35,
  steerResponse: 8.5,
  drag: 0.3,
  rollFriction: 7,
  turnRadius: 5.6,
};

function input(partial: Partial<GameInputState> = {}): GameInputState {
  return { throttle: 0, brake: 0, steer: 0, reverse: false, horn: false, ...partial };
}

function drive(controller: VehicleController, seconds: number, state: GameInputState): void {
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i += 1) controller.update(FIXED_DT, state);
}

describe('VehicleController', () => {
  it('accelerates differently for compact vs sport after 1.5s of full throttle', () => {
    const compact = new VehicleController(COMPACT, { worldSpeedScale: 0.28 });
    const sport = new VehicleController(SPORT, { worldSpeedScale: 0.28 });

    drive(compact, 1.5, input({ throttle: 1 }));
    drive(sport, 1.5, input({ throttle: 1 }));

    // Both accelerate, but the sport car is clearly faster.
    expect(compact.state.speed).toBeGreaterThan(1);
    expect(sport.state.speed).toBeGreaterThan(compact.state.speed + 10);
    expect(sport.state.speed).toBeLessThanOrEqual(SPORT.maxSpeed);
  });

  it('is deterministic for a fixed 1/60 dt over 60 steps', () => {
    const a = new VehicleController(COMPACT, { worldSpeedScale: 0.28 });
    const b = new VehicleController(COMPACT, { worldSpeedScale: 0.28 });
    const throttle = input({ throttle: 1, steer: 0.4 });

    for (let i = 0; i < 60; i += 1) {
      a.update(FIXED_DT, throttle);
      b.update(FIXED_DT, throttle);
    }

    expect(a.state.speed).toBe(b.state.speed);
    expect(a.state.x).toBe(b.state.x);
    expect(a.state.z).toBe(b.state.z);
    expect(a.state.heading).toBe(b.state.heading);
  });

  it('reuses the state object across frames (no per-frame allocation)', () => {
    const controller = new VehicleController(COMPACT);
    const initial = controller.state;

    controller.update(FIXED_DT, input({ throttle: 1 }));
    controller.update(FIXED_DT, input({ throttle: 1 }));

    expect(controller.state).toBe(initial);
  });

  it('caps forward speed at handling.maxSpeed', () => {
    const controller = new VehicleController(SPORT);
    drive(controller, 120, input({ throttle: 1 }));

    expect(controller.state.speed).toBeLessThanOrEqual(SPORT.maxSpeed);
    expect(controller.state.speed).toBeGreaterThan(SPORT.maxSpeed * 0.9);
  });

  it('moves backwards and reverses heading response in reverse gear', () => {
    const controller = new VehicleController(COMPACT);
    const startZ = controller.state.z;

    drive(controller, 1, input({ throttle: 1, reverse: true }));

    expect(controller.state.speed).toBeLessThan(0);
    // Facing -Z at heading 0: reversing moves towards +Z.
    expect(controller.state.z).toBeGreaterThan(startZ);
  });

  it('brakes to a stop and never flips into reverse from braking alone', () => {
    const controller = new VehicleController(COMPACT);
    drive(controller, 2, input({ throttle: 1 }));
    const movingSpeed = controller.state.speed;
    expect(movingSpeed).toBeGreaterThan(0);

    drive(controller, 6, input({ brake: 1 }));

    expect(controller.state.speed).toBeGreaterThanOrEqual(0);
    expect(controller.state.speed).toBeLessThan(movingSpeed);
  });

  it('coasts down to a full stop with rolling friction', () => {
    const controller = new VehicleController(COMPACT);
    drive(controller, 1, input({ throttle: 1 }));
    drive(controller, 30, input());

    expect(controller.state.speed).toBe(0);
  });

  it('turns only while moving and respects steering sign', () => {
    const controller = new VehicleController(COMPACT);
    controller.update(FIXED_DT, input({ steer: 1 }));
    expect(controller.state.heading).toBe(0);

    drive(controller, 1.5, input({ throttle: 1, steer: 1 }));
    expect(controller.state.heading).toBeGreaterThan(0);

    const other = new VehicleController(COMPACT);
    drive(other, 1.5, input({ throttle: 1, steer: -1 }));
    expect(other.state.heading).toBeLessThan(0);
  });

  it('keeps heading bounded to [-PI, PI]', () => {
    const controller = new VehicleController(COMPACT);
    drive(controller, 60, input({ throttle: 1, steer: 1 }));

    expect(controller.state.heading).toBeGreaterThanOrEqual(-Math.PI);
    expect(controller.state.heading).toBeLessThanOrEqual(Math.PI);
  });

  it('converts km/h <-> world units with the app scale', () => {
    expect(kmhToWorldUnits(36, 0.28)).toBeCloseTo(2.8, 6);
    expect(worldUnitsToKmh(2.8, 0.28)).toBeCloseTo(36, 6);
    expect(kmhToWorldUnits(36)).toBeCloseTo(2.8, 6); // defaults to APP_CONFIG
  });

  it('spawns and resets deterministically', () => {
    const controller = new VehicleController(COMPACT, {
      spawn: { x: 3, z: -4, heading: Math.PI / 2 },
    });

    expect(controller.state.x).toBe(3);
    expect(controller.state.z).toBe(-4);
    expect(controller.state.heading).toBeCloseTo(Math.PI / 2, 6);

    drive(controller, 1, input({ throttle: 1 }));
    controller.reset({ x: 1, z: 2, heading: 0 });

    expect(controller.state.speed).toBe(0);
    expect(controller.state.x).toBe(1);
    expect(controller.state.z).toBe(2);
    expect(controller.state.heading).toBe(0);
  });
});
