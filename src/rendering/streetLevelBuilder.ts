import * as THREE from 'three';
import type { Collider } from '../content/maps/types';
import {
  getStreetLevel,
  moverColliders,
  streetColliders,
  streetIndexFromMapId,
  type StreetLevel,
  type StreetMover,
} from '../content/street/streetLevel';
import {
  RENDER_SCALE,
  SCALE_3D,
  to3DX,
  to3DZ,
  toWorldZ,
  toWorldX,
} from '../content/street/streetConstants';
import { StreetScene } from './streetScene';
import { disposeObjectTree } from './SceneManager';

/**
 * Renders a street level: asphalt/curbs/buildings/signs via the ported
 * `StreetScene`, plus the cars, cones, movers and the glowing target bay.
 *
 * Everything is built from the level's 2D arrays, so scenery and collision are
 * derived from the same source. Decorations never enter the collision list.
 */

export interface BuiltStreetLevel {
  readonly root: THREE.Group;
  /** Static collision (walls, parked cars, cones) in world metres. */
  readonly colliders: Collider[];
  /** Move each fixed step (movers) and sync their colliders. */
  update(fixedDelta: number): void;
  dispose(): string[];
}

const CONE_GEO = {
  base: new THREE.BoxGeometry(1.6, 0.22, 1.6),
  cone: new THREE.ConeGeometry(0.65, 1.75, 16),
  band: new THREE.CylinderGeometry(0.32, 0.45, 0.4, 16),
};

const CAR_BODY_GEO = new THREE.BoxGeometry(7.4, 1.15, 3.4);
const CAR_CABIN_GEO = new THREE.BoxGeometry(3.6, 0.9, 3.0);
const CAR_GLASS_GEO = new THREE.BoxGeometry(3.3, 0.62, 2.9);
const WHEEL_GEO = new THREE.CylinderGeometry(0.62, 0.62, 0.42, 12);

/** Simple low-poly car (reference dimensions, +X forward). */
function createCarMesh(color: string): THREE.Group {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.25 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1b2530,
    roughness: 0.15,
    metalness: 0.6,
  });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x14181d, roughness: 0.9 });

  const body = new THREE.Mesh(CAR_BODY_GEO, bodyMat);
  body.position.y = 0.85;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const cabin = new THREE.Mesh(CAR_CABIN_GEO, bodyMat);
  cabin.position.set(-0.4, 1.7, 0);
  cabin.castShadow = true;
  group.add(cabin);

  const glass = new THREE.Mesh(CAR_GLASS_GEO, glassMat);
  glass.position.set(-0.4, 1.78, 0);
  group.add(glass);

  for (const x of [-2.4, 2.4]) {
    for (const z of [-1.55, 1.55]) {
      const wheel = new THREE.Mesh(WHEEL_GEO, wheelMat);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(x, 0.62, z);
      group.add(wheel);
    }
  }

  // Headlights (nose) so orientation is readable.
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  for (const z of [-1.05, 1.05]) {
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 0.5), lightMat);
    light.position.set(3.72, 1.05, z);
    group.add(light);
  }

  return group;
}

function createConeMesh(radius2d: number): THREE.Group {
  const group = new THREE.Group();
  const scale = Math.max(0.7, Math.min(1.6, radius2d / 10));

  const baseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 });
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const base = new THREE.Mesh(CONE_GEO.base, baseMat);
  base.position.y = 0.11;
  base.castShadow = true;

  const cone = new THREE.Mesh(CONE_GEO.cone, coneMat);
  cone.position.y = 1.0;
  cone.castShadow = true;

  const band = new THREE.Mesh(CONE_GEO.band, stripeMat);
  band.position.y = 1.1;

  group.add(base, cone, band);
  group.scale.setScalar(scale);
  return group;
}

/** Glowing "P" bay marker (same look as the reference). */
function createTargetMarker(level: StreetLevel): THREE.Object3D | null {
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const w = level.target.w;
  const h = level.target.h;
  ctx.fillStyle = 'rgba(16, 185, 129, 0.34)';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 14;
  ctx.setLineDash([24, 12]);
  ctx.strokeRect(7, 7, 242, 114);
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.font = 'bold 68px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('P', 128, 66);

  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w * SCALE_3D, h * SCALE_3D), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.rotation.z = -level.target.angle;
  mesh.position.set(to3DX(level.target.x), 0.06, to3DZ(level.target.y));
  mesh.name = 'target-marker';
  return mesh;
}

/** Large grass ground under the street block (world scale). */
function createGrassGround(): THREE.Mesh {
  const size = 220;
  const material = new THREE.MeshStandardMaterial({ color: 0x74ad56, roughness: 1 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size), material);
  ground.name = 'street-grass';
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  return ground;
}

/**
 * Daylight scene for street levels: sky #c1defe, light exponential haze and
 * the reference light levels (hemi 0.62 + directional 0.6).
 */
export function buildStreetEnvironment(): {
  root: THREE.Group;
  background: number;
  fogDensity: number;
  dispose(): string[];
} {
  const root = new THREE.Group();
  root.name = 'street-environment';

  const hemi = new THREE.HemisphereLight(0xffffff, 0x9aa88a, 0.62);
  hemi.name = 'street-hemi';
  root.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff4e0, 0.6);
  sun.name = 'street-sun';
  sun.position.set(45, 85, 35);
  sun.castShadow = true;
  sun.shadow.mapSize.width = 2048;
  sun.shadow.mapSize.height = 2048;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 220;
  const dShadow = 90;
  sun.shadow.camera.left = -dShadow;
  sun.shadow.camera.right = dShadow;
  sun.shadow.camera.top = dShadow;
  sun.shadow.camera.bottom = -dShadow;
  sun.shadow.bias = -0.0005;
  root.add(sun);

  return {
    root,
    background: 0xc1defe,
    fogDensity: 0.0032,
    dispose(): string[] {
      const released = disposeObjectTree(root);
      root.removeFromParent();
      released.push('street-environment:detach');
      return released;
    },
  };
}

