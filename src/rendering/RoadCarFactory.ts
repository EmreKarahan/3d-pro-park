import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { vehicleRegistry } from '../garage/VehicleRegistry';

/**
 * Car mesh factory for the 2D road levels.
 *
 * The vehicle list lives in `src/garage/` (one definition file per car); this
 * factory only turns those definitions into meshes:
 * - the model is rotated so its own front axle points along local +X (the 2D
 *   `angle 0` axis) and normalized to the 2D footprint (78 x 38 -> 7.8 x 3.8);
 * - body paint is the pack's palette recoloured to the requested colour;
 * - front wheels get a yaw pivot, all wheels a roll pivot.
 *
 * Adding a car therefore needs no change here: register it in
 * `src/garage/VehicleRegistry.ts`.
 */

/** Vehicle id from the garage registry (e.g. `compact`, `truck`). */
export type RoadCarModelId = string;

/** Every registered model id. */
export const ROAD_CAR_MODELS: readonly RoadCarModelId[] = vehicleRegistry
  .getVehicles()
  .map((vehicle) => vehicle.id);

/** id -> GLB path, taken from the vehicle definitions (single source). */
const MODEL_PATHS: Readonly<Record<string, string>> = Object.fromEntries(
  vehicleRegistry.getVehicles().map((vehicle) => [vehicle.id, vehicle.modelUrl]),
);

/** Body mesh name per model (exposed for docs/tests; the palette recolor
 * auto-detects body meshes, so this is informational). */
export const ROAD_CAR_BODY_MESHES: Readonly<Record<string, string>> = Object.fromEntries(
  vehicleRegistry.getVehicles().map((vehicle) => [vehicle.id, vehicle.bodyMeshName]),
);

const DEFAULT_MODEL: RoadCarModelId = ROAD_CAR_MODELS[0] ?? 'compact';

const CAR_LENGTH = 7.8; // 78 * 0.1
const CAR_WIDTH = 3.8; // 38 * 0.1
const MIN_HEIGHT = 1.4;
const MAX_HEIGHT = 2.8;

/** Vehicle definition model key -> road car model. */
export function roadCarModelForVehicle(modelKey: string | undefined): RoadCarModelId {
  switch (modelKey) {
    case 'car_hero':
      return 'sport';
    case 'car_pickup':
      return 'pickup';
    case 'car_truck':
      return 'truck';
    case 'car_suv4':
      return 'suv4';
    case 'car_suv2':
      return 'suv2';
    case 'car_compact':
    default:
      return 'compact';
  }
}

/** Garage metadata per authored model (sourced from the vehicle registry). */
export interface RoadCarInfo {
  id: RoadCarModelId;
  label: string;
  /** Real model length/width in metres (from the vehicle definition). */
  length: number;
  width: number;
  /** One-line driving character for the garage card. */
  feel: string;
  /** Default paint used when the player has not chosen one. */
  paint: string;
  /** Body profile for the 2D silhouette preview. */
  silhouette: 'wedge' | 'hatch' | 'suv' | 'offroad' | 'pickup' | 'truck';
}

/** Rough body profile per car id (visual preview only). */
const SILHOUETTES: Readonly<Record<string, RoadCarInfo['silhouette']>> = {
  sport: 'wedge',
  compact: 'hatch',
  suv4: 'suv',
  suv2: 'offroad',
  pickup: 'pickup',
  truck: 'truck',
};

export const ROAD_CAR_INFO: Readonly<Record<string, RoadCarInfo>> = Object.fromEntries(
  vehicleRegistry.getVehicles().map((vehicle) => [
    vehicle.id,
    {
      id: vehicle.id,
      label: vehicle.name,
      length: vehicle.lengthM,
      width: vehicle.widthM,
      feel: vehicle.feel,
      paint: vehicle.defaultColor,
      silhouette: SILHOUETTES[vehicle.id] ?? 'hatch',
    } satisfies RoadCarInfo,
  ]),
);

