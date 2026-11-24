import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SkinManager, applySkin } from './SkinManager';
import type { VehicleSkinTargets } from '../content/cars/types';

const SKIN_TARGETS: VehicleSkinTargets = {
  body: ['body'],
  wheels: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'],
};

function mesh(name: string, materialName = name, color = 0xffffff): THREE.Mesh {
  const material = new THREE.MeshStandardMaterial({ color });
  material.name = materialName;
  const object = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  object.name = name;
  return object;
}

function buildCar(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'vehicle-root:test';
  root.add(mesh('body'));
  root.add(mesh('wheel_fl'));
  root.add(mesh('wheel_fr'));
  root.add(mesh('wheel_rl'));
  root.add(mesh('wheel_rr'));
  root.add(mesh('cabin'));
  return root;
}

describe('SkinManager', () => {
  it('resolves body and all four wheels from a primitive car', () => {
    const root = buildCar();

    const targets = applySkin(root, SKIN_TARGETS, { bodyColor: 0xff0000, wheelColor: 0x111111 });

    expect(targets.has('body')).toBe(true);
    expect(targets.has('wheel_fl')).toBe(true);
    expect(targets.has('wheel_fr')).toBe(true);
    expect(targets.has('wheel_rl')).toBe(true);
    expect(targets.has('wheel_rr')).toBe(true);
    expect(targets.size).toBe(5);

    expect(targets.get('body')?.color.getHex()).toBe(0xff0000);
    expect(targets.get('wheel_fl')?.color.getHex()).toBe(0x111111);
  });

  it('applies roughness/metalness to the body material', () => {
    const root = buildCar();

    const targets = applySkin(root, SKIN_TARGETS, {
      bodyColor: '#00ff00',
      roughness: 0.12,
      metalness: 0.88,
    });

    const body = targets.get('body');
    expect(body?.roughness).toBe(0.12);
    expect(body?.metalness).toBe(0.88);
    expect(body?.color.getHex()).toBe(0x00ff00);
  });

  it('writes the new material back onto the meshes (not just the map)', () => {
    const root = buildCar();
    const targets = applySkin(root, SKIN_TARGETS, { bodyColor: 0x123456 });

    const bodyMesh = root.getObjectByName('body') as THREE.Mesh;
    expect(bodyMesh.material).toBe(targets.get('body'));
    expect((bodyMesh.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0x123456);
  });

  it('matches targets by material name too (exporter naming differences)', () => {
    const root = new THREE.Group();
    // Mesh named generically, material carries the skin target name.
    root.add(mesh('Object_4', 'body'));
    root.add(mesh('Object_7', 'wheel_fl'));

    const targets = applySkin(root, SKIN_TARGETS);

    expect(targets.has('body')).toBe(true);
    expect(targets.has('wheel_fl')).toBe(true);
  });

  it('falls back to any mesh named wheel* when skinTargets.wheels is empty', () => {
    const root = new THREE.Group();
    root.add(mesh('body'));
    root.add(mesh('wheel_front_left'));
    root.add(mesh('wheel_front_right'));

    const targets = applySkin(root, { body: ['body'], wheels: [] });

    expect(targets.size).toBe(3); // body + two wheels
    expect(targets.has('wheel_fl')).toBe(true);
    expect(targets.has('wheel_fr')).toBe(true);
  });

  it('silently skips targets that do not exist (no throw, partial map)', () => {
    const root = new THREE.Group();
    root.add(mesh('body'));

    expect(() =>
      applySkin(root, { body: ['body'], wheels: ['missing_wheel_a', 'missing_wheel_b'] }),
    ).not.toThrow();

    const targets = applySkin(root, { body: ['body'], wheels: ['missing_wheel_a'] });
    expect(targets.size).toBe(1);
    expect(targets.has('body')).toBe(true);
    expect(targets.has('wheel_fl')).toBe(false);
  });

  it('returns an empty map (no throw) when nothing matches at all', () => {
    const root = new THREE.Group();
    root.add(mesh('chassis'));

    const targets = applySkin(root, { body: ['nope'], wheels: ['nope_too'] });

    expect(targets.size).toBe(0);
  });

  it('ignores meshes without standard materials', () => {
    const root = new THREE.Group();
    const basic = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    basic.name = 'body';
    root.add(basic);
    root.add(mesh('wheel_fl'));

    const targets = applySkin(root, SKIN_TARGETS);

    expect(targets.has('body')).toBe(false);
    expect(targets.has('wheel_fl')).toBe(true);
  });

  it('disposes every resolved material exactly once', () => {
    const manager = new SkinManager();
    const root = buildCar();
    const targets = manager.apply(root, SKIN_TARGETS);

    const materials = [...targets.values()];
    const disposed: THREE.Material[] = [];
    for (const material of materials) {
      material.addEventListener('dispose', () => disposed.push(material));
    }

    const released = manager.dispose(targets);

    expect(released).toHaveLength(5);
    expect(disposed).toHaveLength(5);
    expect(targets.size).toBe(0);
  });
});
