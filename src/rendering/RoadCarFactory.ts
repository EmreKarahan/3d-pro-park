import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { vehicleRegistry } from '../garage/VehicleRegistry';
import { CAR_2D_LENGTH, CAR_2D_WIDTH, SCALE_3D } from '../content/street/streetConstants';
import {
  acceptLampClusters,
  buildLampFaceTwin,
  buildLampOverlay,
  clusterLampTriangles,
  collectInwardFacesInLampRegions,
  createPaletteSampler,
  disposeOverlayMaterials,
  findPaletteImage,
  getUnpaintedPaletteTexture,
  getOverlayMaterials,
  isLampColour,
  LAMP_CLUSTER_MAX_WIDTH_RATIO,
  repairLampSymmetry,
  selectOverlayLamps,
  type LampSymmetryReport,
  type LampTriangle,
  type PaletteSampler,
} from './RoadCarLamps';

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

// Single source of truth: every GLB is normalised to EXACTLY the 2D car body
// footprint from streetConstants, so the painted mesh and the collision box
// (body minus the margins above) can never drift apart.
const CAR_LENGTH = CAR_2D_LENGTH * SCALE_3D; // 7.8
const CAR_WIDTH = CAR_2D_WIDTH * SCALE_3D; // 3.8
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
  /** i18n key of the display name (`vehicle.<id>.name`). */
  label: string;
  /** Real model length/width in metres (from the vehicle definition). */
  length: number;
  width: number;
  /** i18n key of the one-line driving character (`vehicle.<id>.feel`). */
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
      // i18n KEYS (resolve with `t()` at render time, never at module load).
      label: vehicle.nameKey,
      length: vehicle.lengthM,
      width: vehicle.widthM,
      feel: vehicle.feelKey,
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
function recolorPalette(
  colorHex: string,
  swatches: readonly Swatch[],
  protectedSwatches: readonly Swatch[] = [],
): THREE.Texture | null {
  const image = paletteImage;
  if (!image || typeof document === 'undefined' || swatches.length === 0) return null;

  const key = `${swatches.map((s) => s.r * 65536 + s.g * 256 + s.b).join('_')}:${colorHex}:${protectedSwatches
    .map((s) => s.r * 65536 + s.g * 256 + s.b)
    .join('_')}`;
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
  /** True when a palette pixel belongs to a lamp swatch (never repaint it). */
  const isLampPixel = (r: number, g: number, b: number): boolean =>
    protectedSwatches.some(
      (candidate) =>
        Math.abs(r - candidate.r) <= TOLERANCE &&
        Math.abs(g - candidate.g) <= TOLERANCE &&
        Math.abs(b - candidate.b) <= TOLERANCE,
    );

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;

    if (isLampPixel(r, g, b)) continue;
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
  /**
   * Exact palette colours sampled by the lamp faces. Repainting must skip
   * these, otherwise tail lamps turn into body paint.
   */
  readonly lampSwatches: readonly Swatch[];
  /** True when the primitive stand-in was used. */
  readonly isPlaceholder: boolean;
  /** Brake / reverse overlays built from the model's own tail lamp faces. */
  readonly brakeOverlay: THREE.Group | null;
  readonly reverseOverlay: THREE.Group | null;
  /** Symmetric lamp face triangles (model-local) for the brake overlay. */
  readonly lampTriangles: readonly LampTriangle[];
  /** Inward-wound faces to draw double-sided (lamp shells + lens inserts). */
  readonly lampTwinTriangles: readonly LampTriangle[];
  /** Lamp symmetry repair result (diagnostics/tests). */
  readonly lampReport: LampSymmetryReport | null;
  readonly palette: PaletteSampler | null;
  /** The pack's original palette image (for the unpainted lamp-face twin). */
  readonly paletteImage: (CanvasImageSource & { width: number; height: number }) | null;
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

/**
 * Y rotation that turns the model's own front axle toward +X (factory
 * convention). Falls back to the longest horizontal axis when the GLB has no
 * named wheels.
 */
function computeYaw(scene: THREE.Object3D): number {
  const front = wheelWorldCenter(scene, new Set(['wheel_fl', 'wheel_fr']));
  const rear = wheelWorldCenter(scene, new Set(['wheel_bl', 'wheel_br', 'wheel_rl', 'wheel_rr']));
  if (front && rear) {
    const fx = front.x - rear.x;
    const fz = front.z - rear.z;
    if (Math.hypot(fx, fz) > 1e-5) return Math.atan2(fz, fx);
    return 0;
  }
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = new THREE.Vector3();
  box.getSize(size);
  if (size.x >= size.z) return 0;
  return Math.PI / 2;
}

/** Unit forward vector of the raw model for a given factory yaw. */
function forwardForYaw(yaw: number): THREE.Vector3 {
  return new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
}

function measureTemplate(
  scene: THREE.Group,
  isPlaceholder: boolean,
  lamps: {
    brakeOverlay: THREE.Group | null;
    reverseOverlay: THREE.Group | null;
    lampReport: LampSymmetryReport | null;
    palette: PaletteSampler | null;
    paletteImage: (CanvasImageSource & { width: number; height: number }) | null;
    lampSwatches: Swatch[];
    lampTriangles: readonly LampTriangle[];
    lampTwinTriangles: readonly LampTriangle[];
  } = {
    brakeOverlay: null,
    reverseOverlay: null,
    lampReport: null,
    palette: null,
    paletteImage: null,
    lampSwatches: [],
    lampTriangles: [],
    lampTwinTriangles: [],
  },
): CarTemplate {
  // 0. Which exact palette colours does this model's body paint use? Lamp
  //    swatches are excluded (they must stay white/red/amber, never paint).
  const paintSwatches = measurePaintSwatches(scene, lamps.lampSwatches);

  // 1. Front axle minus rear axle = the model's own forward direction.
  const yaw = computeYaw(scene);

  const bounds = rotatedBounds(scene, yaw);
  return {
    scene,
    yaw,
    size: bounds.size,
    center: bounds.center,
    minY: bounds.minY,
    paintSwatches,
    isPlaceholder,
    ...lamps,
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
function measurePaintSwatches(scene: THREE.Object3D, protectedSwatches: readonly Swatch[] = []): Swatch[] {
  const meshes: THREE.Mesh[] = [];
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = mesh.name.toLowerCase();
    // "car_body" / "truck_body" but never a window/glass part. The mirrored
    // lamp copies are named "<body>:lamp-mirror" and must never contribute
    // paint samples (their UVs are lamp swatches).
    if (!/body/.test(name) || /window|win|lamp-mirror/.test(name)) return;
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
      // NEVER treat a lamp swatch as paint: white lamps are excluded by the
      // grey rule above, but the red tail lamps and amber indicators would
      // otherwise be repainted with the body colour (the "missing lamp" bug).
      if (isLampColour([r, g, b])) continue;
      if (
        protectedSwatches.some(
          (candidate) =>
            Math.abs(r - candidate.r) <= 26 &&
            Math.abs(g - candidate.g) <= 26 &&
            Math.abs(b - candidate.b) <= 26,
        )
      ) {
        continue;
      }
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

/**
 * Exact palette colours the model's lamp faces sample (white head lamps, red
 * tail lamps, amber indicators). Repainting must leave these untouched.
 */
function measureLampSwatches(scene: THREE.Object3D, palette: PaletteSampler | null): Swatch[] {
  if (!palette) return [];
  const seen = new Map<string, Swatch>();
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const uv = mesh.geometry.getAttribute('uv');
    if (!uv) return;
    const step = Math.max(1, Math.floor(uv.count / 2000));
    for (let i = 0; i < uv.count; i += step) {
      const [r, g, b] = palette.sample(uv.getX(i), uv.getY(i));
      if (!isLampColour([r, g, b])) continue;
      const key = `${r},${g},${b}`;
      if (!seen.has(key)) seen.set(key, { r, g, b });
    }
  });
  return [...seen.values()];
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

    // Lamp handling (see RoadCarLamps.ts): restore modelled asymmetry, then
    // build brake/reverse overlays from the model's own tail lamp faces.
    const paletteImage = findPaletteImage(scene);
    const palette = paletteImage ? createPaletteSampler(paletteImage) : null;
    const lampSwatches = measureLampSwatches(scene, palette);
    let lampReport: LampSymmetryReport | null = null;
    let lampTwinTriangles: readonly LampTriangle[] = [];
    let brakeOverlay: THREE.Group | null = null;
    let reverseOverlay: THREE.Group | null = null;
    const yaw = computeYaw(scene);
    const forward = forwardForYaw(yaw);
    if (palette) {
      // Repair modelled asymmetry (inward-wound / missing lamps on one side).
      lampReport = repairLampSymmetry(scene, palette, forward);
      const carBox = new THREE.Box3().setFromObject(scene);
      const materials = getOverlayMaterials();
      // Overlay lamps come from SMALL, symmetric clusters only (large body
      // panels painted with a lamp swatch are rejected) with a rounded-panel
      // fallback per model when no valid pair exists.
      const overlayLamps = selectOverlayLamps(lampReport.triangles, carBox, forward);
      brakeOverlay = buildLampOverlay(
        overlayLamps.brake,
        'red',
        'road-car-brake-lamp',
        materials.brake,
        {},
      );
      reverseOverlay = buildLampOverlay(
        overlayLamps.reverse,
        'white',
        'road-car-reverse-lamp',
        materials.reverse,
        {},
      );
      // Faces the authored model winds inward (hidden by culling), including
      // the grey lens inserts that are not lamp-coloured. Only SMALL lamp
      // clusters define regions, so a painted cargo door can never seed one.
      const smallClusters = acceptLampClusters(
        clusterLampTriangles(lampReport.triangles, forward),
        carBox,
        forward,
      );
      const twinSource = smallClusters.flatMap((cluster) => cluster.triangles);
      const repaired = new Set(lampReport.repairedCorners);
      const inward = collectInwardFacesInLampRegions(scene, palette, twinSource, forward).filter(
        (triangle) => !repaired.has(`${triangle.end}-${triangle.kind}-${triangle.side}`),
      );
      // Draw the repaired mirrors too, so a one-sided fragment becomes a full
      // lamp on both sides. Skip any oversized triangle (a mirrored body panel).
      const maxTwinWidth = carBox.getSize(new THREE.Vector3()).x * LAMP_CLUSTER_MAX_WIDTH_RATIO;
      const smallMirrors = lampReport.mirrored.filter((triangle) => {
        const xs = triangle.corners.map((corner) => corner.x);
        return Math.max(...xs) - Math.min(...xs) <= maxTwinWidth;
      });
      lampTwinTriangles = [...inward, ...smallMirrors];
      scene.updateMatrixWorld(true);
    }

    const template = measureTemplate(scene, false, {
      brakeOverlay,
      reverseOverlay,
      lampReport,
      palette,
      paletteImage,
      lampSwatches,
      lampTriangles: lampReport?.triangles ?? [],
      lampTwinTriangles: lampTwinTriangles,
    });

    // Parent the overlays INSIDE the template scene AFTER measuring, so they
    // never affect the footprint/bounds. Every clone then carries them at the
    // right model-space position (hidden until the car brakes).
    if (brakeOverlay) scene.add(brakeOverlay);
    if (reverseOverlay) scene.add(reverseOverlay);
    scene.updateMatrixWorld(true);
    templates.set(id, template);
    console.info(
      `[road-car] ${id}: yaw=${template.yaw.toFixed(2)} swatches=${template.paintSwatches.length} size=${template.size.x.toFixed(2)}x${template.size.y.toFixed(2)}x${template.size.z.toFixed(2)}` +
        ` lamps(groups=${lampReport?.repairedGroups ?? 0} mirrored=${lampReport?.addedTriangles ?? 0})` +
        ` brakeOverlay=${brakeOverlay ? 'yes' : 'no'} reverseOverlay=${reverseOverlay ? 'yes' : 'no'}`,
    );
  } catch (error) {
    console.warn(`[road-car] "${url ?? id}" failed to load, using primitive`, error);
    templates.set(id, measureTemplate(buildPrimitiveTemplate(), true));
  }
}

// --- wheel rig --------------------------------------------------------------
//
// AXES (verified against the shipped GLBs and measured at runtime):
//   after the `orient` node the model is normalised to
//     +X = forward,  +Y = up,  +Z = right (2D y-down convention)
//   and each wheel mesh's LOCAL axes map to world as
//     local X -> lateral axle,  local Y -> longitudinal,  local Z -> up.
//
// Therefore, inside a steer/roll pivot (identity rotation under `orient`):
//   * STEERING (yaw) = rotation about local **Y**  (vertical kingpin)
//   * ROLLING (spin) = rotation about local **X**  (the wheel's own axle)
//
// Rotating about local Z (what the previous implementation did) rotated the
// wheel around the car's FORWARD axis: it cambered the wheel sideways instead
// of rolling it. The tyres appeared to flail while driving and the steering
// angle became unreadable. This module fixes exactly that.
//
// Hierarchy per wheel: orient -> steerPivot (yaw, front only) -> rollPivot (X) -> mesh.
// Both pivots sit on the wheel's own bounding-box centre, so the wheel turns in
// place (verified: the wheel centre does not move through the full steer sweep).
// Geometry is never cloned: `pivot.attach()` re-parents the existing mesh, so
// the shared palette texture/geometry stay shared.

/** Normalises GLTF/GLB node names ("wheel fr" -> "wheel_fr"). */
function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[\s_]+/g, '_');
}

