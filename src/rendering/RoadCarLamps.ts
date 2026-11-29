import * as THREE from 'three';

/**
 * Lamp geometry utilities for the authored car GLBs.
 *
 * DIAGNOSIS (measured on all six shipped models, raw GLB, no repaint):
 *  - Lamp colours are never part of the paint swatch set, so the palette
 *    repaint is NOT the cause (see `lampColoursAreNotPaintSwatches`).
 *  - SPORT_CAR_01's left head lamp geometry EXISTS but sits ~0.64 units INSIDE
 *    the body shell (left lamp z=1.35 vs right lamp z=1.99 on a body face at
 *    z=2.15), so back-face culling hides it. Its left tail lamp is the same.
 *  - Other models have lamps missing entirely on one side.
 *  - The old brake/reverse "lamps" were two BoxGeometry overlays, which is why
 *    they read as sharp squares.
 *
 * FIX (this module):
 *  - `symmetricLampPanels` compares the two sides of each lamp group
 *    (front/rear x white/red/amber). Whichever side sits proud of the body is
 *    the reference; the recessed/missing side gets mirrored copies of the
 *    reference triangles snapped to the reference's surface depth, drawn with
 *    a lamp material. Both sides therefore match in size and height by
 *    construction, and nothing is hand-placed.
 *  - `buildLampOverlay` builds brake/reverse overlays from the model's OWN tail
 *    lamp triangles (mirrored set included), offset a hair along the surface
 *    normal, so the lit shape is the lamp's shape - never a box.
 *
 * Model space convention (verified from the wheel axles of the GLBs):
 *   the factory yaw rotates the model so +X = forward, +Y = up, +Z = lateral.
 *   Mirroring is across the X axis' perpendicular, i.e. flip Z.
 */

export type LampKind = 'white' | 'red' | 'amber';

/** RGB triple from the palette texture. */
export type Rgb = readonly [number, number, number];

/** Palette sampler (UV in 0..1, top-left origin like glTF). */
export interface PaletteSampler {
  sample(u: number, v: number): Rgb;
}

/** Classifies a palette pixel as a lamp colour (or null for paint/trim). */
export function classifyLampColour([r, g, b]: Rgb): LampKind | null {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max >= 190 && min >= 165) return 'white';
  if (r >= 110 && g <= 95 && b <= 95 && r - Math.max(g, b) >= 45) return 'red';
  if (r >= 150 && g >= 95 && g <= 195 && b <= 95) return 'amber';
  return null;
}

/** True when the colour is any lamp colour (used to protect them from paint). */
export function isLampColour(rgb: Rgb): boolean {
  return classifyLampColour(rgb) !== null;
}

/** Builds a sampler over a canvas image (the pack's shared palette). */
export function createPaletteSampler(
  image: CanvasImageSource & { width: number; height: number },
): PaletteSampler | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return {
    sample(u: number, v: number): Rgb {
      const x = Math.min(canvas.width - 1, Math.max(0, Math.round(u * canvas.width)));
      const y = Math.min(canvas.height - 1, Math.max(0, Math.round(v * canvas.height)));
      const i = (y * canvas.width + x) * 4;
      return [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
    },
  };
}

/** Palette image attached to the first textured material in the scene. */
export function findPaletteImage(
  scene: THREE.Object3D,
): (CanvasImageSource & { width: number; height: number }) | null {
  let found: (CanvasImageSource & { width: number; height: number }) | null = null;
  scene.traverse((object) => {
    if (found) return;
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const image = (material as THREE.MeshStandardMaterial | undefined)?.map?.image as
        | (CanvasImageSource & { width: number; height: number })
        | undefined;
      if (image && image.width) {
        found = image;
        return;
      }
    }
  });
  return found;
}

/** Meshes that carry the shared palette texture (body shells). */
function paletteMeshes(scene: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.material)) return;
    const map = (mesh.material as THREE.MeshStandardMaterial | undefined)?.map;
    if (!map) return;
    if (!mesh.geometry.getAttribute('uv')) return;
    meshes.push(mesh);
  });
  return meshes;
}