/** Builds the renderable street level for `mapId`, or `null` when unknown. */
export function buildStreetLevel(
  mapId: string,
  maxAnisotropy: number,
): BuiltStreetLevel | null {
  const index = streetIndexFromMapId(mapId);
  if (index === null) return null;
  const level = getStreetLevel(index);
  if (!level) return null;

  const root = new THREE.Group();
  root.name = `street:${mapId}`;

  root.add(createGrassGround());

  // The reference scenery is authored for the 0.1 scale; the group shrinks it
  // so the 78-unit reference car matches this game's 4.3 m car.
  const sceneGroup = new THREE.Group();
  sceneGroup.name = 'street-scene';
  sceneGroup.scale.setScalar(RENDER_SCALE);
  root.add(sceneGroup);

  StreetScene.build(level, sceneGroup, index, maxAnisotropy);

  // --- cones (from the same 2D list that produced the collider) -----------
  for (const cone of level.cones) {
    const mesh = createConeMesh(cone.r ?? 10);
    mesh.position.set(to3DX(cone.x), 0, to3DZ(cone.y));
    sceneGroup.add(mesh);
  }

  // --- parked cars --------------------------------------------------------
  for (const car of level.parkedCars) {
    const mesh = createCarMesh(car.color ?? '#ef4444');
    mesh.position.set(to3DX(car.x), 0, to3DZ(car.y));
    mesh.rotation.y = -car.angle;
    sceneGroup.add(mesh);
  }

  // --- movers -------------------------------------------------------------
  const moverMeshes: THREE.Group[] = [];
  for (const mover of level.movers) {
    const mesh = createCarMesh(mover.color ?? '#14b8a6');
    mesh.position.set(to3DX(mover.x), 0, to3DZ(mover.y));
    mesh.rotation.y = -mover.angle;
    sceneGroup.add(mesh);
    moverMeshes.push(mesh);
  }

  const marker = createTargetMarker(level);
  if (marker) sceneGroup.add(marker);

  // --- colliders: static + dynamic (movers) -------------------------------
  const colliders: Collider[] = streetColliders(level);
  const dynamicColliders = moverColliders(level);
  colliders.push(...dynamicColliders);

  // Mover state copies so the level data itself stays immutable.
  const movers: StreetMover[] = level.movers.map((mover) => ({ ...mover }));

  // `?debug=colliders`: draw every collision box in translucent red. Because
  // these are built from the SAME array the physics uses, any ghost box that
  // causes a phantom crash becomes immediately visible.
  if (typeof window !== 'undefined') {
    const debug = new URLSearchParams(window.location.search).get('debug');
    if (debug === 'colliders' || debug === '1') {
      const wireMat = new THREE.MeshBasicMaterial({
        color: 0xff3040,
        wireframe: true,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      });
      for (const collider of colliders) {
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(collider.size[0], collider.size[1], collider.size[2]),
          wireMat,
        );
        mesh.position.set(collider.position[0], collider.position[1], collider.position[2]);
        mesh.rotation.y = collider.rotationY;
        mesh.name = `collider-debug:${collider.id}`;
        root.add(mesh);
      }
    }
  }

  const update = (fixedDelta: number): void => {
    if (!(fixedDelta > 0)) return;

    movers.forEach((mover, index) => {
      mover.x += mover.vx * fixedDelta * 60;
      mover.y += mover.vy * fixedDelta * 60;
      if (mover.x < mover.minX || mover.x > mover.maxX) {
        mover.vx *= -1;
        mover.x = Math.min(mover.maxX, Math.max(mover.minX, mover.x));
      }
      if (mover.y < mover.minY || mover.y > mover.maxY) {
        mover.vy *= -1;
        mover.y = Math.min(mover.maxY, Math.max(mover.minY, mover.y));
      }
      mover.angle = Math.atan2(mover.vy, mover.vx);

      const mesh = moverMeshes[index];
      if (mesh) {
        mesh.position.set(to3DX(mover.x), 0, to3DZ(mover.y));
        mesh.rotation.y = -mover.angle;
      }

      const collider = dynamicColliders[index];
      if (collider) {
        const position = collider.position as [number, number, number];
        position[0] = toWorldX(mover.x);
        position[2] = toWorldZ(mover.y);
        collider.rotationY = -mover.angle;
      }
    });
  };

  return {
    root,
    colliders,
    update,
    dispose(): string[] {
      const released: string[] = [];
      // The ported scenery tracks its own per-level resources (road texture,
      // building geometries, cloned materials). Its shared geometries/materials
      // (BOX/CYL/…) must stay alive for the next level, so we never run a
      // blanket `disposeObjectTree` over the scenery subtree.
      try {
        StreetScene.disposeLevel();
        released.push('street-scene:disposeLevel');
      } catch (error) {
        console.warn('[street] scenery dispose failed', error);
      }

      // Per-level resources created by this builder.
      for (const mesh of [...root.children]) {
        if (mesh.name === 'street-grass') {
          const grass = mesh as THREE.Mesh;
          grass.geometry.dispose();
          const material = grass.material as THREE.Material;
          material.dispose();
          released.push('street-grass:dispose');
        }
      }
      if (marker) {
        const mesh = marker as THREE.Mesh;
        mesh.geometry.dispose();
        const material = mesh.material as THREE.MeshBasicMaterial;
        material.map?.dispose();
        material.dispose();
        released.push('target-marker:dispose');
      }

      root.removeFromParent();
      released.push('street:detach');
      return released;
    },
  };
}
