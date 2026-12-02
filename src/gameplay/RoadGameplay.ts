import * as THREE from 'three';
import { to3DX, to3DZ, type RoadLevel } from '../content/roads/levels';
import {
  circlePolygonPenetration,
  getChamferedCorners,
  getOBBOverlapDepth,
  getCorners,
} from '../content/roads/geometry2d';
import type { StreetMover } from '../content/street/streetLevel';
import type { GameInputState } from '../input/types';
import {
  GRACE_STEPS,
  isContactDepth,
  substepCount,
  vehicleBodyShape,
  type CollisionKind,
} from './collisionRules';

/**
 * 2D road gameplay: arcade car physics, moving traffic, OBB collision and the
 * "hold inside the bay" objective. Ported 1:1 from the reference `update()`.
 *
 * Collision rule (single source: `collisionRules.ts`): ANY OBB contact with
 * any solid object is a crash. There is no slide, de-penetration, scrape timer,
 * closing-speed threshold or touch cooldown any more.
 *
 * Everything here is 2D. The 3D scene is only a view of this state:
 * `mesh.position = (to3DX(x), 0, to3DZ(y))`, `mesh.rotation.y = -angle`.
 */

export interface RoadCarState {
  x: number;
  y: number;
  angle: number;
  speed: number;
  steerAngle: number;
}

export interface RoadGameplayOptions {
  level: RoadLevel;
  carMesh: THREE.Object3D;
  moverMeshes: readonly THREE.Object3D[];
  /** Mover state objects (mutated in place, same order as `moverMeshes`). */
  movers: StreetMover[];
  /** Road car model of the player (selects the measured body shape). */
  playerModel?: string;
  /** Player brake/ reverse light controller (player car only). */
  carLights?: { setLights(brake: boolean, reverse: boolean): void } | null;
  /** Player steer/roll wheel rig (player car only). */
  carWheels?: { update(steerAngle: number, distance: number): void } | null;
  onCollision(kind: CollisionKind, detail: string): void;
  onObjectiveChange?(state: { progress: number; inside: boolean }): void;
  onComplete(result: { timeMs: number; collisions: number; stars: number }): void;
  /** Called on every fixed step for HUD (elapsed time in seconds). */
  onTick?(elapsedSeconds: number): void;
  /** Normalised speed (0..1) + brake pedal, every fixed step (audio). */
  onDriveState?(speed01: number, braking: boolean): void;
  /** A crash was detected (audio). */
  onCrash?(): void;
  /**
   * Debug mode (`?debug=1`): collisions do NOT end the level. Instead the
   * simulation freezes on the exact contact pose and `onCollisionFreeze` gets
   * full forensics (which collider, both boxes, SAT penetration depth).
   */
  debugFreeze?: boolean;
  onCollisionFreeze?(diag: CollisionDebug): void;
}

/** One frozen collision: every number needed to prove/disprove a ghost hit. */
export interface CollisionDebug {
  kind: CollisionKind;
  index: number;
  detail: string;
  /** SAT MTV overlap depth in 2D units (ghost hits are ~0–2). */
  penetration: number;
  /** Player collider polygon (centre + full size + corner chamfer). */
  car: { x: number; y: number; angle: number; w: number; h: number; chamfer?: number };
  /** Hit collider polygon (cones as 2r squares). */
  box: { x: number; y: number; angle: number; w: number; h: number; chamfer?: number };
  /** Seconds since level start. */
  elapsed: number;
}

interface CollisionHit {
  kind: CollisionKind;
  index: number;
  detail: string;
  penetration: number;
  box: { x: number; y: number; w: number; h: number; angle: number; chamfer?: number };
}

const REQUIRED_PARK_TIME = 1.4;

const PHYS = {
  maxSpeed: 1.55,
  maxReverseSpeed: -0.95,
  accel: 0.045,
  brakeForce: 0.11,
  friction: 0.022,
  maxSteer: 0.62,
  wheelBase: 52,
};

export class RoadGameplay {
  readonly state: RoadCarState;
  private readonly level: RoadLevel;
  private readonly carMesh: THREE.Object3D;
  private readonly moverMeshes: readonly THREE.Object3D[];
  private readonly movers: StreetMover[];
  private readonly options: RoadGameplayOptions;

  private grace = GRACE_STEPS;
  private collisions = 0;
  private failed = false;
  private completed = false;
  private frozen = false;
  private lastCollisionDebug: CollisionDebug | null = null;
  /** Visible body shape of the selected player model. */
  private readonly body = vehicleBodyShape();
  private elapsedSeconds = 0;
  private parkingTimer = 0;
  private lastProgress = 0;
  private lastInside = false;
  private previousSpeed = 0;