/** Strict wheel node names shipped by the asset pack. */
const STRICT_WHEEL_RE = /^wheel_(fl|fr|rl|rr|bl|br)$/;
/** Loose fallback for re-exported models ("wheel_1", "tire_front_left"...). */
const LOOSE_WHEEL_RE = /wheel|tire|tyre|lastik|teker/;

interface WheelRef {
  readonly mesh: THREE.Mesh;
  /** Normalised name (wheel_fl, wheel_fr, wheel_bl ...). */
  readonly key: string;
}

/** Wheel meshes matched by the asset naming convention. */
function findNamedWheelMeshes(model: THREE.Object3D): WheelRef[] {
  const wheels: WheelRef[] = [];
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const key = normalizeName(mesh.name);
    if (!STRICT_WHEEL_RE.test(key)) return;
    wheels.push({ mesh, key });
  });
  return wheels;
}

/**
 * Any mesh that plausibly is a wheel (loose naming). Used only when the strict
 * names are missing; the caller classifies them by position.
 */
function findLooseWheelMeshes(model: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (STRICT_WHEEL_RE.test(normalizeName(mesh.name))) return;
    if (!LOOSE_WHEEL_RE.test(normalizeName(mesh.name))) return;
    meshes.push(mesh);
  });
  return meshes;
}