/** A lamp triangle in WORLD space (post-matrixWorld). */
export interface LampTriangle {
  kind: LampKind;
  corners: [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  /** Palette UV of the lamp swatch (the swatch is one flat colour). */
  uv: [number, number];
  /** World centroid. */
  centre: THREE.Vector3;
  /** World unit normal, oriented OUT of the car. */
  normal: THREE.Vector3;
  /** Face of the car the triangle belongs to. */
  end: 'front' | 'rear' | 'side';
  /** Lateral side (+X = left in the pack's raw model space). */
  side: 'left' | 'right';
  /** Distance from the car centre along the forward axis. */
  depth: number;
  /**
   * True when the authored triangle is wound INWARD. Front-face culling hides
   * those, which is exactly why some lamps looked "missing" in the raw model.
   */
  woundInward: boolean;
}

/**
 * Every lamp-coloured triangle of the palette meshes, in world space.
 *
 * `end`/`side` come from POSITION (`forward` axis and lateral Z), which is
 * robust against the pack's inconsistent authored normals.
 */
export function collectLampTriangles(
  scene: THREE.Object3D,
  palette: PaletteSampler,
  forward: THREE.Vector3 = new THREE.Vector3(1, 0, 0),
): LampTriangle[] {
  scene.updateMatrixWorld(true);
  const out: LampTriangle[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const edge1 = new THREE.Vector3();
  const edge2 = new THREE.Vector3();
  const fwd = forward.clone().normalize();
  for (const mesh of paletteMeshes(scene)) {
    const geometry = mesh.geometry;
    const uv = geometry.getAttribute('uv');
    const position = geometry.getAttribute('position');
    if (!uv || !position) continue;
    const index = geometry.getIndex();
    const triCount = Math.floor((index ? index.count : position.count) / 3);
    for (let t = 0; t < triCount; t += 1) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      const uvCentroid: [number, number] = [
        (uv.getX(i0) + uv.getX(i1) + uv.getX(i2)) / 3,
        (uv.getY(i0) + uv.getY(i1) + uv.getY(i2)) / 3,
      ];
      const kind = classifyLampColour(palette.sample(uvCentroid[0], uvCentroid[1]));
      if (!kind) continue;
      a.fromBufferAttribute(position, i0).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(position, i1).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(position, i2).applyMatrix4(mesh.matrixWorld);
      edge1.subVectors(b, a);
      edge2.subVectors(c, a);
      const normal = new THREE.Vector3().crossVectors(edge1, edge2);
      if (normal.lengthSq() < 1e-14) continue;
      normal.normalize();
      const centre = new THREE.Vector3().add(a).add(b).add(c).multiplyScalar(1 / 3);
      const along = centre.dot(fwd);
      // Lamps are the lamp-coloured faces that actually point out of the nose
      // or tail. (White racing stripes and window trim share the white swatch
      // but face up, so they are excluded here.)
      const facing = normal.dot(fwd);
      if (Math.abs(facing) < 0.5) continue;
      // Which END comes from POSITION (the pack flips some authored normals, so
      // the normal's sign is not trustworthy). The normal is then oriented
      // OUTWARD (front lamps +forward, rear lamps -forward) so overlays are
      // pushed away from the body instead of into it.
      const end: LampTriangle['end'] = along >= 0 ? 'front' : 'rear';
      const outwardSign = end === 'front' ? 1 : -1;
      const woundInward = facing * outwardSign < 0;
      if (woundInward) normal.negate();
      out.push({
        kind,
        corners: [a.clone(), b.clone(), c.clone()],
        uv: uvCentroid,
        centre,
        normal,
        end,
        // Lateral axis is X in the pack's raw model space (forward is +Z).
        side: centre.x >= 0 ? 'left' : 'right',
        depth: Math.abs(along),
        woundInward,
      });
    }
  }
  return out;
}

/**
 * Builds a DOUBLE-SIDED twin of the car's lamp faces that samples the same
 * palette swatches.
 *
 * WHY: several authored models wind their lamp faces inward (the left head
 * lamp of SPORT_CAR_01, for example). With the default FrontSide culling those
 * faces vanish, which looked like a "missing lamp". Drawing the lamp faces a
 * second time double-sided makes every authored lamp visible without touching
 * the body shell's own culling. Only inward-wound faces are copied, so detail
 * that already renders (lens glass, inner inserts) is never covered.
 *
 * `material` should be a clone of the car's body material (same palette map),
 * so the twin shows the lamp's authored colour - it is not repainted.
 */
export function buildLampFaceTwin(
  triangles: readonly LampTriangle[],
  material: THREE.Material,
  name = 'road-car-lamp-faces',
): THREE.Mesh | null {
  // Callers pass the inward-wound faces to draw (lamp shells + their lens
  // inserts), so detail that already renders is never covered.
  const list = triangles.filter((triangle) => triangle.end !== 'side');
  if (list.length === 0) return null;
  const positions = new Float32Array(list.length * 9);
  const uvs = new Float32Array(list.length * 6);
  for (let t = 0; t < list.length; t += 1) {
    const triangle = list[t]!;
    for (const [k, corner] of triangle.corners.entries()) {
      // Nudge each lamp face a hair out of the body so it can never z-fight
      // with the shell it was modelled flush against.
      const push = 0.004;
      positions.set(
        [
          corner.x + triangle.normal.x * push,
          corner.y + triangle.normal.y * push,
          corner.z + triangle.normal.z * push,
        ],
        (t * 3 + k) * 3,
      );
      uvs.set(triangle.uv, (t * 3 + k) * 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}

/** Every triangle of the palette meshes (not only lamp-coloured ones). */
function collectAllTriangles(
  scene: THREE.Object3D,
  palette: PaletteSampler,
  forward: THREE.Vector3,
): LampTriangle[] {
  void palette;
  scene.updateMatrixWorld(true);
  const out: LampTriangle[] = [];
  const fwd = forward.clone().normalize();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (const mesh of paletteMeshes(scene)) {
    const geometry = mesh.geometry;
    const uv = geometry.getAttribute('uv');
    const position = geometry.getAttribute('position');
    if (!uv || !position) continue;
    const index = geometry.getIndex();
    const triCount = Math.floor((index ? index.count : position.count) / 3);
    for (let t = 0; t < triCount; t += 1) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      a.fromBufferAttribute(position, i0).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(position, i1).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(position, i2).applyMatrix4(mesh.matrixWorld);
      const normal = new THREE.Vector3()
        .subVectors(b, a)
        .cross(new THREE.Vector3().subVectors(c, a));
      if (normal.lengthSq() < 1e-14) continue;
      normal.normalize();
      const centre = new THREE.Vector3().add(a).add(b).add(c).multiplyScalar(1 / 3);
      const facing = normal.dot(fwd);
      if (Math.abs(facing) < 0.5) continue;
      const along = centre.dot(fwd);
      const end: LampTriangle['end'] = along >= 0 ? 'front' : 'rear';
      const outwardSign = end === 'front' ? 1 : -1;
      const woundInward = facing * outwardSign < 0;
      if (woundInward) normal.negate();
      out.push({
        kind: 'white', // colour is irrelevant here; it comes from the palette UV
        corners: [a.clone(), b.clone(), c.clone()],
        uv: [
          (uv.getX(i0) + uv.getX(i1) + uv.getX(i2)) / 3,
          (uv.getY(i0) + uv.getY(i1) + uv.getY(i2)) / 3,
        ],
        centre,
        normal,
        end,
        side: centre.x >= 0 ? 'left' : 'right',
        depth: Math.abs(along),
        woundInward,
      });
    }
  }
  return out;
}

/**
 * Inward-wound faces that sit INSIDE a lamp's own region.
 *
 * The pack hides more than the lamp colour on one side: SPORT_CAR_01's left
 * head lamp also loses its grey lens insert (a non-lamp swatch), which makes
 * the two sides look different even once the white shell shows. Copying every
 * inward face within the lamp's bounding region restores the whole cluster.
 */
export function collectInwardFacesInLampRegions(
  scene: THREE.Object3D,
  palette: PaletteSampler,
  lampTriangles: readonly LampTriangle[],
  forward: THREE.Vector3 = new THREE.Vector3(1, 0, 0),
): LampTriangle[] {
  if (lampTriangles.length === 0) return [];
  // One padded box per (end, side) lamp cluster.
  const boxes: THREE.Box3[] = [];
  for (const end of ['front', 'rear'] as const) {
    for (const side of ['left', 'right'] as const) {
      const group = lampTriangles.filter((t) => t.end === end && t.side === side);
      if (group.length === 0) continue;
      const box = new THREE.Box3();
      for (const triangle of group) {
        for (const corner of triangle.corners) box.expandByPoint(corner);
      }
      box.expandByScalar(0.06);
      boxes.push(box);
    }
  }
  const all = collectAllTriangles(scene, palette, forward);
  return all.filter(
    (triangle) =>
      triangle.woundInward && boxes.some((box) => box.containsPoint(triangle.centre)),
  );
}

/**
 * Texture of the ORIGINAL (unpainted) palette, cached per image.
 *
 * The lamp-face twin must sample this, not the player's repainted palette:
 * its lens/trim triangles sit outside the protected lamp swatches, so with the
 * repainted map they would show the player's paint colour (a purple lens).
 */
let unpaintedPalette: { image: CanvasImageSource; texture: THREE.Texture } | null = null;
export function getUnpaintedPaletteTexture(
  image: CanvasImageSource & { width: number; height: number },
): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  if (unpaintedPalette && unpaintedPalette.image === image) return unpaintedPalette.texture;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false; // glTF UVs are top-left origin
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  unpaintedPalette?.texture.dispose();
  unpaintedPalette = { image, texture };
  return texture;
}

/** Releases the cached unpainted palette (level dispose). */
export function disposeUnpaintedPaletteTexture(): void {
  unpaintedPalette?.texture.dispose();
  unpaintedPalette = null;
}

/** Lamp material per colour, as the car shows it with the lamps OFF. */
function lampPanelMaterial(kind: LampKind): THREE.MeshStandardMaterial {
  const colour = kind === 'white' ? 0xf2ecd8 : kind === 'red' ? 0x7d1a14 : 0xd0821f;
  const material = new THREE.MeshStandardMaterial({
    color: colour,
    roughness: kind === 'white' ? 0.22 : 0.3,
    metalness: kind === 'white' ? 0.25 : 0.1,
    side: THREE.DoubleSide,
  });
  material.name = `road-car-lamp-${kind}`;
  return material;
}


export interface LampSymmetryReport {
  /** Lamp groups repaired (one per kind/end that was asymmetric). */
  repairedGroups: number;
  /** Triangles added to restore symmetry. */
  addedTriangles: number;
  /** Which side was missing, per group. */
  details: string[];
  /** The final symmetric triangle set (world space). */
  triangles: LampTriangle[];
  /** The mirrored copies that must be DRAWN (the deficient side). */
  mirrored: LampTriangle[];
  /** Corners whose authored fragments were replaced, e.g. "front-red-left". */
  repairedCorners: string[];
}

// --- overlay lamp selection: clustering + size filter -----------------------
//
// A lamp is a SMALL, laterally-offset element. Several models paint large
// surfaces with the same palette swatch as a lamp (FREE_TRUCK_01's cargo box
// doors are cream, FREE_PICKUP_TARP_01's tarp is red), so "samples a lamp
// swatch" alone is not enough: those surfaces used to light up as one huge
// reverse/brake lamp. Overlay lamps are therefore chosen from CONNECTED
// components that also pass size, depth and symmetry tests.

/** A lamp cluster may be at most this share of the car's width. */
export const LAMP_CLUSTER_MAX_WIDTH_RATIO = 0.22;
/** ... and at most this share of the car's height. */
export const LAMP_CLUSTER_MAX_HEIGHT_RATIO = 0.18;
/** ... and must sit at least this far toward the nose/tail (share of half length). */
export const LAMP_CLUSTER_MIN_DEPTH_RATIO = 0.55;
/** Overlay area budget: at most this share of the rear face. */
export const LAMP_OVERLAY_AREA_BUDGET = 0.06;
/** Rounded fallback panel size (share of car width / height). */
export const LAMP_FALLBACK_WIDTH_RATIO = 0.11;
export const LAMP_FALLBACK_HEIGHT_RATIO = 0.055;

/** A connected group of lamp-coloured triangles (one visual lamp element). */
export interface LampCluster {
  kind: LampKind;
  end: 'front' | 'rear';
  side: 'left' | 'right';
  triangles: LampTriangle[];
  centre: THREE.Vector3;
  /** Extents: x = lateral width, y = height, z = longitudinal. */
  size: THREE.Vector3;
  /** Signed distance along `forward` (negative = rear). */
  along: number;
  /** Summed triangle area. */
  area: number;
}

/** Area of a world-space triangle. */
export function triangleArea(triangle: LampTriangle): number {
  const ab = new THREE.Vector3().subVectors(triangle.corners[1], triangle.corners[0]);
  const ac = new THREE.Vector3().subVectors(triangle.corners[2], triangle.corners[0]);
  return ab.cross(ac).length() / 2;
}

/** Summed area of a triangle list. */
export function areaOfTriangles(triangles: readonly LampTriangle[]): number {
  let total = 0;
  for (const triangle of triangles) total += triangleArea(triangle);
  return total;
}

/**
 * Splits lamp triangles into connected components (shared / near vertices).
 *
 * `vertexEps` is the world-space distance under which two corners count as the
 * same vertex, so meshes authored as separate primitives still cluster.
 */
export function clusterLampTriangles(
  triangles: readonly LampTriangle[],
  forward: THREE.Vector3,
  vertexEps = 0.03,
): LampCluster[] {
  const list = triangles.filter((triangle) => triangle.end !== 'side');
  if (list.length === 0) return [];
  const fwd = forward.clone().normalize();
  const parent = list.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) {
      parent[root] = parent[parent[root]!]!;
      root = parent[root]!;
    }
    return root;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      if (list[i]!.kind !== list[j]!.kind || list[i]!.end !== list[j]!.end) continue;
      let shared = false;
      for (const c1 of list[i]!.corners) {
        for (const c2 of list[j]!.corners) {
          if (c1.distanceTo(c2) <= vertexEps) {
            shared = true;
            break;
          }
        }
        if (shared) break;
      }
      if (shared) union(i, j);
    }
  }

  const groups = new Map<number, LampTriangle[]>();
  for (let i = 0; i < list.length; i += 1) {
    const root = find(i);
    const group = groups.get(root) ?? [];
    group.push(list[i]!);
    groups.set(root, group);
  }

  const clusters: LampCluster[] = [];
  for (const group of groups.values()) {
    const box = new THREE.Box3();
    for (const triangle of group) for (const corner of triangle.corners) box.expandByPoint(corner);
    const centre = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    let area = 0;
    for (const triangle of group) area += triangleArea(triangle);
    clusters.push({
      kind: group[0]!.kind,
      end: group[0]!.end as 'front' | 'rear',
      side: centre.x >= 0 ? 'left' : 'right',
      triangles: group,
      centre,
      size,
      along: centre.dot(fwd),
      area,
    });
  }
  return clusters;
}

