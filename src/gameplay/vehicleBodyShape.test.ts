import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VEHICLE_BODY_SHAPE,
  VEHICLE_BODY_SHAPES,
  vehicleBodyShape,
} from './collisionRules';
import { getChamferedCorners } from '../content/roads/geometry2d';
import { ROAD_CAR_MODELS } from '../rendering/RoadCarFactory';

/**
 * Visible-body measurement + anti-ghost contract, straight from the GLBs.
 *
 * For every car model this suite reconstructs the exact normalisation
 * `RoadCarFactory` applies (axle yaw -> rotated bounds -> scale to the shared
 * 78x38 footprint) and computes the convex hull of the BODY vertices (wheel
 * meshes excluded). It then proves:
 *
 *  1. the game's collider (chamfered rectangle, see `VEHICLE_BODY_SHAPES`)
 *     sits INSIDE that hull for every model -> a crash can never happen while
 *     the visible bodies still have a gap (the reported "Araçla çarptın!"
 *     ghost bug);
 *  2. the body is centred on the mesh pivot (no origin/scale drift);
 *  3. the collider keeps the real bumper distance (halfLength close to the
 *     measured body half-length) so barrier contacts stay accurate.
 */

const MODEL_FILES: Readonly<Record<string, string>> = {
  compact: 'public/assets/models/cars/FREE_CAR_01.glb',
  pickup: 'public/assets/models/cars/FREE_PICKUP_TARP_01.glb',
  sport: 'public/assets/models/cars/SPORT_CAR_01.glb',
  suv2: 'public/assets/models/props/SUV_CAR_01.glb',
  suv4: 'public/assets/models/cars/SUV_4DOOR_01.glb',
  truck: 'public/assets/models/cars/FREE_TRUCK_01.glb',
};

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Minimal glTF binary (GLB) reader: node transforms + POSITION accessors. */
function parseGLB(path: string): {
  meshes: Array<{ name: string; points: Vec3[] }>;
} {
  const buf = readFileSync(path);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
    scenes: Array<{ nodes: number[] }>;
    scene?: number;
    nodes: Array<glTFNode>;
    meshes: Array<{ name?: string; primitives: Array<{ attributes: { POSITION: number } }> }>;
    accessors: Array<{ bufferView: number; byteOffset?: number; count: number }>;
    bufferViews: Array<{ byteOffset?: number; byteLength: number }>;
  };
  const binHeader = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binHeader);
  const bin = buf.subarray(binHeader + 8, binHeader + 8 + binLen);

  const meshes: Array<{ name: string; points: Vec3[] }> = [];
  const visit = (nodeIndex: number, parent: number[]): void => {
    const node = json.nodes[nodeIndex];
    if (!node) return;
    const local = nodeMatrix(node);
    const world = multiply(parent, local);
    if (node.mesh !== undefined) {
      const mesh = json.meshes[node.mesh];
      if (!mesh) return;
      const name = (node.name ?? mesh.name ?? '').toLowerCase().replace(/[\s_]+/g, '_');
      for (const prim of mesh.primitives) {
        const accessor = json.accessors[prim.attributes.POSITION];
        const view = accessor ? json.bufferViews[accessor.bufferView] : undefined;
        if (!accessor || !view) continue;
        const base = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
        const points: Vec3[] = [];
        for (let i = 0; i < accessor.count; i += 1) {
          const o = base + i * 12;
          const px = bin.readFloatLE(o);
          const py = bin.readFloatLE(o + 4);
          const pz = bin.readFloatLE(o + 8);
          points.push({
            x: world[0]! * px + world[4]! * py + world[8]! * pz + world[12]!,
            y: world[1]! * px + world[5]! * py + world[9]! * pz + world[13]!,
            z: world[2]! * px + world[6]! * py + world[10]! * pz + world[14]!,
          });
        }
        meshes.push({ name, points });
      }
    }
    for (const child of node.children ?? []) visit(child, world);
  };
  const scene = json.scenes[json.scene ?? 0];
  for (const root of scene?.nodes ?? []) visit(root, IDENTITY);
  return { meshes };
}