/** Player paint per authored model (default identity). */
export function roadCarPaintForVehicle(modelKey: string | undefined): string {
  const vehicle = vehicleRegistry.getVehicle(roadCarModelForVehicle(modelKey));
  return vehicle?.defaultColor ?? '#ffffff';
}

/**
 * Deterministic traffic model for a parked car / mover. Mostly compact cars
 * and SUVs with the occasional pickup/truck, so tight bays stay believable.
 */
export function pickTrafficModel(seed: number): RoadCarModelId {
  const preferred = ['compact', 'suv4', 'compact', 'suv2', 'sport', 'suv4', 'pickup', 'compact', 'truck'];
  const pool = preferred.filter((id) => MODEL_PATHS[id] !== undefined);
  if (pool.length === 0) return DEFAULT_MODEL;
  const index = Math.abs(Math.round(seed)) % pool.length;
  return pool[index] ?? DEFAULT_MODEL;
}

// --- palette recolor (ported from the reference `getCarTexture`) -------------

const PALETTE_SIZE = 512;

/** Color -> recolored palette texture (shared by every car of that colour). */
const paletteCache = new Map<string, THREE.Texture>();
/** The pack's embedded palette image (identical in all six GLBs). */
let paletteImage: CanvasImageSource | null = null;

/** One exact palette colour sampled by the body mesh (8-bit RGB). */
interface Swatch {
  r: number;
  g: number;
  b: number;
}

/**
 * Recolors the paint swatches of the shared palette.
 *
 * `swatches` are the exact RGB values the model's body mesh samples (measured
 * from its UVs), so only body paint is retinted: tires, glass, lamps and
 * decals keep their authored colours. Shading detail inside a swatch is
 * preserved by scaling luminance toward the target colour.
 */
function recolorPalette(colorHex: string, swatches: readonly Swatch[]): THREE.Texture | null {
  const image = paletteImage;
  if (!image || typeof document === 'undefined' || swatches.length === 0) return null;

  const key = `${swatches.map((s) => s.r * 65536 + s.g * 256 + s.b).join('_')}:${colorHex}`;
  const cached = paletteCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = PALETTE_SIZE;
  canvas.height = PALETTE_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, 0, 0, PALETTE_SIZE, PALETTE_SIZE);

  const target = new THREE.Color(colorHex);
  // Slightly desaturate: the flat palette swatches would otherwise read as
  // neon under the bright daylight rig.
  const targetHsl = { h: 0, s: 0, l: 0 };
  target.getHSL(targetHsl);
  target.setHSL(targetHsl.h, targetHsl.s * 0.85, targetHsl.l);
  const srgb = { r: 0, g: 0, b: 0 };
  target.getRGB(srgb, THREE.SRGBColorSpace);
  const targetR = Math.round(Math.min(1, srgb.r) * 255);
  const targetG = Math.round(Math.min(1, srgb.g) * 255);
  const targetB = Math.round(Math.min(1, srgb.b) * 255);

  const region = ctx.getImageData(0, 0, PALETTE_SIZE, PALETTE_SIZE);
  const data = region.data;
  const TOLERANCE = 26;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;

    let swatch: Swatch | null = null;
    for (const candidate of swatches) {
      if (
        Math.abs(r - candidate.r) <= TOLERANCE &&
        Math.abs(g - candidate.g) <= TOLERANCE &&
        Math.abs(b - candidate.b) <= TOLERANCE
      ) {
        swatch = candidate;
        break;
      }
    }
    if (!swatch) continue;

    // Relative brightness inside the swatch -> shaded target paint.
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const baseLuma = Math.max(8, 0.2126 * swatch.r + 0.7152 * swatch.g + 0.0722 * swatch.b);
    const factor = Math.min(2.4, Math.max(0.25, luma / baseLuma));
    data[i] = Math.min(255, Math.round(targetR * factor));
    data[i + 1] = Math.min(255, Math.round(targetG * factor));
    data[i + 2] = Math.min(255, Math.round(targetB * factor));
  }
  ctx.putImageData(region, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // glTF UVs assume a top-left origin, so a canvas must not be flipped.
  texture.flipY = false;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  paletteCache.set(key, texture);
  return texture;
}