export interface LampFilterOptions {
  maxWidthRatio?: number;
  maxHeightRatio?: number;
  minDepthRatio?: number;
}

/**
 * Keeps only clusters that look like a real lamp element (small, near the
 * nose/tail). Large body panels painted with a lamp swatch are dropped here.
 */
export function acceptLampClusters(
  clusters: readonly LampCluster[],
  carBox: THREE.Box3,
  forward: THREE.Vector3,
  options: LampFilterOptions = {},
): LampCluster[] {
  const fwd = forward.clone().normalize();
  const carSize = carBox.getSize(new THREE.Vector3());
  const maxWidth = carSize.x * (options.maxWidthRatio ?? LAMP_CLUSTER_MAX_WIDTH_RATIO);
  const maxHeight = carSize.y * (options.maxHeightRatio ?? LAMP_CLUSTER_MAX_HEIGHT_RATIO);
  const halfLength = Math.abs(carSize.dot(fwd)) / 2;
  const minDepth = halfLength * (options.minDepthRatio ?? LAMP_CLUSTER_MIN_DEPTH_RATIO);
  return clusters.filter(
    (cluster) =>
      cluster.size.x <= maxWidth &&
      cluster.size.y <= maxHeight &&
      Math.abs(cluster.along) >= minDepth,
  );
}

