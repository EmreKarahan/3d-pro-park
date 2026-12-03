import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { RoadGameplay } from './RoadGameplay';
import type { RoadLevel } from '../content/roads/levels';
import { vehicleBodyShape, type VehicleBodyShape } from './collisionRules';
import { getChamferedCorners, getCorners, getOBBOverlapDepth, type Vec2 } from '../content/roads/geometry2d';
import { polygonDistance } from '../content/roads/planner';
import { circlePolygonPenetration } from '../content/roads/geometry2d';
import { ROAD_CAR_MODELS } from '../rendering/RoadCarFactory';
import type { GameInputState } from '../input/types';

/**
 * SECTION A of the collision verification task: the full crash matrix at the
 * physics layer.
 *
 * Rule under test (collisionRules.ts): ANY overlap of the chamfered body
 * colliders is a crash — in every gear, at every speed, at every angle — and a
 * pose whose collider gap is >= 0.5 units must NEVER crash.
 *
 * Three sub-matrices:
 *
 *  1. CONTACT matrix (kinematic creep): the player is placed with its collider
 *     0.6 units clear of the object and creeps toward it in 0.05-unit steps
 *     (far below the smallest chamfer) until the colliders overlap. Any
 *     overlap must crash. Pose parameters: approach angle (0/45/90/135/180
 *     degrees between heading and the approach ray) x contact feature
 *     (front/rear/side/corner of the player body) x object orientation.
 *
 *  2. DRIVE matrix (real physics): the player starts 2 units clear and drives
 *     in at the scenario speed using the game's own integrator (incl. the
 *     anti-tunnelling sub-steps), in gear D or R. A crash must fire at every
 *     speed {0.02, 0.2, 0.6, 1.55} and the detection penetration must stay
 *     small (<= 0.6, i.e. the body never tunneled deep into the object).
 *
 *  3. GAP matrix: the player is placed with EXACTLY 0.5 units of collider gap
 *     and held stationary + slid tangentially. No crash may fire.
 *
 * Speeds are 2D units per fixed step (the physics unit: maxSpeed = 1.55).
 * Gears are labels in the contact/gap matrices (a static pose has no speed)
 * and real drive directions in the drive matrix.
 */

const FRICTION = 0.022;
const GRACE_BURN = 32; // > GRACE_STEPS so detection is live from the first creep step
const SPEEDS = [0.02, 0.2, 0.6, 1.55] as const;

type ObjectKind = 'frameWall' | 'thinBarrier' | 'parked' | 'mover' | 'cone';

interface ObjectSpec {
  kind: ObjectKind;
  /** Car model for parked/mover objects. */
  model?: string;
  /** Orientation of the object body (radians). */
  angle: number;
  label: string;
}

const OBJECT_CENTER = { x: 600, y: 300 };

function objectSpecs(): ObjectSpec[] {
  const specs: ObjectSpec[] = [
    { kind: 'frameWall', angle: 0, label: 'frameWall(30x400)' },
    { kind: 'thinBarrier', angle: 0, label: 'thinBarrier(25x200)' },
    { kind: 'cone', angle: 0, label: 'cone(r10)' },
  ];
  for (const model of ROAD_CAR_MODELS) {
    specs.push({ kind: 'parked', model, angle: 0, label: `parked:${model}@0` });
    specs.push({ kind: 'parked', model, angle: Math.PI / 2, label: `parked:${model}@90` });
    specs.push({ kind: 'mover', model, angle: 0, label: `mover:${model}@0` });
  }
  return specs;
}

