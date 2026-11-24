import * as THREE from 'three';

/**
 * Owns the long-lived Three.js scene: background, the environment slot
 * (lights/ground/grid) and the level-content slot.
 *
 * Phase 5+ replaces the default environment with per-map output from
 * `EnvironmentFactory` via `setEnvironment()`; the default one is rebuilt when
 * a level has no environment of its own.
 */

export interface SceneManagerOptions {
  /** Ground plane edge length for the default environment. Default 200. */
  groundSize?: number;
  /** Grid lines per side for the default environment. Default 100. */
  gridDivisions?: number;
  /** Enable scene fog in the default environment. Default false. */
  fog?: boolean;
}

export interface SceneManagerDisposal {
  /** Human-readable list of everything released. */
  released: string[];
}

export const DEFAULT_BACKGROUND = 0x0b0f14;

/**
 * Disposes geometries/materials under `root` and detaches its children.
 * Returns one label per released resource (used by dispose logs/tests).
 */
export function disposeObjectTree(root: THREE.Object3D): string[] {
  const released: string[] = [];

  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    const geometry = mesh.geometry as THREE.BufferGeometry | undefined;
    if (geometry && typeof geometry.dispose === 'function') {
      geometry.dispose();
      released.push(`geometry:${geometry.type || 'BufferGeometry'}`);
    }

    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(material)) {
      for (const entry of material) {
        entry.dispose();
        released.push(`material:${entry.type}`);
      }
    } else if (material && typeof material.dispose === 'function') {
      material.dispose();
      released.push(`material:${material.type}`);
    }
  });

  root.clear();
  return released;
}

export class SceneManager {
  readonly scene: THREE.Scene;
  /** Level content slot — MapBuilder output goes here. */
  readonly worldRoot: THREE.Group;
  /** Environment slot: default lights/ground/grid or a map environment. */
  private readonly environmentRoot: THREE.Group;
  private readonly groundSize: number;
  private readonly gridDivisions: number;
  private readonly fogEnabled: boolean;
  private disposed = false;

  constructor(options: SceneManagerOptions = {}) {
    this.groundSize = options.groundSize ?? 200;
    this.gridDivisions = options.gridDivisions ?? 100;
    this.fogEnabled = options.fog ?? false;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(DEFAULT_BACKGROUND);

    this.environmentRoot = new THREE.Group();
    this.environmentRoot.name = 'environment';
    this.scene.add(this.environmentRoot);

    this.worldRoot = new THREE.Group();
    this.worldRoot.name = 'world';
    this.scene.add(this.worldRoot);

    this.resetEnvironment();
  }

  /** Attaches level content; previous children are detached (not disposed). */
  setWorld(object: THREE.Object3D | null): void {
    this.worldRoot.clear();
    if (object) this.worldRoot.add(object);
  }

  /**
   * Swaps the environment (lights/ground/grid).
   * `null` restores the built-in default environment.
   */
  setEnvironment(object: THREE.Object3D | null): string[] {
    if (this.disposed) return [];
    const released = disposeObjectTree(this.environmentRoot);
    if (object) {
      this.environmentRoot.add(object);
    } else {
      this.buildDefaultEnvironment();
    }
    return released;
  }

  /** Disposes the current environment and rebuilds the built-in default. */
  resetEnvironment(): void {
    if (this.disposed) return;
    disposeObjectTree(this.environmentRoot);
    this.buildDefaultEnvironment();
    this.scene.background = new THREE.Color(DEFAULT_BACKGROUND);
    this.scene.fog = this.fogEnabled
      ? new THREE.Fog(DEFAULT_BACKGROUND, 40, 140)
      : null;
  }

  /** All environment children (debug aid). */
  get environment(): THREE.Group {
    return this.environmentRoot;
  }

  /** Disposes ground, grid, lights and any remaining world content. */
  dispose(): SceneManagerDisposal {
    if (this.disposed) return { released: [] };
    this.disposed = true;

    const released: string[] = [];
    released.push(...disposeObjectTree(this.worldRoot));
    released.push(...disposeObjectTree(this.environmentRoot));
    this.scene.remove(this.worldRoot);
    this.scene.remove(this.environmentRoot);
    released.push('scene:detach(environment)');
    released.push('scene:detach(world)');
    return { released };
  }

  private buildDefaultEnvironment(): void {
    const hemi = new THREE.HemisphereLight(0xdfe9ff, 0x2a2f36, 1.1);
    hemi.position.set(0, 30, 0);
    hemi.name = 'hemi-light';
    this.environmentRoot.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff3e0, 1.6);
    sun.position.set(14, 20, 10);
    sun.name = 'sun-light';
    sun.castShadow = false;
    this.environmentRoot.add(sun);

    const fill = new THREE.DirectionalLight(0x8fb6ff, 0.35);
    fill.position.set(-10, 8, -12);
    fill.name = 'fill-light';
    this.environmentRoot.add(fill);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(this.groundSize, this.groundSize),
      new THREE.MeshStandardMaterial({ color: 0x232a33, roughness: 0.95, metalness: 0 }),
    );
    ground.name = 'ground';
    ground.rotation.x = -Math.PI / 2;
    this.environmentRoot.add(ground);

    const grid = new THREE.GridHelper(this.groundSize, this.gridDivisions, 0x3d4a5c, 0x2a333f);
    grid.name = 'grid';
    grid.position.y = 0.01;
    const gridMaterial = grid.material as THREE.Material;
    gridMaterial.transparent = true;
    gridMaterial.opacity = 0.6;
    gridMaterial.depthWrite = false;
    this.environmentRoot.add(grid);
  }
}