/** True when two clusters are mirror images across the lateral (X) axis. */
function isMirrorPair(
  a: LampCluster,
  b: LampCluster,
  tolLat: number,
  tolY: number,
  tolAlong: number,
): boolean {
  return (
    a.kind === b.kind &&
    a.end === b.end &&
    a.side !== b.side &&
    Math.abs(a.centre.x + b.centre.x) <= tolLat &&
    Math.abs(a.centre.y - b.centre.y) <= tolY &&
    Math.abs(a.centre.z - b.centre.z) <= tolAlong
  );
}

function pairedClusters(
  list: readonly LampCluster[],
  tolLat: number,
  tolY: number,
  tolAlong: number,
): LampCluster[] {
  return list.filter((cluster) =>
    list.some((other) => other !== cluster && isMirrorPair(cluster, other, tolLat, tolY, tolAlong)),
  );
}

/** Drops near-coincident duplicate clusters (inner/outer lamp shells). */
function dedupeClusters(list: readonly LampCluster[]): LampCluster[] {
  const kept: LampCluster[] = [];
  for (const cluster of list) {
    const duplicate = kept.some(
      (other) =>
        other.kind === cluster.kind &&
        other.side === cluster.side &&
        other.centre.distanceTo(cluster.centre) <= 0.06,
    );
    if (!duplicate) kept.push(cluster);
  }
  return kept;
}