function buildLevel(spec: ObjectSpec): RoadLevel {
  const level: RoadLevel = {
    nameKey: 'level.1.name',
    parTime: 120,
    start: { x: 200, y: 100, angle: 0 },
    target: { x: 1100, y: 80, angle: 0, w: 60, h: 40, tolD: 5, tolA: 0.1 },
    walls: [
      { x: 0, y: 0, w: 1200, h: 30 },
      { x: 0, y: 620, w: 1200, h: 30 },
      { x: 0, y: 0, w: 30, h: 650 },
      { x: 1170, y: 0, w: 30, h: 650 },
    ],
    parkedCars: [],
    cones: [],
    movers: [],
  };
  const c = OBJECT_CENTER;
  if (spec.kind === 'frameWall') level.walls.push({ x: c.x - 15, y: c.y - 200, w: 30, h: 400 });
  if (spec.kind === 'thinBarrier') level.walls.push({ x: c.x - 12.5, y: c.y - 100, w: 25, h: 200 });
  if (spec.kind === 'cone') level.cones.push({ x: c.x, y: c.y, r: 10 });
  if (spec.kind === 'parked') {
    level.parkedCars.push({ x: c.x, y: c.y, w: 78, h: 38, angle: spec.angle, model: spec.model });
  }
  if (spec.kind === 'mover') {
    level.movers.push({
      x: c.x, y: c.y, w: 78, h: 38, angle: spec.angle, model: spec.model,
      vx: 0, vy: 0, minX: c.x - 1, maxX: c.x + 1, minY: c.y - 1, maxY: c.y + 1,
    });
  }
  return level;
}

/** Collider polygon of the object under test. */
function objectPolygon(spec: ObjectSpec): Vec2[] {
  const c = OBJECT_CENTER;
  if (spec.kind === 'frameWall') return getCorners(c.x, c.y, 30, 400, 0);
  if (spec.kind === 'thinBarrier') return getCorners(c.x, c.y, 25, 200, 0);
  if (spec.kind === 'cone') return getCorners(c.x, c.y, 20, 20, 0); // 2r square (approximation)
  const shape = vehicleBodyShape(spec.model);
  return getChamferedCorners(c.x, c.y, shape.halfLength * 2, shape.halfWidth * 2, spec.angle, shape.chamfer);
}

function playerPolygon(shape: VehicleBodyShape, x: number, y: number, angle: number): Vec2[] {
  return getChamferedCorners(x, y, shape.halfLength * 2, shape.halfWidth * 2, angle, shape.chamfer);
}

/**
 * Signed separation between the player collider and the object.
 * Negative = overlap depth; positive = gap. Circle objects use the exact
 * circle-vs-polygon distance.
 */
function signedGap(spec: ObjectSpec, shape: VehicleBodyShape, x: number, y: number, angle: number): number {
  if (spec.kind === 'cone') {
    const c = OBJECT_CENTER;
    const penetration = circlePolygonPenetration(
      { x: c.x, y: c.y, r: 10 },
      playerPolygon(shape, x, y, angle),
    );
    // Circle centre inside the polygon returns r + dist (deep overlap).
    return -penetration;
  }
  const a = playerPolygon(shape, x, y, angle);
  const b = objectPolygon(spec);
  const depth = getOBBOverlapDepth(a, b);
  if (depth > 0) return -depth;
  return polygonDistance(a, b);
}

/**
 * Places the player so that the named body feature sits along the approach
 * ray (from the left, +x travel) and the WHOLE collider has exactly `gap`
 * units of separation from the object (negative gap = overlap depth).
 */
function placeAtGap(
  spec: ObjectSpec,
  shape: VehicleBodyShape,
  heading: number,
  gap: number,
  feature: Vec2,
): { x: number; y: number } {
  let lo = 0;
  let hi = 280;
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  for (let i = 0; i < 42; i += 1) {
    const t = (lo + hi) / 2;
    const fx = OBJECT_CENTER.x - t;
    const fy = OBJECT_CENTER.y;
    const px = fx - (cos * feature.x - sin * feature.y);
    const py = fy - (sin * feature.x + cos * feature.y);
    const d = signedGap(spec, shape, px, py, heading);
    if (d < gap) lo = t;
    else hi = t;
  }
  const t = (lo + hi) / 2;
  const fx = OBJECT_CENTER.x - t;
  const fy = OBJECT_CENTER.y;
  return {
    x: fx - (cos * feature.x - sin * feature.y),
    y: fy - (sin * feature.x + cos * feature.y),
  };
}

function mesh(): THREE.Object3D {
  return {
    position: { set() {} },
    rotation: { y: 0 },
    userData: {} as Record<string, unknown>,
  } as unknown as THREE.Object3D;
}

