import * as THREE from 'three';
import type { Environment } from '../content/maps/types';
import { disposeObjectTree } from './SceneManager';
import { getGroundAsset } from '../content/manifest/assets';

/**
 * Turns a map's `environment` block into lights, ground and fog.
 *
 * The factory never touches the scene directly: `GameEngine` attaches the
 * returned group via `SceneManager.setEnvironment()` and applies
 * `background`/`fog`.
 *
 * Ground textures are resolved through the single asset manifest
 * (`content/manifest/assets.ts`), so shipping a real texture only flips a flag.
 */

interface PresetLookup {
  sky: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sunColor: number;
  sunIntensity: number;
  ambient: number;
  /** Exponential fog density (0 = no atmospheric fog). */
  fogDensity: number;
  /** Extra warm ambient used at night so the lot stays readable. */
  nightBoost: number;
}

const PRESETS: Record<Environment['preset'], PresetLookup> = {
  day: {
    sky: 0x8fb8de,
    hemiSky: 0xeaf2ff,
    hemiGround: 0x2b3340,
    hemiIntensity: 1.15,
    sunColor: 0xfff4e2,
    sunIntensity: 1.85,
    ambient: 0.25,
    fogDensity: 0,
    nightBoost: 0,
  },
  dusk: {
    sky: 0x4a3d5c,
    hemiSky: 0xffc59a,
    hemiGround: 0x2a2230,
    hemiIntensity: 0.85,
    sunColor: 0xffa45c,
    sunIntensity: 1.35,
    ambient: 0.3,
    fogDensity: 0.008,
    nightBoost: 0.1,
  },
  night: {
    sky: 0x0b0f14,
    hemiSky: 0x33445c,
    hemiGround: 0x0a0d12,
    hemiIntensity: 0.45,
    sunColor: 0x9db8ff,
    sunIntensity: 0.5,
    ambient: 0.35,
    fogDensity: 0.018,
    nightBoost: 0.45,
  },
  /** Moonlit night: darker sky, warmer lamps, denser fog. */
  nite: {
    sky: 0x070a0f,
    hemiSky: 0x2a3a52,
    hemiGround: 0x080a0e,
    hemiIntensity: 0.34,
    sunColor: 0x8ea9d8,
    sunIntensity: 0.32,
    ambient: 0.22,
    fogDensity: 0.028,
    nightBoost: 0.7,
  },
  /** Flat grey daylight: soft shadows, muted colors, light haze. */
  overcast: {
    sky: 0x9aa3ad,
    hemiSky: 0xdfe4ea,
    hemiGround: 0x3a4048,
    hemiIntensity: 1.0,
    sunColor: 0xdde3ea,
    sunIntensity: 0.95,
    ambient: 0.42,
    fogDensity: 0.014,
    nightBoost: 0,
  },
};

export interface BuiltEnvironment {
  group: THREE.Group;
  /** `0xrrggbb` scene background. */
  background: number;
  /** `null` = no fog (or weather/preset does not need it). */
  fog: { color: number; near: number; far: number } | null;
  /** Exponential fog density for atmospheric haze (0 = none). */
  fogDensity: number;
  dispose(): string[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Builds the environment for a validated map.
 * `textureId`s pointing at placeholder assets log a warning and use the solid
 * color, so a missing asset can never break loading.
 */
export function buildEnvironment(environment: Environment): BuiltEnvironment {
  const preset = PRESETS[environment.preset] ?? PRESETS.day;
  const weather = environment.weather;

  const hour = clamp(environment.timeOfDay, 0, 24);
  const sunAngle = ((hour - 6) / 12) * Math.PI;
  const elevation = Math.sin(sunAngle);
  const daylight = clamp((elevation + 0.2) / 1.2, 0.08, 1);

  const weatherDamp = weather === 'clear' ? 1 : weather === 'rain' ? 0.55 : 0.45;
  const sunIntensity = preset.sunIntensity * (0.35 + 0.65 * daylight) * weatherDamp;

  const background = new THREE.Color(preset.sky);
  if (weather === 'rain') background.lerp(new THREE.Color(0x3a434e), 0.35);
  if (weather === 'fog') background.lerp(new THREE.Color(0x6b727a), 0.45);
  background.lerp(new THREE.Color(0x000000), (1 - daylight) * 0.55);

  let fog: BuiltEnvironment['fog'] = null;
  if (weather === 'fog') {
    fog = { color: background.getHex(), near: 6, far: 48 };
  } else if (weather === 'rain') {
    fog = { color: background.getHex(), near: 20, far: 90 };
  } else if (environment.fog) {
    fog = { color: background.getHex(), near: 40, far: 150 };
  }

  const group = new THREE.Group();
  group.name = `environment:${environment.preset}`;

  const hemi = new THREE.HemisphereLight(
    preset.hemiSky,
    preset.hemiGround,
    preset.hemiIntensity * (0.6 + 0.4 * daylight),
  );
  hemi.position.set(0, 40, 0);
  hemi.name = 'hemi-light';
  group.add(hemi);

  const sun = new THREE.DirectionalLight(preset.sunColor, sunIntensity);
  sun.position.set(
    Math.cos(sunAngle) * 40,
    Math.max(3, elevation * 55),
    25,
  );
  sun.name = 'sun-light';
  sun.castShadow = false;
  group.add(sun);

  const ambient = new THREE.AmbientLight(0xffffff, preset.ambient * weatherDamp + preset.nightBoost);
  ambient.name = 'ambient-light';
  group.add(ambient);

  // Warm lot illumination for night presets: two cheap point lights only.
  if (preset.nightBoost > 0) {
    for (const x of [-10, 10]) {
      const lampLight = new THREE.PointLight(0xffc98a, 14 + preset.nightBoost * 10, 34, 2);
      lampLight.position.set(x, 6.5, 0);
      lampLight.name = `lot-lamp-light-${x}`;
      group.add(lampLight);
    }
  }

  // --- ground ---------------------------------------------------------------
  const groundSize = environment.ground.size;
  const isGrass = environment.ground.base === 'grass';
  const groundMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isGrass ? '#3f6b32' : environment.ground.color),
    roughness: 0.95,
    metalness: 0,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(groundSize, groundSize), groundMaterial);
  ground.name = 'ground';
  ground.rotation.x = -Math.PI / 2;
  applyGroundTexture(ground, environment.ground.textureId);
  if (!isGrass && (!environment.ground.textureId || getGroundAsset(environment.ground.textureId)?.placeholder)) {
    if (environment.groundNoise) applyAsphaltNoise(ground);
  }
  group.add(ground);

