import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Prop } from '../content/maps/types';
import { getPropAsset } from '../content/manifest/assets';

/**
 * Loads optional GLB props (parked cars, etc.) referenced by a map's
 * `prop.assetId`.
 *
 * Failure policy: any problem (no assetId, unknown key, placeholder flag set,
 * 404, corrupt file) returns `null` and logs at most a warning — `MapBuilder`
 * then keeps the primitive prefab. Loading a prop never throws.
 */

export interface PropFactoryOptions {
  /** Base URL for `public/` assets (Vite `base`). Default `'./'`. */
  assetBase?: string;
  /** Injectable loader (tests / custom decoders). */
  gltfLoader?: GLTFLoader;
}

function withBase(base: string, path: string): string {
  if (/^https?:\/\//i.test(path) || path.startsWith('/')) return path;
  const trimmed = base.endsWith('/') ? base : `${base}/`;
  return `${trimmed}${path}`;
}

export class PropFactory {
  private readonly assetBase: string;
  private readonly loader: GLTFLoader;

  constructor(options: PropFactoryOptions = {}) {
    this.assetBase = options.assetBase ?? './';
    this.loader = options.gltfLoader ?? new GLTFLoader();
  }

  /**
   * Returns a scene object for `prop`, or `null` to let the caller keep the
   * primitive prefab.
   */
  async create(prop: Prop): Promise<THREE.Object3D | null> {
    const assetId = prop.assetId;
    if (!assetId) return null;

    const entry = getPropAsset(assetId);
    if (!entry) {
      console.warn(`[prop] unknown asset "${assetId}" for prop "${prop.id}", using prefab`);
      return null;
    }
    if (entry.placeholder) {
      console.warn(`[prop] asset "${assetId}" is a placeholder, using prefab for "${prop.id}"`);
      return null;
    }

    const url = withBase(this.assetBase, entry.path);
    try {
      const gltf = await this.loader.loadAsync(url);
      const model = gltf.scene;
      model.name = `prop-model:${prop.id}`;
      model.scale.setScalar(entry.scale);
      return model;
    } catch (error) {
      console.warn(`[prop] failed to load "${url}" for "${prop.id}", using prefab`, error);
      return null;
    }
  }
}