  constructor(options: RoadGameplayOptions) {
    this.options = options;
    this.level = options.level;
    this.carMesh = options.carMesh;
    this.moverMeshes = options.moverMeshes;
    this.movers = options.movers;
    this.body = vehicleBodyShape(options.playerModel);
    this.state = {
      x: options.level.start.x,
      y: options.level.start.y,
      angle: options.level.start.angle,
      speed: 0,
      steerAngle: 0,
    };
    this.syncMesh();
  }

  get isFailed(): boolean {
    return this.failed;
  }

  /** True after a debug-mode collision froze the simulation. */
  get isFrozen(): boolean {
    return this.frozen;
  }

  /** True once the park has been held long enough to win. */
  get isCompleted(): boolean {
    return this.completed;
  }

  /** Forensics of the frozen collision (debug mode only). */
  get collisionDebug(): CollisionDebug | null {
    return this.lastCollisionDebug;
  }

  get collisionCount(): number {
    return this.collisions;
  }

  /** Seconds since the level started. */
  get elapsed(): number {
    return this.elapsedSeconds;
  }

  update(dt: number, input: GameInputState): void {
    if (!(dt > 0) || this.completed || this.frozen || this.failed) return;
    const car = this.state;

    this.elapsedSeconds += dt;
    const inGrace = this.grace > 0;
    if (this.grace > 0) this.grace -= 1;
    this.options.onTick?.(this.elapsedSeconds);

    // --- steering -----------------------------------------------------------
    // Input +1 = left; 2D positive angle = clockwise (screen y down), so the
    // wheel ratio is negated exactly like the reference wheel input.
    car.steerAngle = -input.steer * PHYS.maxSteer;

    // --- longitudinal -------------------------------------------------------
    const throttle = Math.max(0, Math.min(1, input.throttle));
    const brake = Math.max(0, Math.min(1, input.brake));
    const gear = input.gear ?? (input.reverse ? 'R' : 'D');

    if (gear === 'P') {
      // Park: strong handbrake, gas does nothing.
      const force = PHYS.brakeForce * 1.6;
      if (Math.abs(car.speed) <= force) car.speed = 0;
      else car.speed -= Math.sign(car.speed) * force;
    } else if (brake > 0.01) {
      const force = PHYS.brakeForce * Math.max(0.4, brake);
      if (Math.abs(car.speed) <= force) car.speed = 0;
      else car.speed -= Math.sign(car.speed) * force;
    } else if (throttle > 0.01) {
      if (input.reverse) {
        car.speed = Math.max(PHYS.maxReverseSpeed, car.speed - PHYS.accel * throttle * 0.9);
      } else {
        car.speed = Math.min(PHYS.maxSpeed, car.speed + PHYS.accel * throttle);
      }
    } else {
      const friction = PHYS.friction;
      if (Math.abs(car.speed) < friction) car.speed = 0;
      else car.speed -= Math.sign(car.speed) * friction;
    }

    // --- brake / reverse lights --------------------------------------------
    // On when: brake pedal, P while stopped, or actively decelerating.
    const decelerating =
      Math.abs(car.speed) > 0.02 &&
      Math.abs(car.speed) < Math.abs(this.previousSpeed) - 1e-4;
    const brakeLightsOn = brake > 0.01 || (gear === 'P' && Math.abs(car.speed) < 0.12) || decelerating;
    const reversing = gear === 'R' && car.speed < -0.02;
    this.options.carLights?.setLights(brakeLightsOn, reversing);
    this.previousSpeed = car.speed;

    // --- audio hooks -------------------------------------------------------
    this.options.onDriveState?.(
      Math.min(1, Math.abs(car.speed) / PHYS.maxSpeed),
      brake > 0.01,
    );

    // --- steering wheels (visual only) -------------------------------------
    this.options.carWheels?.update(car.steerAngle, car.speed);

    // --- integrate (sub-stepped so fast motion cannot tunnel) --------------
    const startAngle = car.angle;
    let angularVelocity = 0;
    if (Math.abs(car.speed) > 0.001) {
      angularVelocity = (car.speed / PHYS.wheelBase) * Math.tan(car.steerAngle);
    }
    // Sub-step on BOTH distance (<=0.5 units) and rotation (<=1 degree), so a
    // long truck corner can never tunnel through a wall at any frame rate.
    const substeps = substepCount(car.speed, angularVelocity);
    const stepDistance = car.speed / substeps;

    for (let i = 0; i < substeps; i += 1) {
      if (angularVelocity !== 0) {
        car.angle = wrapAngle(startAngle + (angularVelocity * (i + 1)) / substeps);
      }
      car.x += Math.cos(car.angle) * stepDistance;
      car.y += Math.sin(car.angle) * stepDistance;
      if (inGrace) continue;
      const hit = this.detectCollision();
      if (!hit) continue;
      // ZERO TOLERANCE: any visible contact is a crash, in every gear/speed.
      this.handleCollision(hit);
      break;
    }

    // --- movers -------------------------------------------------------------
    this.updateMovers();

    // --- objective ----------------------------------------------------------
    if (!this.failed && !this.frozen) this.updateObjective(dt);

    this.syncMesh();
  }