interface glTFNode {
  name?: string;
  mesh?: number;
  children?: number[];
  matrix?: number[];
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Column-major 4x4 local matrix from TRS or a baked `matrix`. */
function nodeMatrix(node: glTFNode): number[] {
  if (node.matrix) return node.matrix;
  const t = node.translation ?? [0, 0, 0];
  const q = node.rotation ?? [0, 0, 0, 1];
  const s = node.scale ?? [1, 1, 1];
  const [x, y, z, w] = q;
  const m = [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w),
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w),
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y),
  ];
  return [
    m[0]! * s[0]!, m[1]! * s[0]!, m[2]! * s[0]!, 0,
    m[3]! * s[1]!, m[4]! * s[1]!, m[5]! * s[1]!, 0,
    m[6]! * s[2]!, m[7]! * s[2]!, m[8]! * s[2]!, 0,
    t[0]!, t[1]!, t[2]!, 1,
  ];
}

function multiply(a: number[], b: number[]): number[] {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) sum += a[k * 4 + r]! * b[c * 4 + k]!;
      out[c * 4 + r] = sum;
    }
  }
  return out;
}

type Pt = [number, number];

function convexHull(points: Pt[]): Pt[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Pt[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Pt[] = [];
  for (let i = pts.length - 1; i >= 0; i -= 1) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

function insideHull(hull: Pt[], p: Pt): boolean {
  for (let i = 0; i < hull.length; i += 1) {
    const a = hull[i]!;
    const b = hull[(i + 1) % hull.length]!;
    if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) < -1e-9) return false;
  }
  return true;
}

interface Measurement {
  hull: Pt[];
  bodyLength: number;
  bodyWidth: number;
  centerOffset: Pt;
}

/** Body hull in normalised 2D units (the same space the collider lives in). */
function measureBody(file: string): Measurement {
  const { meshes } = parseGLB(file);
  const isWheel = (name: string) => /wheel|tire|tyre/.test(name);
  const wheels = meshes.filter((m) => isWheel(m.name));
  const bodies = meshes.filter((m) => !isWheel(m.name));
  expect(bodies.length, 'body meshes').toBeGreaterThan(0);

  // Axle yaw, exactly like RoadCarFactory.computeYaw (first matching mesh).
  const axle = (names: string[]): Pt | null => {
    for (const w of wheels) {
      if (names.some((n) => w.name.includes(n))) {
        return [
          w.points.reduce((s, p) => s + p.x, 0) / w.points.length,
          w.points.reduce((s, p) => s + p.z, 0) / w.points.length,
        ];
      }
    }
    return null;
  };
  const front = axle(['wheel_fl', 'wheel_fr']);
  const rear = axle(['wheel_bl', 'wheel_br', 'wheel_rl', 'wheel_rr']);
  const yaw = front && rear ? Math.atan2(front[1] - rear[1], front[0] - rear[0]) : 0;

  // Rotated bounds of the FULL model (wheels included) -> factory normalisation.
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const mesh of meshes) {
    for (const p of mesh.points) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    }
  }
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  let rMinX = Infinity;
  let rMaxX = -Infinity;
  let rMinZ = Infinity;
  let rMaxZ = -Infinity;
  for (const [x, z] of [[minX, minZ], [minX, maxZ], [maxX, minZ], [maxX, maxZ]] as Array<Pt2>) {
    const rx = x * cos + z * sin;
    const rz = -x * sin + z * cos;
    rMinX = Math.min(rMinX, rx); rMaxX = Math.max(rMaxX, rx);
    rMinZ = Math.min(rMinZ, rz); rMaxZ = Math.max(rMaxZ, rz);
  }
  const sizeX = rMaxX - rMinX;
  const sizeZ = rMaxZ - rMinZ;
  const centerX = (rMinX + rMaxX) / 2;
  const centerZ = (rMinZ + rMaxZ) / 2;

  const norm = (p: Vec3): Pt => {
    const rx = p.x * cos + p.z * sin;
    const rz = -p.x * sin + p.z * cos;
    return [(rx - centerX) * (78 / sizeX), (rz - centerZ) * (38 / sizeZ)];
  };

  const bodyPts = bodies.flatMap((m) => m.points.map(norm));
  const hull = convexHull(bodyPts);
  let bMinX = Infinity;
  let bMaxX = -Infinity;
  let bMinZ = Infinity;
  let bMaxZ = -Infinity;
  for (const [x, z] of bodyPts) {
    bMinX = Math.min(bMinX, x); bMaxX = Math.max(bMaxX, x);
    bMinZ = Math.min(bMinZ, z); bMaxZ = Math.max(bMaxZ, z);
  }
  return {
    hull,
    bodyLength: bMaxX - bMinX,
    bodyWidth: bMaxZ - bMinZ,
    centerOffset: [(bMinX + bMaxX) / 2, (bMinZ + bMaxZ) / 2],
  };
}