export interface RoadCarWheels {
  /** Wheel radius in world units (derived from the model bounds). */
  readonly radius: number;
  /**
   * Per-frame update.
   * @param steerAngle 2D steer angle in radians (positive = right, clockwise).
   * @param distance   Distance travelled this step in world units (signed).
   */
  update(steerAngle: number, distance: number): void;
}

interface WheelRig {
  readonly radius: number;
  /** Front steer pivots (yaw about local Y). */
  readonly frontPivots: THREE.Object3D[];
  /** All four roll pivots (spin about local X). */
  readonly rollPivots: THREE.Object3D[];
  /** Smoothed steer angle (radians). */
  currentSteer: number;
  /** Accumulated roll angle (radians). */
  roll: number;
}

/** Steering smoothing per fixed step (requirement: 0.3). */
export const STEER_LERP = 0.3;
/**
 * Visual steering gain. 1 = the front tyres show exactly the physics angle, so
 * the on-screen wheel (1.5 turns lock-to-lock) and the tyres stay proportional.
 */
export const STEER_GAIN = 1;
/**
 * Narrow the tyre by 4% along its axle so a fully steered wheel stays inside
 * its arch instead of clipping through the fender.
 */
export const WHEEL_WIDTH_SCALE = 0.96;

/** Test seam: builds the wheel rig for a model hierarchy. */
export function createWheelRigForTest(
  orient: THREE.Object3D,
  root: THREE.Object3D,
): {
  radius: number;
  frontPivots: THREE.Object3D[];
  rollPivots: THREE.Object3D[];
  steerKeys: string[];
} | null {
  const rig = buildWheelRig(orient, root);
  return rig
    ? {
        radius: rig.radius,
        frontPivots: rig.frontPivots,
        rollPivots: rig.rollPivots,
        steerKeys: rig.frontPivots.map((pivot) => pivot.name.replace('wheel-steer:', '')),
      }
    : null;
}

