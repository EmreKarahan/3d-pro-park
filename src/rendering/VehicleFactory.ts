import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import type { VehicleDef } from '../content/cars/types';
import type { VehicleAssetEntry } from '../content/manifest/assets';
import { applySkin, SkinManager, type MaterialTargets, type SkinOptions } from './SkinManager';
import { disposeObjectTree } from './SceneManager';

/**
 * Builds the player vehicle from either the real GLB (when the manifest entry
 * is no longer a placeholder) or a primitive stand-in.
 *
 * Failure policy: any loader error (404, corrupt GLB, missing decoder) falls
 * back to the primitive build and logs a warning. Loading a car never throws.
 */

export interface CreatedVehicle {
  /** Root object to add to the scene / use as camera target. */
  readonly root: THREE.Group;
  /** True when the primitive stand-in was used. */
  readonly isPlaceholder: boolean;
  /** Resolved skin materials (`body`, `wheel_fl`..`wheel_rr`). */
  readonly materials: MaterialTargets;
  /** Releases geometry/materials and detaches the root. */
  dispose(): string[];
}

export interface VehicleFactoryOptions {
  /** Base URL for `public/` assets (Vite `base`). Default `'./'`. */
  assetBase?: string;
  /** Skin colors applied after load / build. */
  skin?: SkinOptions;
  /** Injectable GLTF loader (tests). */
  gltfLoader?: GLTFLoader;
}

const PLACEHOLDER_BODY_COLOR = 0x2ecc71;