// --- templates --------------------------------------------------------------

interface CarTemplate {
  readonly scene: THREE.Group;
  /** Y rotation that turns the model's own front axle toward +X. */
  readonly yaw: number;
  /** Bounding box size after the yaw fix. */
  readonly size: THREE.Vector3;
  /** Bounding box centre after the yaw fix. */
  readonly center: THREE.Vector3;
  readonly minY: number;
  /** Exact palette colours sampled by the body mesh (empty = no palette). */
  readonly paintSwatches: readonly Swatch[];
  /** True when the primitive stand-in was used. */
  readonly isPlaceholder: boolean;
}const templates = new Map<RoadCarModelId, CarTemplate>();
let loadPromise: Promise<void> | null = null;

function buildPrimitiveTemplate(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'primitive-car';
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

function wheelWorldCenter(scene: THREE.Object3D, names: ReadonlySet<string>): THREE.Vector3 | null {
  let found: THREE.Vector3 | null = null;
  scene.traverse((object) => {
    if (found) return;
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    // GLTFLoader sanitises node names ("wheel fr" -> "wheel_fr").
    const name = mesh.name.toLowerCase().replace(/[\s_]+/g, '_');
    if (!names.has(name)) return;
    const box = new THREE.Box3().setFromObject(mesh);
    if (box.isEmpty()) return;
    found = box.getCenter(new THREE.Vector3());
  });
  return found;
}

/** Rotated bounding box (yaw around Y) of an object at the origin. */
function rotatedBounds(
  scene: THREE.Object3D,
  yaw: number,
): { size: THREE.Vector3; center: THREE.Vector3; minY: number } {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const corners = [
    [box.min.x, box.min.y, box.min.z],
    [box.min.x, box.min.y, box.max.z],
    [box.min.x, box.max.y, box.min.z],
    [box.min.x, box.max.y, box.max.z],
    [box.max.x, box.min.y, box.min.z],
    [box.max.x, box.min.y, box.max.z],
    [box.max.x, box.max.y, box.min.z],
    [box.max.x, box.max.y, box.max.z],
  ] as Array<[number, number, number]>;

  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y, z] of corners) {
    // Three.js Y rotation: x' = x cos + z sin, z' = -x sin + z cos.
    const rx = x * cos + z * sin;
    const rz = -x * sin + z * cos;
    minX = Math.min(minX, rx);
    maxX = Math.max(maxX, rx);
    minZ = Math.min(minZ, rz);
    maxZ = Math.max(maxZ, rz);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }

  return {
    size: new THREE.Vector3(maxX - minX, maxY - minY, maxZ - minZ),
    center: new THREE.Vector3((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2),
    minY,
  };
}

function measureTemplate(scene: THREE.Group, isPlaceholder: boolean): CarTemplate {
  // 0. Which exact palette colours does this model's body paint use?
  const paintSwatches = measurePaintSwatches(scene);

  // 1. Front axle minus rear axle = the model's own forward direction.
  const front = wheelWorldCenter(scene, new Set(['wheel_fl', 'wheel_fr']));
  const rear = wheelWorldCenter(scene, new Set(['wheel_bl', 'wheel_br', 'wheel_rl', 'wheel_rr']));

  let yaw = 0;
  if (front && rear) {
    const fx = front.x - rear.x;
    const fz = front.z - rear.z;
    if (Math.hypot(fx, fz) > 1e-5) {
      // Rotate forward onto +X: theta = atan2(fz, fx).
      yaw = Math.atan2(fz, fx);
    }
  } else {
    // No named wheels: fall back to the longest horizontal axis.
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene);
    const size = new THREE.Vector3();
    box.getSize(size);
    if (size.x > size.z) yaw = 0;
    else if (size.z > size.x) yaw = Math.PI / 2;
  }

  const bounds = rotatedBounds(scene, yaw);
  return {
    scene,
    yaw,
    size: bounds.size,
    center: bounds.center,
    minY: bounds.minY,
    paintSwatches,
    isPlaceholder,
  };
}