/**
 * Wraps a rig into the public per-frame controller (exported for tests).
 *
 * Steering and rolling are two SEPARATE transforms on two SEPARATE pivots:
 * yaw on the steer pivot (local Y) and spin on the roll pivot (local X).
 */
export function createRoadCarWheels(rig: WheelRig): RoadCarWheels {
  return {
    radius: rig.radius,
    update(steerAngle: number, distance: number): void {
      // Smooth steering (no snapping, no overshoot).
      rig.currentSteer += (steerAngle - rig.currentSteer) * STEER_LERP;

      // Steering: +steer = right. A positive Y rotation turns +X (front)
      // towards -Z (left), so the sign is negated to point the tyres right.
      const yaw = -rig.currentSteer * STEER_GAIN;
      for (const pivot of rig.frontPivots) {
        pivot.rotation.y = yaw;
      }

      // Rolling: spin about the wheel's own axle (local X). Forward travel
      // decreases the angle (right-hand rule around the local -X axle).
      rig.roll -= distance / rig.radius;
      for (const pivot of rig.rollPivots) {
        pivot.rotation.x = rig.roll;
      }
    },
  };
}

interface WheelTarget {
  readonly mesh: THREE.Mesh;
  /** fl / fr / rl / rr */
  readonly key: string;
  /** Wheel centre in `orient` local space. */
  readonly center: THREE.Vector3;
  /** Wheel radius in `orient` local units. */
  readonly radius: number;
}