  private updateMovers(): void {
    for (let i = 0; i < this.movers.length; i += 1) {
      const m = this.movers[i] as StreetMover;
      m.x += m.vx;
      m.y += m.vy;
      if (m.x <= m.minX || m.x >= m.maxX) {
        m.vx *= -1;
        m.angle = Math.atan2(m.vy, m.vx);
      }
      if (m.y <= m.minY || m.y >= m.maxY) {
        m.vy *= -1;
        m.angle = Math.atan2(m.vy, m.vx);
      }
      const mesh = this.moverMeshes[i];
      if (mesh) {
        mesh.position.set(to3DX(m.x), 0, to3DZ(m.y));
        mesh.rotation.y = -m.angle;
      }
    }
  }

  /**
   * Collider polygon of the player at an arbitrary pose: the measured
   * chamfered body shape of the selected model (flat flanks, rounded corners).
   */
  private carCornersAt(x: number, y: number, angle = this.state.angle): ReturnType<typeof getChamferedCorners> {
    return getChamferedCorners(x, y, this.body.halfLength * 2, this.body.halfWidth * 2, angle, this.body.chamfer);
  }

  /** Collider polygon of a traffic car (its own measured body shape). */
  private trafficCorners(car: { x: number; y: number; angle: number; model?: string }): ReturnType<typeof getChamferedCorners> {
    const shape = vehicleBodyShape(car.model);
    return getChamferedCorners(car.x, car.y, shape.halfLength * 2, shape.halfWidth * 2, car.angle, shape.chamfer);
  }

  /**
   * Exact OBB (or circle) contact against every solid object. OBB pairs use
   * the SAT overlap depth with `CONTACT_EPSILON` as the noise floor.
   */
  private detectCollision(): CollisionHit | null {
    const car = this.state;
    const corners = this.carCornersAt(car.x, car.y);

    const walls = this.level.walls;
    for (let i = 0; i < walls.length; i += 1) {
      const w = walls[i];
      if (!w) continue;
      // Walls are TOP-LEFT + size: convert to center before getCorners.
      const box = { x: w.x + w.w / 2, y: w.y + w.h / 2, w: w.w, h: w.h, angle: 0 };
      const depth = getOBBOverlapDepth(corners, getCorners(box.x, box.y, box.w, box.h, box.angle));
      if (!isContactDepth(depth)) continue;
      return {
        kind: 'wall',
        index: i,
        detail: `wall#${i} rect(${w.x},${w.y},${w.w},${w.h})`,
        penetration: depth,
        box,
      };
    }

    const parked = this.level.parkedCars;
    for (let i = 0; i < parked.length; i += 1) {
      const p = parked[i];
      if (!p) continue;
      const target = this.trafficCorners(p);
      const depth = getOBBOverlapDepth(corners, target);
      if (!isContactDepth(depth)) continue;
      return {
        kind: 'parked',
        index: i,
        detail: `parked#${i} at(${Math.round(p.x)},${Math.round(p.y)})`,
        penetration: depth,
        box: this.trafficBox(p),
      };
    }

    for (let i = 0; i < this.movers.length; i += 1) {
      const m = this.movers[i];
      if (!m) continue;
      const target = this.trafficCorners(m);
      const depth = getOBBOverlapDepth(corners, target);
      if (!isContactDepth(depth)) continue;
      return {
        kind: 'mover',
        index: i,
        detail: `mover#${i} at(${Math.round(m.x)},${Math.round(m.y)})`,
        penetration: depth,
        box: this.trafficBox(m),
      };
    }

    const cones = this.level.cones;
    for (let i = 0; i < cones.length; i += 1) {
      const c = cones[i];
      if (!c) continue;
      const radius = c.r ?? 10;
      const depth = circlePolygonPenetration({ x: c.x, y: c.y, r: radius }, corners);
      if (!isContactDepth(depth)) continue;
      // Represent the circle as a 2r square for the debug overlay (approximate).
      return {
        kind: 'cone',
        index: i,
        detail: `cone#${i} at(${Math.round(c.x)},${Math.round(c.y)})`,
        penetration: depth,
        box: { x: c.x, y: c.y, w: radius * 2, h: radius * 2, angle: 0 },
      };
    }

    return null;
  }