interface RoundedPanelSpec {
  centreX: number;
  centreY: number;
  z: number;
  width: number;
  height: number;
  radius: number;
}

/** Flat, rounded-corner lamp panel (surface only, no box volume). */
function roundedPanelTriangles(
  spec: RoundedPanelSpec,
  kind: LampKind,
  side: 'left' | 'right',
  normal: THREE.Vector3,
): LampTriangle[] {
  const halfW = spec.width / 2;
  const halfH = spec.height / 2;
  const radius = Math.max(0.001, Math.min(spec.radius, halfW, halfH));
  const outline: Array<[number, number]> = [];
  const arc = (cx: number, cy: number, a0: number, a1: number): void => {
    const steps = 4;
    for (let i = 0; i <= steps; i += 1) {
      const a = a0 + ((a1 - a0) * i) / steps;
      outline.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius]);
    }
  };
  arc(halfW - radius, halfH - radius, 0, Math.PI / 2);
  arc(-halfW + radius, halfH - radius, Math.PI / 2, Math.PI);
  arc(-halfW + radius, -halfH + radius, Math.PI, Math.PI * 1.5);
  arc(halfW - radius, -halfH + radius, Math.PI * 1.5, Math.PI * 2);

  const panelCentre = new THREE.Vector3(spec.centreX, spec.centreY, spec.z);
  const triangles: LampTriangle[] = [];
  for (let i = 0; i < outline.length; i += 1) {
    const p1 = outline[i]!;
    const p2 = outline[(i + 1) % outline.length]!;
    const a = new THREE.Vector3(spec.centreX + p1[0], spec.centreY + p1[1], spec.z);
    const b = new THREE.Vector3(spec.centreX + p2[0], spec.centreY + p2[1], spec.z);
    const centroid = new THREE.Vector3().add(panelCentre).add(a).add(b).multiplyScalar(1 / 3);
    triangles.push({
      kind,
      corners: [panelCentre.clone(), a, b],
      uv: [0, 0],
      centre: centroid,
      normal: normal.clone(),
      end: 'rear',
      side,
      depth: Math.abs(spec.z),
      woundInward: false,
    });
  }
  return triangles;
}

/**
 * Two small, symmetric, rounded lamp panels derived from the car box and the
 * OTHER lamp's intact cluster pair.
 *
 * Placed just below/above the reference lamp (brake above reverse), at the
 * same rear plane, clamped inside the body box - never floating outside.
 */
function buildFallbackPair(
  kind: LampKind,
  referenceClusters: readonly LampCluster[],
  carBox: THREE.Box3,
  forward: THREE.Vector3,
): LampTriangle[] {
  const fwd = forward.clone().normalize();
  const carSize = carBox.getSize(new THREE.Vector3());
  const reference = referenceClusters[0];

  // Keep a natural lamp aspect (wide but not a hairline strip).
  const rawHeight = Math.min(
    carSize.y * LAMP_FALLBACK_HEIGHT_RATIO,
    Math.max(reference ? reference.size.y * 0.55 : 0, carSize.y * 0.038),
  );
  const rawWidth = Math.min(
    carSize.x * LAMP_FALLBACK_WIDTH_RATIO,
    Math.max(reference ? reference.size.x * 1.3 : 0, carSize.x * 0.075),
  );
  const height = Math.min(carSize.y * LAMP_FALLBACK_HEIGHT_RATIO, Math.max(rawHeight, rawWidth / 3.2));
  const width = rawWidth;
  const refX = reference ? Math.abs(reference.centre.x) : carSize.x * 0.32;
  const refY = reference ? reference.centre.y : carBox.min.y + carSize.y * 0.32;
  // Reference lamp's rear plane; fall back to the box's own rear-most plane.
  const rearAlong = (() => {
    let min = Infinity;
    for (const x of [carBox.min.x, carBox.max.x]) {
      for (const y of [carBox.min.y, carBox.max.y]) {
        for (const z of [carBox.min.z, carBox.max.z]) {
          min = Math.min(min, new THREE.Vector3(x, y, z).dot(fwd));
        }
      }
    }
    return min;
  })();
  // `centre.z` is used directly because the panels are axis-aligned to the
  // rear face in model space; for raw models the rear plane is -Z.
  const z = reference ? reference.centre.z : Math.abs(fwd.z) > 0.9 ? rearAlong : carBox.min.z;

  const gap = height * 0.75;
  const sign = kind === 'red' ? 1 : -1;
  let centreY = refY + sign * (reference ? reference.size.y / 2 + gap : 0);
  const margin = height * 0.6;
  centreY = Math.min(carBox.max.y - margin, Math.max(carBox.min.y + margin, centreY));

  const normal = fwd.clone().negate();
  const out: LampTriangle[] = [];
  for (const side of ['left', 'right'] as const) {
    const lateralSign = side === 'left' ? 1 : -1;
    out.push(
      ...roundedPanelTriangles(
        { centreX: refX * lateralSign, centreY, z, width, height, radius: height * 0.45 },
        kind,
        side,
        normal,
      ),
    );
  }
  return out;
}

export interface OverlayLampDebug {
  rearFaceArea: number;
  brakeArea: number;
  reverseArea: number;
  brakeLeftArea: number;
  brakeRightArea: number;
  reverseLeftArea: number;
  reverseRightArea: number;
  brakeFallback: boolean;
  reverseFallback: boolean;
}