/**
 * Collects the four wheels with their local centres and radii.
 *
 * Strict names are used when available (all six shipped models). Otherwise any
 * wheel/tire-like mesh is classified by position: the two with the largest
 * local X are the front axle, and lower/higher local Z picks left/right.
 * (None of the shipped GLBs merges wheels into the body mesh: each wheel is its
 * own node, so no geometry splitting is required.)
 */
function collectWheelTargets(orient: THREE.Object3D, root: THREE.Object3D): WheelTarget[] {
  root.updateMatrixWorld(true);

  const measure = (mesh: THREE.Mesh): { center: THREE.Vector3; radius: number } | null => {
    const box = new THREE.Box3().setFromObject(mesh);
    if (box.isEmpty()) return null;
    const size = new THREE.Vector3();
    box.getSize(size);
    const centerWorld = new THREE.Vector3();
    box.getCenter(centerWorld);
    return {
      center: orient.worldToLocal(centerWorld),
      // Once the car faces +X the vertical extent is the tyre diameter.
      radius: size.y / 2,
    };
  };

  const named = findNamedWheelMeshes(orient);
  if (named.length >= 4) {
    const targets: WheelTarget[] = [];
    for (const wheel of named) {
      const m = measure(wheel.mesh);
      if (!m) continue;
      const isFront = wheel.key.endsWith('fl') || wheel.key.endsWith('fr');
      const isLeft =
        wheel.key.endsWith('fl') || wheel.key.endsWith('rl') || wheel.key.endsWith('bl');
      const key = `${isFront ? 'f' : 'r'}${isLeft ? 'l' : 'r'}`;
      targets.push({ mesh: wheel.mesh, key, center: m.center, radius: m.radius });
    }
    if (targets.length >= 4) return targets;
  }

  // --- fallback: classify by position -------------------------------------
  const measured = findLooseWheelMeshes(orient)
    .map((mesh) => {
      const m = measure(mesh);
      return m ? { mesh, center: m.center, radius: m.radius } : null;
    })
    .filter(
      (entry): entry is { mesh: THREE.Mesh; center: THREE.Vector3; radius: number } =>
        entry !== null,
    );
  if (measured.length < 4) return [];

  measured.sort((a, b) => b.center.x - a.center.x);
  const front = measured.slice(0, 2).sort((a, b) => a.center.z - b.center.z);
  const rear = measured.slice(2, 4).sort((a, b) => a.center.z - b.center.z);
  const pick = (entry: (typeof measured)[number], key: string): WheelTarget => ({
    mesh: entry.mesh,
    key,
    center: entry.center,
    radius: entry.radius,
  });
  return [pick(front[0]!, 'fl'), pick(front[1]!, 'fr'), pick(rear[0]!, 'rl'), pick(rear[1]!, 'rr')];
}

/**
 * Builds the steer/roll pivots for one car instance.
 *
 * Front wheels (fl, fr) get a yaw pivot; every wheel gets a roll pivot. Both
 * pivots sit on the wheel's bounding-box centre so the wheel turns around its
 * own kingpin and spins around its own axle.
 */