function input(partial: Partial<GameInputState> = {}): GameInputState {
  return { throttle: 0, brake: 0, steer: 0, reverse: false, horn: false, gear: 'D', ...partial };
}

interface DriveResult {
  crashed: boolean;
  penetration: number;
  gapAtCrash: number;
  steps: number;
}

/**
 * Places the player so its straight-line trajectory (along the motion
 * direction for the gear) passes through the object centre with exactly
 * `gap` units of collider separation — an oblique approach can therefore
 * never slide past the object.
 */
function placeOnLine(
  spec: ObjectSpec,
  shape: VehicleBodyShape,
  heading: number,
  gear: 'D' | 'R',
  gap: number,
): { x: number; y: number } {
  const motion = gear === 'D' ? 1 : -1;
  const dx = Math.cos(heading) * motion;
  const dy = Math.sin(heading) * motion;
  let lo = 0;
  let hi = 280;
  for (let i = 0; i < 42; i += 1) {
    const t = (lo + hi) / 2;
    const px = OBJECT_CENTER.x - dx * t;
    const py = OBJECT_CENTER.y - dy * t;
    const d = signedGap(spec, shape, px, py, heading);
    if (d < gap) lo = t;
    else hi = t;
  }
  const t = (lo + hi) / 2;
  return { x: OBJECT_CENTER.x - dx * t, y: OBJECT_CENTER.y - dy * t };
}

/** Real-physics drive-in: gear D moves along +heading, R along -heading. */
function driveIn(
  spec: ObjectSpec,
  model: string,
  gear: 'D' | 'R',
  speed: number,
  approachDeg: number,
): DriveResult {
  const shape = vehicleBodyShape(model);
  const level = buildLevel(spec);
  let freeze: { penetration: number } | null = null;
  const gameplay = new RoadGameplay({
    level,
    carMesh: mesh(),
    moverMeshes: level.movers.map(() => mesh()),
    movers: level.movers,
    playerModel: model,
    debugFreeze: true,
    onCollisionFreeze: (diag) => {
      freeze = { penetration: diag.penetration };
    },
    onCollision: () => {},
    onComplete: () => {},
  });
  // The trajectory aims at the object centre; the approach angle rotates the
  // car's heading (and thus its body) around that line. D drives nose-first,
  // R backs toward the object.
  const rad = (approachDeg * Math.PI) / 180;
  const heading = gear === 'D' ? rad : Math.PI + rad;
  const pose = placeOnLine(spec, shape, heading, gear, 2.0);
  const st = gameplay.state;
  st.x = pose.x;
  st.y = pose.y;
  st.angle = heading;
  st.speed = 0;
  for (let i = 0; i < GRACE_BURN; i += 1) gameplay.update(1 / 60, input());

  let steps = 0;
  for (; steps < 900 && !gameplay.isFrozen; steps += 1) {
    // Friction compensation keeps the per-step travel at exactly `speed`.
    st.speed = (gear === 'D' ? 1 : -1) * (speed + FRICTION);
    gameplay.update(1 / 60, input({ gear, reverse: gear === 'R' }));
  }
  const frozen = freeze as { penetration: number } | null;
  const gapAtCrash = signedGap(spec, shape, st.x, st.y, st.angle);
  return {
    crashed: gameplay.isFrozen,
    penetration: frozen ? frozen.penetration : 0,
    gapAtCrash,
    steps,
  };
}

interface CreepResult {
  crashed: boolean;
  gapAtCrash: number;
  steps: number;
}

/** Kinematic creep toward the object in 0.05-unit steps (any overlap = crash). */
function creepIn(
  spec: ObjectSpec,
  model: string,
  heading: number,
  feature: Vec2,
): CreepResult {
  const shape = vehicleBodyShape(model);
  const level = buildLevel(spec);
  const gameplay = new RoadGameplay({
    level,
    carMesh: mesh(),
    moverMeshes: level.movers.map(() => mesh()),
    movers: level.movers,
    playerModel: model,
    onCollision: () => {},
    onComplete: () => {},
  });
  const pose = placeAtGap(spec, shape, heading, 0.6, feature);
  const st = gameplay.state;
  st.x = pose.x;
  st.y = pose.y;
  st.angle = heading;
  st.speed = 0;
  for (let i = 0; i < GRACE_BURN; i += 1) gameplay.update(1 / 60, input());
  let steps = 0;
  for (; steps < 400 && !gameplay.isFailed; steps += 1) {
    st.x += 0.05; // toward the object (approach ray is +x)
    gameplay.update(1 / 60, input());
  }
  return {
    crashed: gameplay.isFailed,
    gapAtCrash: signedGap(spec, shape, st.x, st.y, st.angle),
    steps,
  };
}