export interface OverlayLampSelection {
  brake: LampTriangle[];
  reverse: LampTriangle[];
  debug: OverlayLampDebug;
}

/**
 * Slides every overlay triangle onto the car's rear-most plane along `forward`.
 *
 * Several models bury their tail lamps 0.1-0.25 units behind the outer shell
 * (FREE_TRUCK_01's whole rear), so a lamp-shaped overlay built at the authored
 * depth is hidden by the body. Snapping to the rear plane keeps the authored
 * X/Y shape and guarantees the lamp is visible and flush with the surface.
 */
function snapOverlayToRearPlane(
  triangles: readonly LampTriangle[],
  carBox: THREE.Box3,
  forward: THREE.Vector3,
): LampTriangle[] {
  if (triangles.length === 0) return [];
  const fwd = forward.clone().normalize();
  let minAlong = Infinity;
  for (const x of [carBox.min.x, carBox.max.x]) {
    for (const y of [carBox.min.y, carBox.max.y]) {
      for (const z of [carBox.min.z, carBox.max.z]) {
        minAlong = Math.min(minAlong, new THREE.Vector3(x, y, z).dot(fwd));
      }
    }
  }
  const push = 0.012; // sit a hair proud of the shell (no z-fighting)
  return triangles.map((triangle) => {
    const shift = minAlong - triangle.centre.dot(fwd) + push;
    const offset = fwd.clone().multiplyScalar(shift);
    return {
      ...triangle,
      corners: triangle.corners.map((corner) => corner.clone().add(offset)) as [
        THREE.Vector3,
        THREE.Vector3,
        THREE.Vector3,
      ],
      centre: triangle.centre.clone().add(offset),
      normal: fwd.clone().negate(),
      depth: Math.abs(minAlong),
    };
  });
}

function sideArea(triangles: readonly LampTriangle[], side: 'left' | 'right'): number {
  let total = 0;
  for (const triangle of triangles) {
    const lateral = (triangle.corners[0].x + triangle.corners[1].x + triangle.corners[2].x) / 3;
    if ((lateral >= 0 ? 'left' : 'right') === side) total += triangleArea(triangle);
  }
  return total;
}

/**
 * Chooses the brake (red) and reverse (white) overlay triangles.
 *
 * 1. Clusters the lamp triangles, keeps only small / near-tail clusters and
 *    requires a mirrored partner (so body panels and centred third-brake
 *    lights are excluded).
 * 2. Mirrors the reference side to the other side: both lamps are the same
 *    size and shape by construction.
 * 3. Falls back to small rounded panels (derived from the car box and the
 *    other lamp's position) when no valid pair exists.
 */
export function selectOverlayLamps(
  lampTriangles: readonly LampTriangle[],
  carBox: THREE.Box3,
  forward: THREE.Vector3,
): OverlayLampSelection {
  const fwd = forward.clone().normalize();
  const carSize = carBox.getSize(new THREE.Vector3());
  const clusters = acceptLampClusters(clusterLampTriangles(lampTriangles, fwd), carBox, fwd);
  const rear = clusters.filter((cluster) => cluster.end === 'rear');
  const tolLat = carSize.x * 0.28;
  const tolY = carSize.y * 0.25;
  const tolAlong = Math.abs(carSize.dot(fwd)) * 0.05;

  const pairedByKind = (kind: LampKind): LampCluster[] =>
    pairedClusters(
      rear.filter((cluster) => cluster.kind === kind),
      tolLat,
      tolY,
      tolAlong,
    );

  const buildFor = (kind: LampKind, otherKind: LampKind): { triangles: LampTriangle[]; fallback: boolean } => {
    const paired = pairedByKind(kind);
    if (paired.length > 0) {
      const axisArea = (side: 'left' | 'right'): number =>
        paired.filter((cluster) => cluster.side === side).reduce((sum, cluster) => sum + cluster.area, 0);
      const referenceSide: 'left' | 'right' = axisArea('left') >= axisArea('right') ? 'left' : 'right';
      const reference = dedupeClusters(paired.filter((cluster) => cluster.side === referenceSide));
      const triangles: LampTriangle[] = [];
      for (const cluster of reference) {
        for (const triangle of cluster.triangles) triangles.push(triangle);
        for (const triangle of cluster.triangles) triangles.push(mirrorTriangle(triangle));
      }
      return { triangles, fallback: false };
    }
    const otherPaired = dedupeClusters(pairedByKind(otherKind));
    return { triangles: buildFallbackPair(kind, otherPaired, carBox, fwd), fallback: true };
  };

  const brake = buildFor('red', 'white');
  const reverse = buildFor('white', 'red');
  const rearFaceArea = carSize.x * carSize.y;
  // Snap both overlays onto the (visible) rear plane of the shell.
  const brakeTriangles = snapOverlayToRearPlane(brake.triangles, carBox, fwd);
  const reverseTriangles = snapOverlayToRearPlane(reverse.triangles, carBox, fwd);
  return {
    brake: brakeTriangles,
    reverse: reverseTriangles,
    debug: {
      rearFaceArea,
      brakeArea: areaOfTriangles(brakeTriangles),
      reverseArea: areaOfTriangles(reverseTriangles),
      brakeLeftArea: sideArea(brakeTriangles, 'left'),
      brakeRightArea: sideArea(brakeTriangles, 'right'),
      reverseLeftArea: sideArea(reverseTriangles, 'left'),
      reverseRightArea: sideArea(reverseTriangles, 'right'),
      brakeFallback: brake.fallback,
      reverseFallback: reverse.fallback,
    },
  };
}