  /** Debug-overlay box (bbox + chamfer) of a traffic car's body shape. */
  private trafficBox(car: { x: number; y: number; angle: number; model?: string }): {
    x: number;
    y: number;
    angle: number;
    w: number;
    h: number;
    chamfer?: number;
  } {
    const shape = vehicleBodyShape(car.model);
    return {
      x: car.x,
      y: car.y,
      angle: car.angle,
      w: shape.halfLength * 2,
      h: shape.halfWidth * 2,
      chamfer: shape.chamfer,
    };
  }

  /**
   * Process a REAL crash (fatal): log forensics, stop the run, fire events.
   * In debug freeze mode nothing restarts - the sim freezes on the contact
   * pose with full forensics instead.
   */
  private handleCollision(hit: CollisionHit): void {
    // --- debug freeze: full forensics, no restart, simulation stops --------
    if (this.options.debugFreeze && !this.frozen) {
      this.frozen = true;
      const car = this.state;
      const diag: CollisionDebug = {
        kind: hit.kind,
        index: hit.index,
        detail: hit.detail,
        penetration: Math.round(hit.penetration * 100) / 100,
        car: {
          x: +car.x.toFixed(1),
          y: +car.y.toFixed(1),
          angle: +car.angle.toFixed(3),
          w: this.body.halfLength * 2,
          h: this.body.halfWidth * 2,
          chamfer: this.body.chamfer,
        },
        box: hit.box,
        elapsed: Math.round(this.elapsedSeconds * 100) / 100,
      };
      this.lastCollisionDebug = diag;
      console.warn(`[road][freeze] ${JSON.stringify(diag)}`);
      this.options.onCollisionFreeze?.(diag);
      return;
    }

    // A crash may only ever fire once per run (no double restart).
    if (this.failed) return;
    this.collisions += 1;
    this.state.speed = 0;
    // Full diagnostic: what was hit + exactly where the car is (2D units).
    console.warn(
      `[road] collision ${hit.kind} ${hit.detail} car=(x=${this.state.x.toFixed(1)}, y=${this.state.y.toFixed(1)}, ` +
        `angle=${this.state.angle.toFixed(2)}, collider=${this.body.halfLength * 2}x${this.body.halfWidth * 2}` +
        `+c${this.body.chamfer}, depth=${hit.penetration.toFixed(2)})`,
    );
    this.failed = true;
    this.options.onCrash?.();
    this.options.onCollision(hit.kind, hit.detail);
  }

  private updateObjective(dt: number): void {
    const target = this.level.target;
    const car = this.state;
    const dx = car.x - target.x;
    const dy = car.y - target.y;
    const distance = Math.hypot(dx, dy);

    let angleDiff = Math.abs((car.angle - target.angle) % Math.PI);
    if (angleDiff > Math.PI / 2) angleDiff = Math.PI - angleDiff;

    const inside = distance < target.tolD && angleDiff < target.tolA;

    if (inside && Math.abs(car.speed) < 0.12) {
      this.parkingTimer += dt;
    } else if (inside) {
      this.parkingTimer = Math.max(0, this.parkingTimer - dt * 2);
    } else {
      this.parkingTimer = 0;
    }

    const progress = Math.min(1, this.parkingTimer / REQUIRED_PARK_TIME);
    if (progress !== this.lastProgress || inside !== this.lastInside) {
      this.lastProgress = progress;
      this.lastInside = inside;
      this.options.onObjectiveChange?.({ progress, inside });
    }

    if (this.parkingTimer >= REQUIRED_PARK_TIME) {
      this.completed = true;
      this.options.onComplete({
        timeMs: this.elapsedSeconds * 1000,
        collisions: this.collisions,
        stars: this.starsFor(this.elapsedSeconds),
      });
    }
  }

  private starsFor(seconds: number): number {
    const par = this.level.parTime;
    if (seconds <= par) return 3;
    if (seconds <= par * 1.45) return 2;
    return 1;
  }

  private syncMesh(): void {
    const car = this.state;
    this.carMesh.position.set(to3DX(car.x), 0, to3DZ(car.y));
    this.carMesh.rotation.y = -car.angle;
    this.carMesh.userData['roadAngle'] = car.angle;
  }
}

function wrapAngle(angle: number): number {
  if (angle > Math.PI) return angle - Math.PI * 2;
  if (angle < -Math.PI) return angle + Math.PI * 2;
  return angle;
}
