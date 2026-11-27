import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createRoadCarWheels, createWheelRigForTest } from './RoadCarFactory';

/**
 * Wheel rig (task 1): front wheels yaw with the steering, all four roll with
 * the travelled distance, and geometry is only re-parented (never cloned).
 *
 * A synthetic model is used so the test does not depend on GLB loading: it has
 * the same node names the asset pack uses ("wheel fl" / "wheel_fr" ...).
 */

function buildCar(): { root: THREE.Group; orient: THREE.Group; meshes: THREE.Mesh[] } {
  const root = new THREE.Group();
  const orient = new THREE.Group();
  root.add(orient);

  const body = new THREE.Mesh(new THREE.BoxGeometry(4, 1, 2), new THREE.MeshBasicMaterial());
  body.name = 'car body';
  orient.add(body);

  const meshes: THREE.Mesh[] = [];
  const wheelGeometry = new THREE.CylinderGeometry(0.4, 0.4, 0.25, 12);
  for (const [name, x, z] of [
    ['wheel fl', 1.4, -0.9],
    ['wheel fr', 1.4, 0.9],
    ['wheel bl', -1.4, -0.9],
    ['wheel br', -1.4, 0.9],
  ] as Array<[string, number, number]>) {
    const wheel = new THREE.Mesh(wheelGeometry, new THREE.MeshBasicMaterial());
    wheel.name = name;
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(x, 0.4, z);
    orient.add(wheel);
    meshes.push(wheel);
  }
  return { root, orient, meshes };
}

describe('wheel rig', () => {
  it('builds one roll pivot per wheel and a steer pivot per front wheel', () => {
    const { root, orient } = buildCar();
    const rig = createWheelRigForTest(orient, root);
    expect(rig).not.toBeNull();
    expect(rig!.rollPivots).toHaveLength(4);
    expect(rig!.frontPivots).toHaveLength(2);
    expect(rig!.radius).toBeGreaterThan(0);
    // Front pivots are named after the front wheels only.
    expect(rig!.frontPivots.map((p) => p.name).sort()).toEqual([
      'wheel-steer:wheel_fl',
      'wheel-steer:wheel_fr',
    ]);
  });

  it('re-parents the existing meshes instead of cloning geometry', () => {
    const { root, orient, meshes } = buildCar();
    const geometries = meshes.map((mesh) => mesh.geometry);
    const rig = createWheelRigForTest(orient, root)!;
    // Every original mesh is now under a roll pivot, with the same geometry.
    for (const mesh of meshes) {
      const pivot = mesh.parent;
      expect(pivot?.name.startsWith('wheel-roll:')).toBe(true);
      expect(geometries).toContain(mesh.geometry);
    }
    expect(rig.rollPivots).toHaveLength(4);
  });

  it('steers right for a positive 2D steer angle and left for negative', () => {
    const { root, orient } = buildCar();
    const rig = createWheelRigForTest(orient, root)!;
    const wheels = createRoadCarWheels({
      radius: rig.radius,
      frontPivots: rig.frontPivots,
      rollPivots: rig.rollPivots,
      currentSteer: 0,
      roll: 0,
    });

    // 2D positive steer = clockwise = "right": +X wheel direction moves to +Z,
    // which is a NEGATIVE Y rotation.
    for (let i = 0; i < 40; i += 1) wheels.update(0.6, 0);
    for (const pivot of rig.frontPivots) expect(pivot.rotation.y).toBeCloseTo(-0.6, 2);

    for (let i = 0; i < 40; i += 1) wheels.update(-0.6, 0);
    for (const pivot of rig.frontPivots) expect(pivot.rotation.y).toBeCloseTo(0.6, 2);
  });

  it('rolls every wheel with distance and reverses when driving backwards', () => {
    const { root, orient } = buildCar();
    const rig = createWheelRigForTest(orient, root)!;
    const wheels = createRoadCarWheels({
      radius: rig.radius,
      frontPivots: rig.frontPivots,
      rollPivots: rig.rollPivots,
      currentSteer: 0,
      roll: 0,
    });

    wheels.update(0, 1);
    const forward = rig.rollPivots.map((pivot) => pivot.rotation.z);
    expect(forward.every((value) => Math.abs(value) > 0.01)).toBe(true);
    expect(new Set(forward.map((value) => Math.sign(value))).size).toBe(1);

    const before = forward[0]!;
    wheels.update(0, -2);
    expect(rig.rollPivots[0]!.rotation.z).toBeGreaterThan(before);
  });
  it('smooths the steer angle instead of snapping', () => {
    const { root, orient } = buildCar();
    const rig = createWheelRigForTest(orient, root)!;
    const wheels = createRoadCarWheels({
      radius: rig.radius,
      frontPivots: rig.frontPivots,
      rollPivots: rig.rollPivots,
      currentSteer: 0,
      roll: 0,
    });
    wheels.update(1, 0);
    // One step moves ~25% of the way, not the whole angle.
    const steered = Math.abs(rig.frontPivots[0]!.rotation.y);
    expect(steered).toBeGreaterThan(0.1);
    expect(steered).toBeLessThan(0.4);
  });
});