/**
 * Exact palette colours the model's body mesh samples through its UVs.
 *
 * The pack paints the body with flat swatch colours (one per model: green on
 * the compact, blue on the sport car, red on the pickup...). Collecting the
 * most-sampled colours lets the painter retint only those swatches; tires,
 * glass, lights and decals keep the authored palette.
 */
function measurePaintSwatches(scene: THREE.Object3D): Swatch[] {
  const meshes: THREE.Mesh[] = [];
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = mesh.name.toLowerCase();
    // "car_body" / "truck_body" but never a window/glass part.
    if (!/body/.test(name) || /window|win/.test(name)) return;
    meshes.push(mesh);
  });
  if (meshes.length === 0) return [];

  const canvas = document.createElement('canvas');
  canvas.width = PALETTE_SIZE;
  canvas.height = PALETTE_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];

  const counts = new Map<number, { swatch: Swatch; count: number }>();
  for (const mesh of meshes) {
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as
      | THREE.MeshStandardMaterial
      | undefined;
    const image = material?.map?.image as CanvasImageSource | undefined;
    const uv = mesh.geometry.getAttribute('uv');
    if (!image || !uv) continue;

    ctx.clearRect(0, 0, PALETTE_SIZE, PALETTE_SIZE);
    ctx.drawImage(image, 0, 0, PALETTE_SIZE, PALETTE_SIZE);
    const pixels = ctx.getImageData(0, 0, PALETTE_SIZE, PALETTE_SIZE).data;

    const step = Math.max(1, Math.floor(uv.count / 900));
    for (let i = 0; i < uv.count; i += step) {
      const px = Math.min(PALETTE_SIZE - 1, Math.max(0, Math.round(uv.getX(i) * PALETTE_SIZE)));
      const py = Math.min(PALETTE_SIZE - 1, Math.max(0, Math.round(uv.getY(i) * PALETTE_SIZE)));
      const offset = (py * PALETTE_SIZE + px) * 4;
      const r = pixels[offset] ?? 0;
      const g = pixels[offset + 1] ?? 0;
      const b = pixels[offset + 2] ?? 0;
      // Ignore near-black atlas background and near-grey (glass/trim) pixels.
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max < 28) continue;
      if (max - min < 18) continue;
      // Quantise lightly so neighbouring shades merge into one swatch.
      const key = (Math.round(r / 8) * 8) * 65536 + (Math.round(g / 8) * 8) * 256 + Math.round(b / 8) * 8;
      const existing = counts.get(key);
      if (existing) existing.count += 1;
      else counts.set(key, { swatch: { r, g, b }, count: 1 });
    }
  }

  const ranked = [...counts.values()].sort((a, b) => b.count - a.count);
  const total = ranked.reduce((sum, entry) => sum + entry.count, 0);
  const picked: Swatch[] = [];
  for (const entry of ranked) {
    // Keep the main paint swatches (>= 4% of body sample hits), max 6.
    if (picked.length >= 6) break;
    if (entry.count < Math.max(3, total * 0.04)) break;
    picked.push(entry.swatch);
  }
  return picked;
}

function extractPalette(scene: THREE.Object3D): void {
  scene.traverse((object) => {
    if (paletteImage) return;
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const map = (material as THREE.MeshStandardMaterial | undefined)?.map;
      const image = map?.image as CanvasImageSource | undefined;
      if (image) {
        paletteImage = image;
        return;
      }
    }
  });
}