  // --- grid (debug helper; real levels disable it and use painted lines) ----
  if (environment.showGrid !== false) {
    const grid = new THREE.GridHelper(
      groundSize,
      environment.ground.gridDivisions,
      0x3d4a5c,
      0x2a333f,
    );
    grid.name = 'grid';
    grid.position.y = 0.01;
    const gridMaterial = grid.material as THREE.Material;
    gridMaterial.transparent = true;
    gridMaterial.opacity = 0.5;
    gridMaterial.depthWrite = false;
    group.add(grid);
  }

  return {
    group,
    background: background.getHex(),
    fog,
    fogDensity: preset.fogDensity * (weather === 'clear' ? 1 : 1.6),
    dispose(): string[] {
      const released = disposeObjectTree(group);
      group.removeFromParent();
      released.push('environment:detach');
      return released;
    },
  };
}

/** Applies the manifest texture when it is a real asset; warns otherwise. */
function applyGroundTexture(mesh: THREE.Mesh, textureId: string | undefined): void {
  if (!textureId) return;

  const entry = getGroundAsset(textureId);
  if (!entry) {
    console.warn(`[environment] unknown ground texture "${textureId}", using solid color`);
    return;
  }
  if (entry.placeholder) {
    console.warn(
      `[environment] ground texture "${textureId}" is a placeholder, using solid color`,
    );
    return;
  }

  try {
    const loader = new THREE.TextureLoader();
    const texture = loader.load(
      entry.path,
      undefined,
      undefined,
      () => console.warn(`[environment] failed to load "${entry.path}", using solid color`),
    );
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(entry.scale, entry.scale);
    texture.anisotropy = 4;
    const material = mesh.material as THREE.MeshStandardMaterial;
    material.map = texture;
    material.needsUpdate = true;
  } catch (error) {
    console.warn(`[environment] ground texture "${textureId}" could not be applied`, error);
  }
}

/**
 * Subtle procedural asphalt grain drawn into a CanvasTexture.
 *
 * Render-only decoration: in a headless/node context (no `document`) it simply
 * returns, and any exception is swallowed — the solid ground color stays.
 */
function applyAsphaltNoise(mesh: THREE.Mesh): void {
  if (typeof document === 'undefined') return;

  try {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) return;

    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, size, size);

    // Deterministic grain: no Math.random so the look is stable across reloads.
    let seed = 1337;
    const next = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };

    for (let i = 0; i < 2600; i += 1) {
      const shade = 150 + Math.floor(next() * 90);
      context.fillStyle = `rgba(${shade}, ${shade}, ${shade}, 0.5)`;
      context.fillRect(next() * size, next() * size, 1.6, 1.6);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(28, 28);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;

    const material = mesh.material as THREE.MeshStandardMaterial;
    material.map = texture;
    material.color.multiplyScalar(1.9); // compensate the light grey grain
    material.needsUpdate = true;
  } catch (error) {
    console.warn('[environment] asphalt noise texture failed, using solid color', error);
  }
}