function buildWheelRig(orient: THREE.Object3D, root: THREE.Object3D): WheelRig | null {
  const targets = collectWheelTargets(orient, root);
  if (targets.length < 4) return null;

  // Wheel radius in world units (the root scale is non-uniform).
  const rootScale = new THREE.Vector3();
  root.getWorldScale(rootScale);
  const avgScale =
    (Math.abs(rootScale.x) + Math.abs(rootScale.y) + Math.abs(rootScale.z)) / 3 || 1;

  const frontPivots: THREE.Object3D[] = [];
  const rollPivots: THREE.Object3D[] = [];
  let radius = 0;

  for (const target of targets) {
    const isFront = target.key === 'fl' || target.key === 'fr';
    radius = Math.max(radius, target.radius * avgScale);

    // Front: orient -> steerPivot (yaw, at wheel centre) -> rollPivot -> mesh
    // Rear : orient -> rollPivot (spin, at wheel centre) -> mesh (no yaw at all)
    let rollParent: THREE.Object3D = orient;
    if (isFront) {
      const steerPivot = new THREE.Group();
      steerPivot.name = `wheel-steer:wheel_${target.key}`;
      steerPivot.position.copy(target.center);
      orient.add(steerPivot);
      frontPivots.push(steerPivot);
      rollParent = steerPivot;
    }

    const rollPivot = new THREE.Group();
    rollPivot.name = `wheel-roll:wheel_${target.key}`;
    if (!isFront) rollPivot.position.copy(target.center);
    rollParent.add(rollPivot);
    rollPivots.push(rollPivot);

    // Keep the mesh centred in its pivot (the GLB geometry is already centred;
    // `attach` preserves the world transform).
    root.updateMatrixWorld(true);
    rollPivot.attach(target.mesh);

    // Trim the tyre width slightly (the axle is mesh local X) so a fully
    // steered wheel cannot poke through the fender.
    target.mesh.scale.x *= WHEEL_WIDTH_SCALE;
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
  /**
   * Task 7 (performance): bake every static body/glass mesh of the model into
   * ONE geometry per material. A parked car drops from ~8 draw calls to 2
   * with identical pixels (same geometry, same materials, same transforms).
   * Only valid for cars that never animate their parts.
   */
  mergeStatic?: boolean;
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
// The lamp materials live in `RoadCarLamps.ts` (shape-accurate overlays); this
// module only owns their lifecycle so switching levels never leaks GPU memory.

/**
 * Releases the shared lamp materials. Called when a road level is disposed;
 * the next level recreates them lazily.
 */
export function disposeRoadCarSharedAssets(): void {
  disposeOverlayMaterials();
}

/**
 * Task 7: merges every mesh under `model` into one geometry per MATERIAL,
 * baking each mesh's local transform into the vertices. The result is
 * pixel-identical (same geometry data + same material instance), but a parked
 * car costs 2 draw calls (body + glass) instead of one per GLB primitive.
 *
 * Returns the geometries it created so the instance can dispose them.
 */
function mergeModelByMaterial(model: THREE.Object3D): THREE.BufferGeometry[] {
  model.updateMatrixWorld(true);
  const base = model.matrixWorld.clone().invert();
  const groups = new Map<string, { material: THREE.Material; geometries: THREE.BufferGeometry[] }>();
  const meshes: THREE.Mesh[] = [];
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    if ((object as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    if (Array.isArray(mesh.material)) return;
    if (mesh.morphTargetInfluences && mesh.morphTargetInfluences.length) return;
    // Lamp overlays and the double-sided lamp twin must stay separate (the
    // overlays are toggled; the twin has its own DoubleSide material).
    if (/^road-car-(brake|reverse|lamp-faces)/.test(mesh.name)) return;
    meshes.push(mesh);
  });
  if (meshes.length < 2) return [];

  for (const mesh of meshes) {
    const attrs = Object.entries(mesh.geometry.attributes)
      .map(([name, attr]) => `${name}:${attr.itemSize}:${attr.normalized}`)
      .sort()
      .join('|');
    const signature = `${attrs}|idx:${mesh.geometry.index ? 1 : 0}`;
    const material = mesh.material as THREE.Material;
    const key = `${material.uuid}|${signature}`;
    let group = groups.get(key);
    if (!group) {
      group = { material, geometries: [] };
      groups.set(key, group);
    }
    const geometry = mesh.geometry.clone();
    const rel = new THREE.Matrix4().multiplyMatrices(base, mesh.matrixWorld);
    geometry.applyMatrix4(rel);
    group.geometries.push(geometry);
  }

  const created: THREE.BufferGeometry[] = [];
  // Detach the original primitives only when the merge actually happened.
  for (const mesh of meshes) {
    if (mesh.parent) mesh.parent.remove(mesh);
  }
  for (const group of groups.values()) {
    const merged = group.geometries.length === 1 ? group.geometries[0]! : mergeGeometries(group.geometries, false);
    if (!merged) {
      // Attribute mismatch (should not happen for one GLB): keep a mesh per part.
      for (const geometry of group.geometries) {
        const mesh = new THREE.Mesh(geometry, group.material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        model.add(mesh);
        created.push(geometry);
      }
      continue;
    }
    if (merged !== group.geometries[0]) {
      for (const geometry of group.geometries) geometry.dispose();
    }
    const mesh = new THREE.Mesh(merged, group.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    model.add(mesh);
    created.push(merged);
  }
  return created;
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
        ? recolorPalette(`#${bodyColor.getHexString()}`, template.paintSwatches, template.lampSwatches)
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
    const materials: THREE.Material[] = [bodyMat, glassMat];

    model.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Lamp overlays keep their own unlit materials (they are children of the
      // cloned template scene). Repainting them with bodyMat would turn the
      // brake lamp into a white body panel.
      if (/^road-car-(brake|reverse)/.test(mesh.name)) return;
      const source = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const isWindow = source.some((material) => /window/i.test(material?.name ?? ''));
      mesh.material = isWindow ? glassMat : bodyMat;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });

    // Lamp faces as a DOUBLE-SIDED twin (fixes inward-wound lamps, e.g. the
    // left head lamp of SPORT_CAR_01). It UNLIT-samples the same palette map,
    // so both sides show the lamp's authored colour at the same brightness -
    // a lit material would render the inward-wound side darker than the twin.
    if (template.lampTwinTriangles.length > 0) {
      // Sample the ORIGINAL palette (never the repainted one): the twin also
      // covers lens/trim faces, which must keep their authored grey instead of
      // showing the player's paint colour.
      const paletteImage = template.paletteImage;
      const twinMap = paletteImage ? getUnpaintedPaletteTexture(paletteImage) : null;
      const twinMaterial = new THREE.MeshBasicMaterial({
        map: twinMap,
        side: THREE.DoubleSide,
      });
      twinMaterial.name = 'road-car-lamp-face-material';
      const twin = buildLampFaceTwin(template.lampTwinTriangles, twinMaterial);
      if (twin) {
        materials.push(twinMaterial);
        twin.name = 'road-car-lamp-faces';
        model.add(twin);
      } else {
        twinMaterial.dispose();
      }
    }

    // Task 7: static cars (parked/traffic) collapse to 2 draw calls here.
    const mergedGeometries = options.mergeStatic ? mergeModelByMaterial(model) : [];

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
        wheels = createRoadCarWheels(rig);
      }
    }


    // --- brake / reverse lamps (player car) -------------------------------
    // The lit shape comes from the model's OWN tail lamp triangles (see
    // RoadCarLamps.ts) - never a box. Template overlays clone with the model:
    // geometry AND materials stay shared between all cars.
    let lights: RoadCarLights | null = null;
    if (options.withLights) {
      const lit: THREE.Mesh[] = [];
      model.traverse((node) => {
        if (!(node as THREE.Mesh).isMesh) return; // never hide the group itself
        if (!node.name.startsWith('road-car-brake') && !node.name.startsWith('road-car-reverse')) return;
        lit.push(node as THREE.Mesh);
      });
      if (lit.length > 0) {
        for (const node of lit) node.visible = false;
        const isBrake = (node: THREE.Object3D): boolean => node.name.startsWith('road-car-brake');
        const isReverse = (node: THREE.Object3D): boolean => node.name.startsWith('road-car-reverse');
        let lastBrake = false;
        let lastReverse = false;
        lights = {
          setLights(brake: boolean, reverse: boolean): void {
            if (brake !== lastBrake) {
              lastBrake = brake;
              for (const node of lit) if (isBrake(node)) node.visible = brake;
            }
            if (reverse !== lastReverse) {
              lastReverse = reverse;
              for (const node of lit) if (isReverse(node)) node.visible = reverse;
            }
          },
        };
      }
    }

    return {
      root,
      model: modelId,
      lights,
      wheels,
      dispose: () => {
        for (const material of materials) material.dispose();
        for (const geometry of mergedGeometries) geometry.dispose();
        root.removeFromParent();
        root.clear();
      },
    };
  }
}
