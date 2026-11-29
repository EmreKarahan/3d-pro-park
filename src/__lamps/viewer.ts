/**
 * TEMPORARY verification viewer: renders one car from `RoadCarFactory`
 * (the exact object the game and garage use) at close range, with brake and
 * reverse lamps off/on, from the front and the back.
 */
import * as THREE from 'three';
import { RoadCarFactory } from '../rendering/RoadCarFactory';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(960, 540);
renderer.setClearColor(0x1b1f24, 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
document.getElementById('view')!.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0x556070, 2.3));
const key = new THREE.DirectionalLight(0xffffff, 2.1);
key.position.set(6, 9, 7);
scene.add(key);
const fill = new THREE.DirectionalLight(0xffffff, 1.3);
fill.position.set(-7, 5, -8);
scene.add(fill);

const camera = new THREE.PerspectiveCamera(30, 960 / 540, 0.01, 500);
const factory = new RoadCarFactory();

let current: { root: THREE.Group; lights: { setLights(b: boolean, r: boolean): void } | null; dispose(): void } | null = null;

const api = {
  ready: false as boolean,

  show(model: string, color: string, withLights: boolean): Promise<{ size: [number, number, number] }> {
    if (current) {
      current.dispose();
      current = null;
    }
    // Root yaw is applied below; the car's nose then points along -Z.
    return (async () => {
      await factory.prepare();
      const instance = factory.create(color, {
        model,
        isPlayer: withLights,
        withLights,
      });
      // Factory convention: the model's nose points along +X. No extra yaw.
      scene.add(instance.root);
      current = { root: instance.root, lights: instance.lights, dispose: instance.dispose };
      const box = new THREE.Box3().setFromObject(instance.root);
      const size = box.getSize(new THREE.Vector3());
      return { size: [size.x, size.y, size.z] };
    })();
  },

  /** Debug: per-child bounding boxes of the current car. */
  debugTree(): Array<{ name: string; box: [number, number, number, number, number, number]; visible: boolean }> {
    if (!current) return [];
    const rows: Array<{ name: string; box: [number, number, number, number, number, number]; visible: boolean }> = [];
    current.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const box = new THREE.Box3().setFromObject(mesh);
      rows.push({
        name: o.name || o.type,
        box: [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z].map((v) => +v.toFixed(2)) as [number, number, number, number, number, number],
        visible: o.visible,
      });
    });
    return rows;
  },

  /** Renders one view. `view` = front | back | backTop. */
  shot(view: 'front' | 'back' | 'backTop' | 'side', brake: boolean, reverse: boolean, zoom = 1): string {
    if (!current) throw new Error('no car');
    current.lights?.setLights(brake, reverse);
    const box = new THREE.Box3().setFromObject(current.root);
    const centre = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    // The root is rotated +90deg, so world forward is -Z... derive from the
    // bounding box: the long axis is the car's length.
    const longAxisIsZ = size.z >= size.x;
    const fx = longAxisIsZ ? 0 : 1;
    const fz = longAxisIsZ ? 1 : 0;
    const halfLength = (longAxisIsZ ? size.z : size.x) * 0.5;
    const faceHalf = Math.max(size.y, longAxisIsZ ? size.x : size.z) * 0.62;
    const dist = ((faceHalf / Math.tan((camera.fov * Math.PI) / 360)) * 1.15) / Math.max(0.2, zoom);

    if (view === 'front' || view === 'back') {
      // Factory convention: nose = +X, tail = -X.
      const sign = view === 'front' ? 1 : -1;
      camera.position.set(
        centre.x + fx * sign * (halfLength + dist),
        centre.y + size.y * 0.42,
        centre.z + fz * sign * (halfLength + dist),
      );
      camera.lookAt(centre.x + fx * sign * halfLength, centre.y - size.y * 0.04, centre.z + fz * sign * halfLength);
    } else if (view === 'backTop') {
      camera.position.set(centre.x - fx * halfLength * 1.6, centre.y + size.y * 2.4, centre.z - fz * halfLength * 1.6);
      camera.lookAt(centre.x, centre.y, centre.z);
    } else {
      camera.position.set(centre.x + (longAxisIsZ ? size.x : size.z) * 1.7, centre.y + size.y * 0.6, centre.z + (longAxisIsZ ? size.z : size.x) * 0.4);
      camera.lookAt(centre.x, centre.y, centre.z);
    }
    camera.aspect = 960 / 540;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
  },
};

(window as unknown as Record<string, unknown>)['__lamps'] = api;
(window as unknown as Record<string, unknown>)['__lampsScene'] = () => scene;
(window as unknown as Record<string, unknown>)['__lampsTHREE'] = THREE;
api.ready = true;
