import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  createRoadCarWheels,
  createWheelRigForTest,
  STEER_GAIN,
  STEER_LERP,
  WHEEL_WIDTH_SCALE,
} from './RoadCarFactory';

/**
 * Wheel rig — steering (yaw) and rolling (spin) are separate axes.
 *
 * Axis contract (matches the shipped GLBs and was measured at runtime):
 *   after `orient`: +X = forward, +Y = up, +Z = right
 *   wheel mesh local X = lateral axle
 * Therefore in the pivots: steering = rotation.y, rolling = rotation.x.
 *
 * The synthetic model mirrors the asset convention (cylinder axle along X),
 * so the test fails if the axes are ever swapped again.
 */

const STEER_MAX = 0.62;

function buildCar(): {
  root: THREE.Group;
  orient: THREE.Group;
  meshes: THREE.Mesh[];
} {
  const root = new THREE.Group();
  const orient = new THREE.Group();
  root.add(orient);

  const body = new THREE.Mesh(new THREE.BoxGeometry(4, 1, 2), new THREE.MeshBasicMaterial());
  body.name = 'car body';
  orient.add(body);

  // Asset convention: the tyre's axle is the geometry X axis.
  const wheelGeometry = new THREE.CylinderGeometry(0.4, 0.4, 0.25, 16);
  wheelGeometry.rotateZ(Math.PI / 2);

  const meshes: THREE.Mesh[] = [];
  const wheels: Array<[string, number, number]> = [
    ['wheel fl', 1.4, -0.9],
    ['wheel fr', 1.4, 0.9],
    ['wheel bl', -1.4, -0.9],
    ['wheel br', -1.4, 0.9],
  ];
  for (const [name, x, z] of wheels) {
    const wheel = new THREE.Mesh(wheelGeometry, new THREE.MeshBasicMaterial());
    wheel.name = name;
    wheel.position.set(x, 0.4, z);
    orient.add(wheel);
    meshes.push(wheel);
  }
  return { root, orient, meshes };
}

function makeRig() {
  const { root, orient, meshes } = buildCar();
  const rig = createWheelRigForTest(orient, root)!;
  const controller = createRoadCarWheels({
    radius: rig.radius,
    frontPivots: rig.frontPivots,
    rollPivots: rig.rollPivots,
    currentSteer: 0,
    roll: 0,
  });
  return { root, orient, meshes, rig, controller };
}

const settle = (controller: { update(steer: number, distance: number): void }, steer: number): void => {
  // Enough fixed steps for the 0.3 lerp to converge (~<0.1%).
  for (let i = 0; i < 60; i += 1) controller.update(steer, 0);
};

describe('wheel rig — steering', () => {
  it('has two front yaw pivots and four roll pivots', () => {
    const { rig } = makeRig();
    expect(rig.frontPivots).toHaveLength(2);
    expect(rig.rollPivots).toHaveLength(4);
    expect(rig.steerKeys.sort()).toEqual(['wheel_fl', 'wheel_fr']);
    expect(rig.radius).toBeGreaterThan(0);
  });

  it('steers right for +steer and left for -steer (sign + magnitude)', () => {
    const { rig, controller } = makeRig();

    settle(controller, STEER_MAX);
    for (const pivot of rig.frontPivots) {
      // Right = negative Y rotation, at the full physics lock.
      expect(pivot.rotation.y).toBeCloseTo(-STEER_MAX, 3);
      // The tyres never show more lock than the physics allows.
      expect(Math.abs(pivot.rotation.y)).toBeLessThanOrEqual(STEER_MAX + 1e-6);
    }

    settle(controller, -STEER_MAX);
    for (const pivot of rig.frontPivots) {
      expect(pivot.rotation.y).toBeCloseTo(STEER_MAX, 3);
    }

    settle(controller, 0);
    for (const pivot of rig.frontPivots) {
      expect(Math.abs(pivot.rotation.y)).toBeLessThan(0.01);
    }
  });

  it('turns the tyres proportionally to the steering input', () => {
    const { rig, controller } = makeRig();
    const yawAt = (steer: number): number => {
      settle(controller, steer);
      return rig.frontPivots[0]!.rotation.y;
    };

    const full = Math.abs(yawAt(STEER_MAX));
    const half = Math.abs(yawAt(STEER_MAX / 2));
    const quarter = Math.abs(yawAt(STEER_MAX / 4));

    // Half the steer = half the tyre angle: the wheel and tyres are geared 1:1.
    expect(half / full).toBeCloseTo(0.5, 3);
    expect(quarter / full).toBeCloseTo(0.25, 3);
    expect(STEER_GAIN).toBe(1);
  });

  it('never yaws the rear wheels', () => {
    const { rig, controller } = makeRig();
    settle(controller, STEER_MAX);
    const rearRollPivots = rig.rollPivots.filter((pivot) => !/wheel_f/.test(pivot.name));
    expect(rearRollPivots).toHaveLength(2);
    for (const pivot of rearRollPivots) {
      // Rear wheels only have a roll pivot; its own yaw stays zero...
      expect(pivot.rotation.y).toBe(0);
      // ...and no ancestor of the rear wheel is a steer pivot.
      let node: THREE.Object3D | null = pivot;
      while (node) {
        expect(node.name.startsWith('wheel-steer:')).toBe(false);
        node = node.parent;
      }
    }
  });

  it('keeps the wheel centres fixed through the whole steer sweep', () => {
    const { rig, controller } = makeRig();
    const centres = () =>
      rig.rollPivots.map((pivot) => {
        const v = new THREE.Vector3();
        pivot.getWorldPosition(v);
        return v;
      });

    const before = centres();
    settle(controller, STEER_MAX);
    const right = centres();
    settle(controller, -STEER_MAX);
    const left = centres();

    for (let i = 0; i < before.length; i += 1) {
      expect(right[i]!.distanceTo(before[i]!)).toBeLessThan(1e-6);
      expect(left[i]!.distanceTo(before[i]!)).toBeLessThan(1e-6);
    }
  });

  it('smooths the steering instead of snapping', () => {
    const { rig, controller } = makeRig();
    controller.update(STEER_MAX, 0);
    const steered = Math.abs(rig.frontPivots[0]!.rotation.y);
    // One step = exactly one lerp fraction of the target.
    expect(steered).toBeCloseTo(STEER_MAX * STEER_GAIN * STEER_LERP, 5);
    expect(STEER_LERP).toBe(0.3);
  });
});