/** Holds the player at exactly `gap` and slides tangentially. No crash allowed. */
function holdGap(
  spec: ObjectSpec,
  model: string,
  heading: number,
): { crashed: boolean; minGap: number } {
  const shape = vehicleBodyShape(model);
  const level = buildLevel(spec);
  const gameplay = new RoadGameplay({
    level,
    carMesh: mesh(),
    moverMeshes: level.movers.map(() => mesh()),
    movers: level.movers,
    playerModel: model,
    onCollision: () => {},
    onComplete: () => {},
  });
  const pose = placeAtGap(spec, shape, heading, 0.5, { x: 0, y: 0 });
  const st = gameplay.state;
  st.x = pose.x;
  st.y = pose.y;
  st.angle = heading;
  st.speed = 0;
  for (let i = 0; i < GRACE_BURN; i += 1) gameplay.update(1 / 60, input());
  let minGap = signedGap(spec, shape, st.x, st.y, st.angle);
  for (let i = 0; i < 120 && !gameplay.isFailed; i += 1) {
    gameplay.update(1 / 60, input());
    minGap = Math.min(minGap, signedGap(spec, shape, st.x, st.y, st.angle));
  }
  // Tangential slide (both directions, short enough to stay on the object's
  // face; a circle keeps a constant gap by symmetry).
  const slide = spec.kind === 'frameWall' ? 90 : spec.kind === 'thinBarrier' ? 80 : 24;
  for (const dir of [-1, 1]) {
    if (gameplay.isFailed) break;
    for (let i = 0; i < Math.round(slide / 0.2) && !gameplay.isFailed; i += 1) {
      st.y += dir * 0.2;
      gameplay.update(1 / 60, input());
      minGap = Math.min(minGap, signedGap(spec, shape, st.x, st.y, st.angle));
    }
    // slide back to the start pose
    for (let i = 0; i < Math.round(slide / 0.2) && !gameplay.isFailed; i += 1) {
      st.y -= dir * 0.2;
      gameplay.update(1 / 60, input());
      minGap = Math.min(minGap, signedGap(spec, shape, st.x, st.y, st.angle));
    }
  }
  return { crashed: gameplay.isFailed, minGap };
}

// ---------------------------------------------------------------------------
// Matrices
// ---------------------------------------------------------------------------

const DEG = Math.PI / 180;

/** Player body features (local, 2D units), derived from the model's shape. */
function featuresFor(shape: VehicleBodyShape): Array<{ name: string; point: Vec2 }> {
  return [
    { name: 'front', point: { x: shape.halfLength, y: 0 } },
    { name: 'rear', point: { x: -shape.halfLength, y: 0 } },
    { name: 'side', point: { x: 0, y: shape.halfWidth } },
    { name: 'corner', point: { x: shape.halfLength - shape.chamfer / 2, y: shape.halfWidth - shape.chamfer / 2 } },
  ];
}

const CONTACT_ANGLES = [0, 45, 90, 135, 180];
const DRIVE_ANGLES = [0, 45, -45];