type Pt2 = [number, number];

describe('vehicle body shape (measured from the GLBs)', () => {
  const table: string[] = [];

  for (const model of ROAD_CAR_MODELS) {
    const file = MODEL_FILES[model];
    if (!file) continue;

    it(`${model}: collider sits inside the visible body hull (no ghost corners)`, () => {
      const m = measureBody(file);
      const shape = vehicleBodyShape(model);
      const corners = getChamferedCorners(0, 0, shape.halfLength * 2, shape.halfWidth * 2, 0, shape.chamfer);
      const outside = corners.filter((c) => !insideHull(m.hull, [c.x, c.y]));
      expect(
        outside,
        `${model}: collider corners outside the visible body: ${outside.map((c) => `(${c.x},${c.y})`).join(' ')}`,
      ).toEqual([]);
      table.push(
        `${model.padEnd(8)} body=${m.bodyLength.toFixed(1)}x${m.bodyWidth.toFixed(1)} ` +
        `center=(${m.centerOffset[0]!.toFixed(1)},${m.centerOffset[1]!.toFixed(1)}) ` +
        `collider=${shape.halfLength * 2}x${shape.halfWidth * 2}+c${shape.chamfer}`,
      );
    });

    it(`${model}: body is centred on the mesh pivot (no origin/scale drift)`, () => {
      const m = measureBody(file);
      expect(Math.abs(m.centerOffset[0]!), 'x offset').toBeLessThanOrEqual(2);
      expect(Math.abs(m.centerOffset[1]!), 'z offset').toBeLessThanOrEqual(1);
    });

    it(`${model}: collider keeps the real bumper distance`, () => {
      const m = measureBody(file);
      const shape = vehicleBodyShape(model);
      // Longest symmetric half-length the (possibly offset) body allows.
      const symmetricHalf = m.bodyLength / 2 - Math.abs(m.centerOffset[0]!);
      // The collider nose may sit at most 1.5 units inside the visible body
      // end (suv2's body is slightly offset from the pivot).
      expect(shape.halfLength, 'halfLength vs body').toBeGreaterThanOrEqual(symmetricHalf - 1.5);
      // ...and never beyond the visible body.
      expect(shape.halfLength).toBeLessThanOrEqual(symmetricHalf + 0.5);
    });
  }

  it('every model has a measured profile', () => {
    for (const model of ROAD_CAR_MODELS) {
      expect(MODEL_FILES[model], `${model} GLB in the measurement set`).toBeDefined();
      expect(VEHICLE_BODY_SHAPES[model], `${model} profile`).toBeDefined();
    }
  });

  it('the fallback shape fits inside every measured body', () => {
    const d = DEFAULT_VEHICLE_BODY_SHAPE;
    for (const model of ROAD_CAR_MODELS) {
      const file = MODEL_FILES[model];
      if (!file) continue;
      const m = measureBody(file);
      const corners = getChamferedCorners(0, 0, d.halfLength * 2, d.halfWidth * 2, 0, d.chamfer);
      expect(corners.filter((c) => !insideHull(m.hull, [c.x, c.y])), model).toEqual([]);
    }
  });

  it('prints the measurement table', () => {
    // eslint-disable-next-line no-console
    console.info(`\n[vehicle body shapes]\n${table.join('\n')}`);
    expect(table.length).toBe(ROAD_CAR_MODELS.length);
  });
});
