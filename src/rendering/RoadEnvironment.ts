import * as THREE from 'three';
import type { LevelEnvironment } from '../core/LevelContent';

/**
 * Daylight road environment (reference `integration_snippets.js`):
 * sky #c1defe, exponential fog 0.0032, hemisphere 0.62 + directional 0.6 and a
 * large grass ground beneath the asphalt.
 */

const SKY = 0xc1defe;

/** Grass texture is cached across level loads (SceneManager never frees maps). */
let grassCache: THREE.CanvasTexture | null = null;

function grassTexture(): THREE.CanvasTexture {
  if (grassCache) return grassCache;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#74ad56';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i += 1) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,50,0,0.10)';
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 3);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(40, 40);
  texture.anisotropy = 4;
  grassCache = texture;
  return texture;
}

export function buildRoadEnvironment(shadows: boolean): LevelEnvironment {
  const group = new THREE.Group();
  group.name = 'road-environment';

  const hemi = new THREE.HemisphereLight(0xffffff, 0x9aa88a, 0.62);
  hemi.position.set(0, 30, 0);
  group.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff4e0, 0.6);
  sun.position.set(45, 85, 35);
  sun.castShadow = shadows;
  if (shadows) {
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 200;
    const d = 85;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
  }
  group.add(sun);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(320, 320),
    new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 1, metalness: 0 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  group.add(ground);

  return {
    root: group,
    background: SKY,
    fog: { color: SKY, near: 40, far: 200 },
    fogDensity: 0.0032,
  };
}