async function loadModel(id: RoadCarModelId): Promise<void> {
  const loader = new GLTFLoader();
  const url = MODEL_PATHS[id] ?? vehicleRegistry.getVehicle(id)?.modelUrl;
  try {
    if (!url) throw new Error(`no modelUrl registered for "${id}"`);
    const gltf = await loader.loadAsync(url);
    const scene = gltf.scene;
    scene.updateMatrixWorld(true);
    extractPalette(scene);
    const template = measureTemplate(scene, false);
    templates.set(id, template);
    console.info(
      `[road-car] ${id}: yaw=${template.yaw.toFixed(2)} swatches=${template.paintSwatches.length} size=${template.size.x.toFixed(2)}x${template.size.y.toFixed(2)}x${template.size.z.toFixed(2)}`,
    );
  } catch (error) {
    console.warn(`[road-car] "${url ?? id}" failed to load, using primitive`, error);
    templates.set(id, measureTemplate(buildPrimitiveTemplate(), true));
  }
}

// --- wheel rig --------------------------------------------------------------
// Hierarchy per wheel: orient -> steerPivot (yaw) -> rollPivot (roll) -> mesh.
// Geometry/materials are never cloned: `pivot.attach()` re-parents the existing
// mesh and keeps its world transform, so shared meshes stay shared.

/** Normalises GLTF/GLB node names ("wheel fr" -> "wheel_fr"). */
function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[\s_]+/g, '_');
}

interface WheelRef {
  readonly mesh: THREE.Mesh;
  /** Normalised name (`wheel_fl`, `wheel_fr`, `wheel_bl`...). */
  readonly key: string;
}

/** All wheel meshes of a cloned model, by normalised name. */
function findWheelMeshes(model: THREE.Object3D): WheelRef[] {
  const wheels: WheelRef[] = [];
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const key = normalizeName(mesh.name);
    if (!/^wheel_(fl|fr|rl|rr|bl|br)$/.test(key)) return;
    wheels.push({ mesh, key });
  });
  return wheels;
}

export interface RoadCarWheels {
  /** Wheel radius in world units (derived from the model bounds). */
  readonly radius: number;
  /**
   * Per-frame update.
   * @param steerAngle 2D steer angle in radians (positive = left).
   * @param distance   Distance travelled this step in world units (signed).
   */
  update(steerAngle: number, distance: number): void;
}

interface WheelRig {
  readonly radius: number;
  readonly frontPivots: THREE.Object3D[];
  readonly rollPivots: THREE.Object3D[];
  /** Smoothed steer angle (radians). */
  currentSteer: number;
  /** Accumulated roll angle (radians). */
  roll: number;
}

const STEER_LERP = 0.25;

/** Test seam: builds the wheel rig for a model hierarchy. */
export function createWheelRigForTest(
  orient: THREE.Object3D,
  root: THREE.Object3D,
): { radius: number; frontPivots: THREE.Object3D[]; rollPivots: THREE.Object3D[] } | null {
  const rig = buildWheelRig(orient, root);
  return rig ? { radius: rig.radius, frontPivots: rig.frontPivots, rollPivots: rig.rollPivots } : null;
}

/**
 * Wraps a rig into the public per-frame controller (exported for tests).
 */
export function createRoadCarWheels(rig: WheelRig): RoadCarWheels {
  return {
    radius: rig.radius,
    update(steerAngle: number, distance: number): void {
      // Smooth steering (requirement: lerp ~0.25 per fixed step).
      rig.currentSteer += (steerAngle - rig.currentSteer) * STEER_LERP;
      // +Y yaw turns +X (front) toward -Z, which is the 2D "left" side.
      for (const pivot of rig.frontPivots) {
        pivot.rotation.y = -rig.currentSteer;
      }
      // Rolling: forward travel rotates the wheel about its axle (-Z).
      rig.roll -= distance / rig.radius;
      for (const pivot of rig.rollPivots) {
        pivot.rotation.z = rig.roll;
      }
    },
  };
}