function withBase(base: string, path: string): string {
  if (/^https?:\/\//i.test(path) || path.startsWith('/')) return path;
  const trimmedBase = base.endsWith('/') ? base : `${base}/`;
  return `${trimmedBase}${path}`;
}

/** Single shared draco/ktx setup; both are optional until real assets ship. */
let dracoLoader: DRACOLoader | null = null;
let ktx2Loader: KTX2Loader | null = null;

function ensureDecoders(renderer: THREE.WebGLRenderer | null): void {
  if (!dracoLoader) {
    dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('draco/');
  }
  if (!ktx2Loader && renderer) {
    try {
      ktx2Loader = new KTX2Loader();
      ktx2Loader.setTranscoderPath('basis/');
      ktx2Loader.detectSupport(renderer);
    } catch (error) {
      console.warn('[vehicle] KTX2 support detection failed, textures may stay uncompressed', error);
      ktx2Loader = null;
    }
  }
}

export class VehicleFactory {
  private readonly assetBase: string;
  private readonly skin: SkinOptions;
  private readonly gltfLoader: GLTFLoader;
  private readonly skinManager = new SkinManager();

  constructor(options: VehicleFactoryOptions = {}) {
    this.assetBase = options.assetBase ?? './';
    this.skin = options.skin ?? {};
    this.gltfLoader = options.gltfLoader ?? new GLTFLoader();
  }

  /**
   * Creates a vehicle for `def`, using `manifestEntry` to decide between the
   * real model and the placeholder build.
   */
  async createVehicle(
    def: VehicleDef,
    manifestEntry: VehicleAssetEntry | null,
    renderer: THREE.WebGLRenderer | null = null,
  ): Promise<CreatedVehicle> {
    const useModel = Boolean(manifestEntry) && manifestEntry?.placeholder === false;

    if (!useModel || !manifestEntry) {
      return this.buildFromParts(def, manifestEntry);
    }

    try {
      return await this.loadFromModel(def, manifestEntry, renderer);
    } catch (error) {
      console.warn(
        `[vehicle] failed to load "${manifestEntry.path}" for "${def.id}", using placeholder`,
        error,
      );
      return this.buildFromParts(def, manifestEntry);
    }
  }

  // --- real GLB ------------------------------------------------------------

  private async loadFromModel(
    def: VehicleDef,
    entry: VehicleAssetEntry,
    renderer: THREE.WebGLRenderer | null,
  ): Promise<CreatedVehicle> {
    ensureDecoders(renderer);

    if (dracoLoader) this.gltfLoader.setDRACOLoader(dracoLoader);
    if (ktx2Loader) this.gltfLoader.setKTX2Loader(ktx2Loader);

    const url = withBase(this.assetBase, entry.path);
    const gltf = await this.gltfLoader.loadAsync(url);
    const model = gltf.scene;

    model.name = `vehicle:${def.id}`;
    model.scale.setScalar(entry.scale);
    // Align the model's authored forward axis with the controller's -Z forward.
    if (entry.modelRotationY) model.rotation.y += entry.modelRotationY;

    const materials = applySkin(model, entry.skinTargets, this.skin);

    const root = new THREE.Group();
    root.name = `vehicle-root:${def.id}`;
    root.add(model);

    return {
      root,
      isPlaceholder: false,
      materials,
      dispose: () => this.disposeRoot(root),
    };
  }

  // --- primitive stand-in --------------------------------------------------

  /**
   * Boxes + cylinders named exactly like the GLB skin targets
   * (`body`, `wheel_fl`, `wheel_fr`, `wheel_rl`, `wheel_rr`) so downstream
   * code (skins, wheel spin) behaves identically.
   */
  buildFromParts(def: VehicleDef, entry: VehicleAssetEntry | null = null): CreatedVehicle {
    const [width, height, depth] = def.collider.size;
    const bodyColor = this.skin.bodyColor ?? PLACEHOLDER_BODY_COLOR;

    const root = new THREE.Group();
    root.name = `vehicle-root:${def.id}`;
    root.scale.setScalar(entry?.scale ?? 1);

    const bodyLower = new THREE.Mesh(
      new THREE.BoxGeometry(width, height * 0.55, depth),
      new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.45, metalness: 0.2 }),
    );
    bodyLower.name = 'body';
    bodyLower.position.y = def.collider.centerOffset[1] - height * 0.1;
    root.add(bodyLower);

    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.82, height * 0.42, depth * 0.42),
      new THREE.MeshStandardMaterial({ color: 0x1b2530, roughness: 0.3, metalness: 0.35 }),
    );
    cabin.name = 'cabin';
    cabin.position.set(0, def.collider.centerOffset[1] + height * 0.32, depth * 0.04);
    root.add(cabin);

    const wheelRadius = Math.min(0.36, height * 0.28);
    const wheelGeometry = new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.26, 14);
    const wheelMaterial = new THREE.MeshStandardMaterial({ color: 0x14181d, roughness: 0.9 });

    const wheelX = width / 2 - 0.06;
    const wheelZ = depth / 2 - wheelRadius * 1.4;
    const wheels: Array<[string, number, number]> = [
      ['wheel_fl', -wheelX, -wheelZ],
      ['wheel_fr', wheelX, -wheelZ],
      ['wheel_rl', -wheelX, wheelZ],
      ['wheel_rr', wheelX, wheelZ],
    ];

    for (const [name, x, z] of wheels) {
      const wheel = new THREE.Mesh(wheelGeometry, wheelMaterial);
      wheel.name = name;
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, wheelRadius, z);
      root.add(wheel);
    }

    const materials = applySkin(root, def.skinTargets, this.skin);

    return {
      root,
      isPlaceholder: true,
      materials,
      dispose: () => {
        const released = this.skinManager.dispose(materials);
        return [...released, ...this.disposeRoot(root)];
      },
    };
  }

  private disposeRoot(root: THREE.Group): string[] {
    const released = disposeObjectTree(root);
    root.removeFromParent();
    released.push(`vehicle:${root.name}:detach`);
    return released;
  }}

/** Convenience: build a placeholder synchronously (no GLB fetch at all). */
export function createPlaceholderVehicle(
  def: VehicleDef,
  skin: SkinOptions = {},
): CreatedVehicle {
  return new VehicleFactory({ skin }).buildFromParts(def, null);
}
