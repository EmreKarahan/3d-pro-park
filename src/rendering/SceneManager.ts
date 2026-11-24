import * as THREE from 'three';

/**
 * Owns the long-lived scene environment: background, lights, ground and grid.
 *
 * Level geometry is NOT created here. `worldRoot` is the single slot where
 * Phase 5's `MapBuilder` (or the Phase 4 placeholder) attaches its output, so
 * swapping level content never touches the lighting/ground setup.
 */

export interface SceneManagerOptions {
  /** Ground plane edge length in world units. Default 200. */
  groundSize?: number;
  /** Grid lines per side. Default 100. */
  gridDivisions?: number;
  /** Enable scene fog for depth. Default false (mobile fill-rate). */
  fog?: boolean;
}

export interface SceneManagerDisposal {
  /** Human-readable list of everything released. */
  released: string[];
}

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
  /** Level content slot — MapBuilder output goes here in Phase 5. */
  readonly worldRoot: THREE.Group;
  /** Permanent environment (lights/ground/grid). */
  private readonly environmentRoot: THREE.Group;
  private disposed = false;

  constructor(options: SceneManagerOptions = {}) {
    const groundSize = options.groundSize ?? 200;
    const gridDivisions = options.gridDivisions ?? 100;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0f14);
    if (options.fog) {
      this.scene.fog = new THREE.Fog(0x0b0f14, 40, 140);
    }

    this.environmentRoot = new THREE.Group();
    this.environmentRoot.name = 'environment';
    this.scene.add(this.environmentRoot);

    this.worldRoot = new THREE.Group();
    this.worldRoot.name = 'world';
    this.scene.add(this.worldRoot);

    // --- lighting -----------------------------------------------------------
    const hemi = new THREE.HemisphereLight(0xdfe9ff, 0x2a2f36, 1.1);
    hemi.position.set(0, 30, 0);
    hemi.name = 'hemi-light';
    this.environmentRoot.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff3e0, 1.6);
    sun.position.set(14, 20, 10);
    sun.name = 'sun-light';
    sun.castShadow = false;
    this.environmentRoot.add(sun);

    // Soft fill from the opposite side so the placeholder car reads well.
    const fill = new THREE.DirectionalLight(0x8fb6ff, 0.35);
    fill.position.set(-10, 8, -12);
    fill.name = 'fill-light';
    this.environmentRoot.add(fill);

    // --- ground -------------------------------------------------------------
    const groundGeometry = new THREE.PlaneGeometry(groundSize, groundSize);
    const groundMaterial = new THREE.MeshStandardMaterial({
      color: 0x232a33,
      roughness: 0.95,
      metalness: 0,
    });
    const ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.name = 'ground';
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0;
    this.environmentRoot.add(ground);

    // --- grid ---------------------------------------------------------------
    const grid = new THREE.GridHelper(groundSize, gridDivisions, 0x3d4a5c, 0x2a333f);
    grid.name = 'grid';
    grid.position.y = 0.01;
    const gridMaterial = grid.material as THREE.Material;
    gridMaterial.transparent = true;
    gridMaterial.opacity = 0.6;
    gridMaterial.depthWrite = false;
    this.environmentRoot.add(grid);
  }

  /** Attaches level content; previous children are detached (not disposed). */
  setWorld(object: THREE.Object3D | null): void {
    this.worldRoot.clear();
    if (object) this.worldRoot.add(object);
  }

  /** All permanent meshes/groups (debug aid). */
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
}