/**
 * Builds the steer/roll pivots for one car instance.
 *
 * Front wheels (`fl`, `fr`) get a yaw pivot; every wheel gets a roll pivot.
 * Both pivots sit on the wheel's bounding-box centre so the wheel spins in
 * place and turns around its own kingpin — no matter where the GLB authored
 * its pivots.
 */
function buildWheelRig(orient: THREE.Object3D, root: THREE.Object3D): WheelRig | null {
  const wheels = findWheelMeshes(orient);
  if (wheels.length === 0) return null;

  root.updateMatrixWorld(true);

  const frontPivots: THREE.Object3D[] = [];
  const rollPivots: THREE.Object3D[] = [];
  let radius = 0;

  for (const wheel of wheels) {
    const box = new THREE.Box3().setFromObject(wheel.mesh);
    if (box.isEmpty()) continue;
    const size = new THREE.Vector3();
    box.getSize(size);
    const centerWorld = new THREE.Vector3();
    box.getCenter(centerWorld);

    // Wheel radius: the wheel bbox is (diameter, diameter, width) once the car
    // faces +X, so the vertical extent is the diameter.
    radius = Math.max(radius, Math.max(size.y, size.x * 0.001) / 2);

    const centerLocal = orient.worldToLocal(centerWorld.clone());

    const isFront = wheel.key === 'wheel_fl' || wheel.key === 'wheel_fr';

    // Front wheels: orient -> steerPivot(yaw) -> rollPivot(roll) -> mesh.
    // Rear wheels: orient -> rollPivot(roll) -> mesh (no yaw).
    let rollParent: THREE.Object3D = orient;
    if (isFront) {
      const steerPivot = new THREE.Group();
      steerPivot.name = `wheel-steer:${wheel.key}`;
      steerPivot.position.copy(centerLocal);
      orient.add(steerPivot);
      frontPivots.push(steerPivot);
      rollParent = steerPivot;
    }

    const rollPivot = new THREE.Group();
    rollPivot.name = `wheel-roll:${wheel.key}`;
    if (!isFront) rollPivot.position.copy(centerLocal);
    rollParent.add(rollPivot);
    rollPivots.push(rollPivot);

    // Re-parent without touching the world transform (keeps shared geometry).
    root.updateMatrixWorld(true);
    rollPivot.attach(wheel.mesh);
  }

  if (radius <= 0) return null;

  return { radius, frontPivots, rollPivots, currentSteer: 0, roll: 0 };
}

// --- factory ----------------------------------------------------------------

export interface RoadCarOptions {
  model?: RoadCarModelId;
  isPlayer?: boolean;
  /** Adds brake/ reverse light overlays (player car only). */
  withLights?: boolean;
  /** Adds steer/roll wheel pivots (player car only by default). */
  withWheels?: boolean;
}

/** Brake/ reverse light controller attached to a car instance. */
export interface RoadCarLights {
  /** `brake` = stop lamps, `reverse` = white reversing lamps. */
  setLights(brake: boolean, reverse: boolean): void;
}

export interface RoadCarInstance {
  readonly root: THREE.Group;
  readonly model: RoadCarModelId;
  /** Present only when `withLights` was requested. */
  readonly lights: RoadCarLights | null;
  /** Present only when `withWheels` was requested. */
  readonly wheels: RoadCarWheels | null;
  dispose(): void;
}

// --- shared light assets ----------------------------------------------------
// One geometry/material set for every car: per-car meshes only hold transforms,
// so switching levels never leaks GPU memory (released on level dispose and
// recreated lazily by the next level).

interface LightAssets {
  geometry: THREE.BoxGeometry;
  brake: THREE.MeshBasicMaterial;
  reverse: THREE.MeshBasicMaterial;
  glow: THREE.MeshBasicMaterial;
}

let lightAssets: LightAssets | null = null;