/** Reflects a world-space triangle across the X = 0 plane (lateral mirror). */
function mirrorTriangle(triangle: LampTriangle): LampTriangle {
  const corners = triangle.corners.map((corner) => new THREE.Vector3(-corner.x, corner.y, corner.z)) as [
    THREE.Vector3,
    THREE.Vector3,
    THREE.Vector3,
  ];
  // Reflecting flips handedness: swap two corners so the face stays front-side.
  const swapped: [THREE.Vector3, THREE.Vector3, THREE.Vector3] = [corners[0], corners[2], corners[1]];
  return {
    kind: triangle.kind,
    corners: swapped,
    uv: triangle.uv,
    centre: new THREE.Vector3(-triangle.centre.x, triangle.centre.y, triangle.centre.z),
    normal: new THREE.Vector3(-triangle.normal.x, triangle.normal.y, triangle.normal.z),
    end: triangle.end,
    side: triangle.side === 'left' ? 'right' : 'left',
    depth: triangle.depth,
    // Reflecting swaps the winding, so the copied face points the other way.
    woundInward: !triangle.woundInward,
  };
}

/**
 * Repairs modelled lamp asymmetry.
 *
 * For every (kind, end) group the two sides are compared by surface depth
 * (distance from the car centre along the forward axis). The side that sits
 * proud is the reference. A side that is absent, or recessed by more than
 * `DEPTH_EPSILON`, receives mirrored copies of the reference triangles at the
 * reference's depth, so both lamps are visible, the same size and the same
 * height. Returns the resulting symmetric triangle set for the overlay pass.
 */
export function repairLampSymmetry(
  scene: THREE.Object3D,
  palette: PaletteSampler,
  forward: THREE.Vector3 = new THREE.Vector3(1, 0, 0),
): LampSymmetryReport {
  const triangles = collectLampTriangles(scene, palette, forward).filter(
    (triangle) => triangle.end !== 'side',
  );
  const details: string[] = [];
  let repairedGroups = 0;
  let addedTriangles = 0;

  const groups = new Map<string, LampTriangle[]>();
  for (const triangle of triangles) {
    const key = `${triangle.kind}|${triangle.end}`;
    const list = groups.get(key) ?? [];
    list.push(triangle);
    groups.set(key, list);
  }

  const finalTriangles: LampTriangle[] = [...triangles];
  const drawnMirrors: LampTriangle[] = [];
  const repairedCorners: string[] = [];

  for (const [key, list] of groups) {
    const [kind, end] = key.split('|') as [LampKind, 'front' | 'rear'];
    const sides: Record<'left' | 'right', LampTriangle[]> = { left: [], right: [] };
    for (const triangle of list) sides[triangle.side].push(triangle);
    const depthOf = (group: LampTriangle[]): number => {
      if (group.length === 0) return -Infinity;
      // MEDIAN depth: a few stray triangles at the surface must not mask a lamp
      // whose body is buried inside the shell.
      const sorted = group.map((t) => t.depth).sort((a, b) => a - b);
      return sorted[Math.floor(sorted.length / 2)]!;
    };

    // The reference is the side that actually shows a lamp: more triangles
    // first (a full lamp vs a fragment), then the prouder surface.
    const score = (group: LampTriangle[]): number =>
      group.length === 0 ? -Infinity : group.length * 10 + depthOf(group);
    const reference: 'left' | 'right' = score(sides.left) >= score(sides.right) ? 'left' : 'right';
    const target: 'left' | 'right' = reference === 'left' ? 'right' : 'left';

    const boundsOf = (group: LampTriangle[]): { h: number; len: number; w: number } | null => {
      if (group.length === 0) return null;
      let minL = Infinity;
      let maxL = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let minW = Infinity;
      let maxW = -Infinity;
      for (const triangle of group) {
        for (const corner of triangle.corners) {
          const lateral = Math.abs(corner.x); // lateral is X in raw model space
          const along = Math.abs(corner.z);
          minL = Math.min(minL, along);
          maxL = Math.max(maxL, along);
          minW = Math.min(minW, lateral);
          maxW = Math.max(maxW, lateral);
          minY = Math.min(minY, corner.y);
          maxY = Math.max(maxY, corner.y);
        }
      }
      return { h: maxY - minY, len: maxL - minL, w: maxW - minW };
    };

    const refBounds = boundsOf(sides[reference]);
    const targetBounds = boundsOf(sides[target]);
    if (!refBounds) continue;

    // Already symmetric? Same size, same height, comparable triangle count.
    if (targetBounds) {
      const heightDelta = Math.abs(refBounds.h - targetBounds.h);
      const lengthDelta = Math.abs(refBounds.len - targetBounds.len);
      const widthDelta = Math.abs(refBounds.w - targetBounds.w);
      const ratio = sides[reference].length / Math.max(1, sides[target].length);
      if (heightDelta <= 0.06 && lengthDelta <= 0.12 && widthDelta <= 0.06 && ratio <= 1.35 && ratio >= 1 / 1.35) {
        continue;
      }
    }

    const reason = !targetBounds
      ? 'missing'
      : `asymmetric (L=${sides.left.length} R=${sides.right.length})`;
    details.push(`${end}-${kind}: ${target} ${reason} -> mirrored from ${reference}`);

    // Replace the deficient side with an exact mirror of the reference, so the
    // two lamps match in size AND height (a fragment or buried half never can).
    if (sides[target].length > 0) {
      const replaced = new Set(sides[target]);
      for (let i = finalTriangles.length - 1; i >= 0; i -= 1) {
        if (replaced.has(finalTriangles[i]!)) finalTriangles.splice(i, 1);
      }
    }
    const mirrored: LampTriangle[] = sides[reference].map((triangle) => mirrorTriangle(triangle));
    finalTriangles.push(...mirrored);
    drawnMirrors.push(...mirrored);
    repairedCorners.push(`${end}-${kind}-${target}`);
    addedTriangles += mirrored.length;
    repairedGroups += 1;
  }

  return {
    repairedGroups,
    addedTriangles,
    details,
    triangles: finalTriangles,
    mirrored: drawnMirrors,
    repairedCorners,
  };
}