describe('wheel rig — rolling', () => {
  it('spins all four wheels about their own axle (X), never cambering', () => {
    const { rig, controller } = makeRig();

    controller.update(0, 1);
    const rotations = rig.rollPivots.map((pivot) => ({
      x: pivot.rotation.x,
      z: pivot.rotation.z,
    }));

    for (const rotation of rotations) {
      expect(Math.abs(rotation.x)).toBeGreaterThan(0.01);
      // Z is the car's forward axis: rolling it would camber the tyre.
      expect(rotation.z).toBe(0);
    }
    expect(new Set(rotations.map((r) => Math.sign(r.x))).size).toBe(1);
  });

  it('reverses the spin when driving backwards', () => {
    const { rig, controller } = makeRig();
    controller.update(0, 1);
    const forward = rig.rollPivots[0]!.rotation.x;
    controller.update(0, -2);
    expect(rig.rollPivots[0]!.rotation.x).toBeGreaterThan(forward);
  });

  it('rolls by distance / radius', () => {
    const { rig, controller } = makeRig();
    controller.update(0, rig.radius);
    expect(rig.rollPivots[0]!.rotation.x).toBeCloseTo(-1, 5);
  });
});

describe('wheel rig — structure', () => {
  it('re-parents meshes (shared geometry) and centres them in the pivot', () => {
    const { rig, meshes } = makeRig();
    for (const mesh of meshes) {
      const pivot = mesh.parent;
      expect(pivot?.name.startsWith('wheel-roll:')).toBe(true);
      // Centred: the mesh transform inside the pivot is pure rotation/scale.
      expect(mesh.position.length()).toBeLessThan(1e-6);
    }
    expect(rig.rollPivots).toHaveLength(4);
  });

  it('trims the tyre width along the axle by 4%', () => {
    const { meshes } = makeRig();
    for (const mesh of meshes) {
      expect(mesh.scale.x).toBeCloseTo(WHEEL_WIDTH_SCALE, 5);
    }
  });

  it('finds wheels by name even when they are not the shipped names', () => {
    // Fallback path: unnatural names, classified by position.
    const root = new THREE.Group();
    const orient = new THREE.Group();
    root.add(orient);
    const geometry = new THREE.CylinderGeometry(0.35, 0.35, 0.22, 12);
    geometry.rotateZ(Math.PI / 2);
    const placements: Array<[string, number, number]> = [
      ['tire_a', 1.5, -0.85],
      ['tire_b', 1.5, 0.85],
      ['tire_c', -1.5, -0.85],
      ['tire_d', -1.5, 0.85],
    ];
    for (const [name, x, z] of placements) {
      const wheel = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
      wheel.name = name;
      wheel.position.set(x, 0.35, z);
      orient.add(wheel);
    }

    const rig = createWheelRigForTest(orient, root);
    expect(rig).not.toBeNull();
    expect(rig!.rollPivots).toHaveLength(4);
    expect(rig!.frontPivots).toHaveLength(2);
    // The two pivots with the largest local X are the front axle.
    const frontX = rig!.frontPivots.map((pivot) => pivot.position.x);
    expect(frontX.every((x) => x > 0)).toBe(true);
  });
});