function getLightAssets(): LightAssets {
  if (!lightAssets) {
    const brake = new THREE.MeshBasicMaterial({ color: 0xff1a1a });
    brake.name = 'road-car-brake-light';
    const reverse = new THREE.MeshBasicMaterial({ color: 0xf6f6f0 });
    reverse.name = 'road-car-reverse-light';
    const glow = new THREE.MeshBasicMaterial({
      color: 0xff3b3b,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    glow.name = 'road-car-brake-glow';
    lightAssets = { geometry: new THREE.BoxGeometry(1, 1, 1), brake, reverse, glow };
  }
  return lightAssets;
}

/**
 * Releases the shared light geometry/materials. Called when a road level is
 * disposed; the next level recreates them lazily.
 */
export function disposeRoadCarSharedAssets(): void {
  if (!lightAssets) return;
  lightAssets.geometry.dispose();
  lightAssets.brake.dispose();
  lightAssets.reverse.dispose();
  lightAssets.glow.dispose();
  lightAssets = null;
}

export class RoadCarFactory {
  /** Loads every car model once (await before the first `create()`). */
  async prepare(): Promise<void> {
    if (!loadPromise) {
      loadPromise = Promise.all(ROAD_CAR_MODELS.map((id) => loadModel(id))).then(() => undefined);
    }
    await loadPromise;
  }

  /**
   * Releases cached models and palette textures.
   *
   * Only for a factory that exclusively owns its cache (the garage preview when
   * it creates its own). The gameplay factory keeps its cache for the session.
   */
  disposeCache(): void {
    for (const template of templates.values()) {
      template.scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose?.();
        const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const material of materials) {
          (material as THREE.MeshStandardMaterial).map?.dispose?.();
          material.dispose();
        }
      });
      template.scene.clear();
    }
    templates.clear();
    for (const texture of paletteCache.values()) texture.dispose();
    paletteCache.clear();
    paletteImage = null;
    loadPromise = null;
  }

  create(color: string, options: RoadCarOptions = {}): RoadCarInstance {
    const modelId = options.model ?? 'compact';
    const template = templates.get(modelId) ?? templates.get('compact');
    if (!template) throw new Error('[road-car] create() called before prepare()');

    const root = new THREE.Group();
    root.name = `road-car:${modelId}`;

    const orient = new THREE.Group();
    orient.rotation.y = template.yaw;

    // Geometry is shared with the template (never disposed per car); only the
    // materials are per-instance so each car can carry its own paint.
    const model = template.scene.clone(true);
    orient.add(model);
    root.add(orient);

    const bodyColor = new THREE.Color(color);
    if (options.isPlayer) bodyColor.offsetHSL(0, 0.05, 0.06);
    const palette =
      template.paintSwatches.length > 0 && !template.isPlaceholder
        ? recolorPalette(`#${bodyColor.getHexString()}`, template.paintSwatches)
        : null;

    const bodyMat = new THREE.MeshStandardMaterial({
      color: palette ? 0xffffff : bodyColor,
      map: palette ?? null,
      roughness: palette ? 0.6 : 0.45,
      metalness: palette ? 0.15 : 0.25,
    });
    bodyMat.name = 'road-car-body';
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x22303f,
      roughness: 0.12,
      metalness: 0.65,
    });
    glassMat.name = 'road-car-glass';
    const materials = [bodyMat, glassMat];

    model.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const source = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const isWindow = source.some((material) => /window/i.test(material?.name ?? ''));
      mesh.material = isWindow ? glassMat : bodyMat;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });

    // Normalise to the shared 2D footprint; keep the model's own proportions.
    const length = Math.max(0.0001, template.size.x);
    const naturalHeight = Math.min(
      MAX_HEIGHT,
      Math.max(MIN_HEIGHT, CAR_LENGTH * (template.size.y / length)),
    );
    const scaleX = CAR_LENGTH / length;
    const scaleY = naturalHeight / Math.max(0.0001, template.size.y);
    const scaleZ = CAR_WIDTH / Math.max(0.0001, template.size.z);
    root.scale.set(scaleX, scaleY, scaleZ);
    orient.position.set(-template.center.x, -template.minY, -template.center.z);

    // --- steer / roll wheels ----------------------------------------------
    // Only the player needs live wheel animation; traffic wheels stay static.
    let wheels: RoadCarWheels | null = null;
    if (options.withWheels) {
      const rig = buildWheelRig(orient, root);
      if (rig) {
        wheels = {
          radius: rig.radius,
          update(steerAngle: number, distance: number): void {
            // Smooth steering (requirement: lerp ~0.25 per fixed step).
            rig.currentSteer += (steerAngle - rig.currentSteer) * STEER_LERP;
            // +Y yaw turns +X (front) toward -Z, which is the 2D "left" side.
            for (const pivot of rig.frontPivots) {
              pivot.rotation.y = -rig.currentSteer;
            }
            // Rolling: forward travel rotates the wheel about its axle (-Z).
            rig.roll -= distance / rig.radius;
            for (const pivot of rig.rollPivots) {
              pivot.rotation.z = rig.roll;
            }
          },
        };
      }
    }


    // --- brake / reverse light overlays (player car) ----------------------
    // Positions/sizes are authored in final world units and divided by the
    // non-uniform root scale, so all six models get lights in the same spot:
    // rear face = -X end, height ~60% of the body, sides ~±32% width.
    let lights: RoadCarLights | null = null;
    if (options.withLights) {
      const assets = getLightAssets();
      const group = new THREE.Group();
      group.name = 'road-car-lights';

      const rearX = -CAR_LENGTH / 2 + 0.14;
      const lightY = naturalHeight * 0.6;
      const halfW = CAR_WIDTH * 0.32;
      const brakeVisible: THREE.Object3D[] = [];
      const reverseVisible: THREE.Object3D[] = [];

      for (const side of [-1, 1]) {
        const brake = new THREE.Mesh(assets.geometry, assets.brake);
        brake.scale.set(0.09 / scaleX, 0.17 / scaleY, 0.3 / scaleZ);
        brake.position.set(rearX / scaleX, lightY / scaleY, (side * halfW) / scaleZ);
        brake.visible = false;
        group.add(brake);
        brakeVisible.push(brake);

        const glow = new THREE.Mesh(assets.geometry, assets.glow);
        glow.scale.set(0.05 / scaleX, 0.27 / scaleY, 0.44 / scaleZ);
        glow.position.set((rearX - 0.04) / scaleX, lightY / scaleY, (side * halfW) / scaleZ);
        glow.visible = false;
        group.add(glow);
        brakeVisible.push(glow);

        const reverse = new THREE.Mesh(assets.geometry, assets.reverse);
        reverse.scale.set(0.07 / scaleX, 0.11 / scaleY, 0.17 / scaleZ);
        reverse.position.set(
          rearX / scaleX,
          (naturalHeight * 0.48) / scaleY,
          (side * halfW * 0.52) / scaleZ,
        );
        reverse.visible = false;
        group.add(reverse);
        reverseVisible.push(reverse);
      }

      root.add(group);

      let lastBrake = false;
      let lastReverse = false;
      lights = {
        setLights(brake: boolean, reverse: boolean): void {
          if (brake !== lastBrake) {
            lastBrake = brake;
            for (const mesh of brakeVisible) mesh.visible = brake;
          }
          if (reverse !== lastReverse) {
            lastReverse = reverse;
            for (const mesh of reverseVisible) mesh.visible = reverse;
          }
        },
      };
    }

    return {
      root,
      model: modelId,
      lights,
      wheels,
      dispose: () => {
        for (const material of materials) material.dispose();
        root.removeFromParent();
        root.clear();
      },
    };
  }
}