/** Builds a geometry from world-space triangles, pushed along their normals. */
function triangleGeometry(
  triangles: readonly LampTriangle[],
  offset: number,
  scale = 1,
): THREE.BufferGeometry {
  const positions = new Float32Array(triangles.length * 9);
  for (let t = 0; t < triangles.length; t += 1) {
    const triangle = triangles[t]!;
    for (const [k, corner] of triangle.corners.entries()) {
      positions.set(
        [
          corner.x + triangle.normal.x * offset,
          corner.y + triangle.normal.y * offset,
          corner.z + triangle.normal.z * offset,
        ],
        (t * 3 + k) * 3,
      );
    }
    void scale;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Per-corner lamp counts of a triangle set (verification table). */
export function countCorners(
  triangles: readonly LampTriangle[],
): Record<string, Record<LampKind, number>> {
  const corners: Record<string, Record<LampKind, number>> = {};
  for (const triangle of triangles) {
    if (triangle.end === 'side') continue;
    const key = `${triangle.end}-${triangle.side}`;
    corners[key] ??= { white: 0, red: 0, amber: 0 };
    corners[key]![triangle.kind] += 1;
  }
  return corners;
}

/** Shared unlit lamp materials (created once per session, disposed with it). */
interface OverlayMaterials {
  brake: THREE.MeshBasicMaterial;
  reverse: THREE.MeshBasicMaterial;
  glow: THREE.MeshBasicMaterial;
  panelWhite: THREE.MeshStandardMaterial;
  panelRed: THREE.MeshStandardMaterial;
  panelAmber: THREE.MeshStandardMaterial;
}
let overlayMaterials: OverlayMaterials | null = null;

/** Bright lamp materials shared by every car. */
export function getOverlayMaterials(): OverlayMaterials {
  if (!overlayMaterials) {
    const brake = new THREE.MeshBasicMaterial({
      color: 0xff2a1a,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });
    brake.name = 'road-car-brake-lamp';
    const reverse = new THREE.MeshBasicMaterial({
      color: 0xfff4d6,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });
    reverse.name = 'road-car-reverse-lamp';
    const glow = new THREE.MeshBasicMaterial({
      color: 0xff3b2a,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    glow.name = 'road-car-brake-glow';
    overlayMaterials = {
      brake,
      reverse,
      glow,
      panelWhite: lampPanelMaterial('white'),
      panelRed: lampPanelMaterial('red'),
      panelAmber: lampPanelMaterial('amber'),
    };
  }
  return overlayMaterials;
}

/** Releases the shared lamp materials (level dispose). */
export function disposeOverlayMaterials(): void {
  if (!overlayMaterials) return;
  overlayMaterials.brake.dispose();
  overlayMaterials.reverse.dispose();
  overlayMaterials.glow.dispose();
  overlayMaterials.panelWhite.dispose();
  overlayMaterials.panelRed.dispose();
  overlayMaterials.panelAmber.dispose();
  overlayMaterials = null;
}

export interface LampOverlayOptions {
  /** Extra scale for the additive glow pass (1 = no glow). */
  glowScale?: number;
}

/**
 * Brake / reverse overlay built from the model's OWN tail lamp triangles.
 *
 * Triangles are pushed `offset` units along their surface normal so they sit a
 * hair above the body (no z-fighting) and rendered unlit - the glowing shape is
 * exactly the lamp's shape, never a box.
 */
export function buildLampOverlay(
  triangles: readonly LampTriangle[],
  kind: LampKind,
  meshName: string,
  material: THREE.MeshBasicMaterial,
  options: LampOverlayOptions = {},
): THREE.Group | null {
  const list = triangles.filter((triangle) => triangle.kind === kind && triangle.end === 'rear');
  if (list.length === 0) return null;
  const offset = 0.014;
  const glowScale = options.glowScale ?? 1;

  const group = new THREE.Group();
  group.name = meshName;

  const overlay = new THREE.Mesh(triangleGeometry(list, offset), material);
  overlay.name = `${meshName}:lamp`;
  overlay.renderOrder = 2;
  overlay.visible = false;
  group.add(overlay);

  if (glowScale > 1) {
    // Expand each triangle around its own centre for a soft halo, but only a
    // little: the halo must stay inside the car's silhouette (no wings).
    const expanded = list.map((triangle) => ({
      ...triangle,
      corners: triangle.corners.map((corner) =>
        corner.clone().sub(triangle.centre).multiplyScalar(glowScale).add(triangle.centre),
      ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3],
    }));
    const glow = new THREE.Mesh(triangleGeometry(expanded, offset * 1.8), getOverlayMaterials().glow);
    glow.name = `${meshName}-glow:lamp`;
    glow.renderOrder = 1;
    glow.visible = false;
    group.add(glow);
  }
  return group;
}
