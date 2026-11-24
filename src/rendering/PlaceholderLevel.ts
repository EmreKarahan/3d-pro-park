import * as THREE from 'three';
import type { LevelContent } from '../core/LevelContent';
import { disposeObjectTree } from './SceneManager';

/**
 * Phase 4 stand-in level: one boxy car driving a slow circle so the follow
 * camera, resize handling and dispose path can be verified visually before
 * real map/vehicle data exists (Phases 5-6 replace this entirely).
 */

const ORBIT_RADIUS = 8;
const ORBIT_SPEED = 0.55; // radians/second

export class PlaceholderLevel implements LevelContent {
  readonly levelId: string;
  readonly root: THREE.Group;
  readonly car: THREE.Group;

  private angle = 0;

  constructor(levelId = 'placeholder-01') {
    this.levelId = levelId;
    this.root = new THREE.Group();
    this.root.name = `level:${levelId}`;

    this.car = this.buildCar();
    this.root.add(this.car);
    this.placeCar();
  }

  /** The follow camera tracks the car group (position + heading). */
  get cameraTarget(): THREE.Object3D {
    return this.car;
  }

  /** Fixed-step motion: constant angular speed around a circle. */
  update(fixedDelta: number): void {
    this.angle = (this.angle + ORBIT_SPEED * fixedDelta) % (Math.PI * 2);
    this.placeCar();
  }

  dispose(): string[] {
    const released = disposeObjectTree(this.root);
    this.root.removeFromParent();
    released.push('level-root:detach');
    return released;
  }

  private placeCar(): void {
    const x = Math.cos(this.angle) * ORBIT_RADIUS;
    const z = Math.sin(this.angle) * ORBIT_RADIUS;
    this.car.position.set(x, 0, z);
    // Forward is -Z: this heading makes the car drive along the tangent.
    this.car.rotation.y = Math.PI - this.angle;
  }

  private buildCar(): THREE.Group {
    const car = new THREE.Group();
    car.name = 'placeholder-car';

    const bodyGeometry = new THREE.BoxGeometry(1.8, 0.7, 4);
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: 0xff6b35,
      roughness: 0.45,
      metalness: 0.15,
    });
    const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
    body.name = 'car-body';
    body.position.y = 0.85;
    car.add(body);

    const cabinGeometry = new THREE.BoxGeometry(1.5, 0.6, 1.8);
    const cabinMaterial = new THREE.MeshStandardMaterial({
      color: 0x1b2530,
      roughness: 0.25,
      metalness: 0.4,
    });
    const cabin = new THREE.Mesh(cabinGeometry, cabinMaterial);
    cabin.name = 'car-cabin';
    cabin.position.set(0, 1.45, 0.15);
    car.add(cabin);

    const wheelGeometry = new THREE.CylinderGeometry(0.35, 0.35, 0.26, 12);
    const wheelMaterial = new THREE.MeshStandardMaterial({
      color: 0x14181d,
      roughness: 0.9,
      metalness: 0,
    });

    for (const [x, z] of [
      [-0.92, -1.3],
      [0.92, -1.3],
      [-0.92, 1.3],
      [0.92, 1.3],
    ] as const) {
      const wheel = new THREE.Mesh(wheelGeometry, wheelMaterial);
      wheel.name = 'car-wheel';
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.35, z);
      car.add(wheel);
    }

    // Nose marker so heading is readable while orbiting.
    const noseGeometry = new THREE.BoxGeometry(0.5, 0.16, 0.35);
    const noseMaterial = new THREE.MeshStandardMaterial({
      color: 0xffe066,
      emissive: 0xffe066,
      emissiveIntensity: 0.35,
      roughness: 0.6,
    });
    const nose = new THREE.Mesh(noseGeometry, noseMaterial);
    nose.name = 'car-nose';
    nose.position.set(0, 0.9, -2.05);
    car.add(nose);

    return car;
  }
}

/** Default loader used until Phase 5 injects a MapBuilder-backed one. */
export function createPlaceholderLevel(levelId: string): LevelContent {
  return new PlaceholderLevel(levelId);
}