describe('collision matrix A: contact (overlap => crash at any pose)', () => {
  const specs = objectSpecs();
  const table: string[] = [];
  let total = 0;

  for (const spec of specs) {
    it(`${spec.label}: any collider overlap crashes (all models, angles, features)`, { timeout: 120_000 }, () => {
      const local: string[] = [];
      let pass = 0;
      let count = 0;
      for (const model of ROAD_CAR_MODELS) {
        const shape = vehicleBodyShape(model);
        for (const feature of featuresFor(shape)) {
          for (const angleDeg of CONTACT_ANGLES) {
            const heading = (180 + angleDeg) * DEG; // approach ray is +x
            const result = creepIn(spec, model, heading, feature.point);
            count += 1;
            if (result.crashed && result.gapAtCrash <= 0.1) pass += 1;
            else {
              local.push(
                `${model}/${feature.name}/${angleDeg}deg: crashed=${result.crashed} gapAtCrash=${result.gapAtCrash.toFixed(2)}`,
              );
            }
          }
        }
      }
      total += count;
      table.push(`${spec.label}: ${pass}/${count}`);
      expect(local, local.slice(0, 8).join('\n')).toEqual([]);
    });
  }

  it('prints the contact matrix summary', () => {
    // eslint-disable-next-line no-console
    console.info(`\n[matrix A/contact] ${total} scenarios\n${table.join('\n')}`);
    expect(total).toBeGreaterThan(0);
  });
});

describe('collision matrix A: drive-in (gear x speed x angle => crash, no tunneling)', () => {
  const specs = objectSpecs();
  const table: string[] = [];
  const cells = new Map<string, { pass: number; count: number }>();
  let total = 0;

  for (const spec of specs) {
    it(`${spec.label}: crashes at every gear/speed/angle (all models)`, { timeout: 180_000 }, () => {
      const local: string[] = [];
      let pass = 0;
      let count = 0;
      for (const model of ROAD_CAR_MODELS) {
        for (const gear of ['D', 'R'] as const) {
          for (const speed of SPEEDS) {
            for (const angle of DRIVE_ANGLES) {
              const result = driveIn(spec, model, gear, speed, angle);
              count += 1;
              const key = `${spec.kind}|${gear}|${speed}`;
              const cell = cells.get(key) ?? { pass: 0, count: 0 };
              cell.count += 1;
              // Crash must fire and the detection depth must be shallow
              // (sub-steps caught the contact, no deep tunneling).
              if (result.crashed && result.penetration <= 0.6) {
                pass += 1;
                cell.pass += 1;
              } else {
                local.push(
                  `${model}/${gear}/${speed}/${angle}deg: crashed=${result.crashed} ` +
                    `pen=${result.penetration.toFixed(2)} gapAtCrash=${result.gapAtCrash.toFixed(2)} steps=${result.steps}`,
                );
              }
              cells.set(key, cell);
            }
          }
        }
      }
      total += count;
      table.push(`${spec.label}: ${pass}/${count}`);
      expect(local, local.slice(0, 8).join('\n')).toEqual([]);
    });
  }

  it('prints the object x gear x speed table', () => {
    const header = 'object | gear | speed | pass/total';
    const rows = [...cells.entries()]
      .sort()
      .map(([k, v]) => `${k.replace('|', ' ').replace('|', ' ')}: ${v.pass}/${v.count}`);
    // eslint-disable-next-line no-console
    console.info(
      `\n[matrix A/drive] ${total} scenarios\n${header}\n${rows.join('\n')}\nper-object: ${table.join(' | ')}`,
    );
    expect(total).toBeGreaterThan(0);
  });
});

describe('collision matrix A: gap >= 0.5 => no crash', () => {
  const specs = objectSpecs();
  const table: string[] = [];

  for (const spec of specs) {
    it(`${spec.label}: 0.5-unit gap never crashes (hold + tangential slide)`, { timeout: 60_000 }, () => {
      const local: string[] = [];
      for (const model of ROAD_CAR_MODELS) {
        for (const angleDeg of [0, 90]) {
          const heading = (180 + angleDeg) * DEG;
          const result = holdGap(spec, model, heading);
          if (result.crashed || result.minGap < 0.45) {
            local.push(`${model}/${angleDeg}deg: crashed=${result.crashed} minGap=${result.minGap.toFixed(2)}`);
          }
        }
      }
      table.push(`${spec.label}: ok`);
      expect(local, local.join('\n')).toEqual([]);
    });
  }

  it('prints the gap matrix summary', () => {
    // eslint-disable-next-line no-console
    console.info(`\n[matrix A/gap] ${table.length} objects cleared at 0.5 units`);
    expect(table.length).toBe(objectSpecs().length);
  });
});
