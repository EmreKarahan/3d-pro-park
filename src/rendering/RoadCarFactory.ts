import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Car mesh factory for the 2D road levels.
 *
 * `FREE_CAR_01.glb` is loaded once; every car is an independent clone with its
 * own geometry + paint material, so disposing a level can never corrupt the
 * cached template. The model faces local +X, matching the 2D `angle 0` axis;
 * `rotation.y = -angle` then aligns it exactly like the reference game.
 */

export interface RoadCarInstance {
  readonly root: THREE.Group;
  dispose(): void;
}

const CAR_LENGTH = 7.8; // 78 * 0.1
const CAR_BODY_WIDTH = 3.8; // 38 * 0.1
const CAR_HEIGHT = 1.9;
const WINDOW_RE = /window|win door/i;

let templatePromise: Promise<THREE.Group> | null = null;
let template: THREE.Group | null = null;
let needsQuarterTurn = true;

function buildPrimitiveTemplate(): THREE.Group {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(3.4, 0.9, 1.7),
    new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.45, metalness: 0.2 }),
  );
  body.name = 'car body';
  body.position.y = 0.55;
  group.add(body);

  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.6, 1.5),
    new THREE.MeshStandardMaterial({ color: 0x1b2530, roughness: 0.25, metalness: 0.4 }),
  );
  cabin.name = 'windows';
  cabin.position.set(-0.15, 1.3, 0);
  group.add(cabin);

  const wheels: Array<[string, number, number]> = [
    ['wheel fl', 1.05, -0.85],
    ['wheel fr', 1.05, 0.85],
    ['wheel bl', -1.05, -0.85],
    ['wheel br', -1.05, 0.85],
  ];
  for (const [name, x, z] of wheels) {
    const wheel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.36, 0.28, 14),
      new THREE.MeshStandardMaterial({ color: 0x14181d, roughness: 0.9 }),
    );
    wheel.name = name;
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(x, 0.36, z);
    group.add(wheel);
  }
  return group;
}

function loadTemplate(): Promise<THREE.Group> {
  if (!templatePromise) {
    const loader = new GLTFLoader();
    templatePromise = loader
      .loadAsync('/assets/models/cars/FREE_CAR_01.glb')
      .then((gltf) => {
        const scene = gltf.scene;
        scene.updateMatrixWorld(true);
        // This asset pack is authored with the car length along local Z.
        const box = new THREE.Box3().setFromObject(scene);
        const size = new THREE.Vector3();
        box.getSize(size);
        console.info(
          `[road-car] template size x=${size.x.toFixed(2)} y=${size.y.toFixed(2)} z=${size.z.toFixed(2)}`,
        );
        needsQuarterTurn = size.z > size.x * 1.15;
        template = scene;
        return scene;
      })
      .catch((error) => {
        console.warn('[road-car] GLB load failed, using primitive fallback', error);
        const fallback = buildPrimitiveTemplate();
        needsQuarterTurn = false;
        template = fallback;
        templatePromise = Promise.resolve(fallback);
        return fallback;
      });
  }
  return templatePromise;
}

export class RoadCarFactory {
  /** Warms the GLB cache (await once per level load). */
  async prepare(): Promise<void> {
    if (template) return;
    await loadTemplate();
  }

  /** Builds one car; requires `prepare()` to have resolved. */
  create(color: string, isPlayer = false): RoadCarInstance {
    const source = template;
    if (!source) throw new Error('[road-car] create() called before prepare()');

    const root = new THREE.Group();
    root.name = 'road-car';

    const orient = new THREE.Group();
    if (needsQuarterTurn) orient.rotation.y = Math.PI / 2;

    const model = source.clone(true);
    orient.add(model);
    root.add(orient);

    const bodyColor = new THREE.Color(color);
    if (isPlayer) bodyColor.offsetHSL(0, 0.05, 0.06);

    const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.45, metalness: 0.25 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x15191e, roughness: 0.9, metalness: 0 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x22303f, roughness: 0.12, metalness: 0.65 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x2a2e33, roughness: 0.7, metalness: 0.2 });
    const materials = [bodyMat, wheelMat, glassMat, trimMat];

    model.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry = mesh.geometry.clone();
      const name = `${mesh.name} ${mesh.parent?.name ?? ''}`;
      if (/wheel/i.test(name)) mesh.material = wheelMat;
      else if (WINDOW_RE.test(name)) mesh.material = glassMat;
      else if (/interior/i.test(name)) mesh.material = trimMat;
      else mesh.material = bodyMat;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });

    // Normalise: center x/z at origin, bottom on y=0, fit the 2D footprint.
    orient.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(orient);
    const size = new THREE.Vector3();
    box.getSize(size);
    const center = new THREE.Vector3();
    box.getCenter(center);
    root.scale.set(
      CAR_LENGTH / Math.max(0.0001, size.x),
      CAR_HEIGHT / Math.max(0.0001, size.y),
      CAR_BODY_WIDTH / Math.max(0.0001, size.z),
    );
    orient.position.set(-center.x, -box.min.y, -center.z);

    return {
      root,
      dispose: () => {
        for (const material of materials) material.dispose();
        root.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (mesh.isMesh) mesh.geometry.dispose();
        });
        root.removeFromParent();
        root.clear();
      },
    };
  }
}
