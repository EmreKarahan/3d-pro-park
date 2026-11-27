import * as THREE from 'three';
import {
  CAR_COLLIDER_LENGTH,
  CAR_COLLIDER_WIDTH,
  to3DX,
  to3DZ,
  type RoadLevel,
} from '../content/roads/levels';
import {
  checkCircleOBBCollision,
  checkOBBCollision,
  getCorners,
} from '../content/roads/geometry2d';
import type { StreetMover } from '../content/street/streetLevel';
import type { GameInputState } from '../input/types';

/**
 * 2D road gameplay: arcade car physics, moving traffic, OBB collision and the
 * "hold inside the bay" objective. Ported 1:1 from the reference `update()`.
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
  /** Player brake/ reverse light controller (player car only). */
  carLights?: { setLights(brake: boolean, reverse: boolean): void } | null;
  /** Player steer/roll wheel rig (player car only). */
  carWheels?: { update(steerAngle: number, distance: number): void } | null;
  onCollision(kind: 'wall' | 'parked' | 'mover' | 'cone', detail: string): void;
  onObjectiveChange?(state: { progress: number; inside: boolean }): void;
  onComplete(result: { timeMs: number; collisions: number; stars: number }): void;
  /** Called on every fixed step for HUD (elapsed time in seconds). */
  onTick?(elapsedSeconds: number): void;
  /** Normalised speed (0..1) + brake pedal, every fixed step (audio). */
  onDriveState?(speed01: number, braking: boolean): void;
  /** A crash was detected (audio). */
  onCrash?(): void;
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

/** First N fixed steps ignore contacts (spawn can never be a false positive). */
const GRACE_STEPS = 30;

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

  get collisionCount(): number {
    return this.collisions;
  }

  /** Seconds since the level started. */
  get elapsed(): number {
    return this.elapsedSeconds;
  }

  update(dt: number, input: GameInputState): void {
    if (!(dt > 0) || this.completed) return;
    const car = this.state;

    this.elapsedSeconds += dt;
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
    // `car.speed` is distance per fixed step, which is exactly what the wheel
    // roll needs (arc length / radius).
    this.options.carWheels?.update(car.steerAngle, car.speed);

    // --- integrate (sub-stepped so fast motion cannot tunnel) --------------
    if (Math.abs(car.speed) > 0.001) {
      const angularVelocity = (car.speed / PHYS.wheelBase) * Math.tan(car.steerAngle);
      car.angle += angularVelocity;
      if (car.angle > Math.PI) car.angle -= Math.PI * 2;
      if (car.angle < -Math.PI) car.angle += Math.PI * 2;
    }

    const substeps = Math.max(1, Math.min(3, Math.ceil(Math.abs(car.speed) / 0.55)));
    const stepDistance = car.speed / substeps;
    const dirX = Math.cos(car.angle);
    const dirY = Math.sin(car.angle);
    for (let i = 0; i < substeps; i += 1) {
      car.x += dirX * stepDistance;
      car.y += dirY * stepDistance;
      // The run is over: stop integrating/scanning (avoids contact spam and a
      // second crash banner while the restart is queued).
      if (this.failed) break;
      if (this.grace > 0) continue;
      const hit = this.detectCollision();
      if (hit) {
        this.handleCollision(hit.kind, hit.detail);
        break;
      }
    }

    // --- movers -------------------------------------------------------------
    this.updateMovers();

    // --- objective ----------------------------------------------------------
    if (!this.failed) this.updateObjective(dt);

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

  private detectCollision(): { kind: 'wall' | 'parked' | 'mover' | 'cone'; detail: string } | null {
    const car = this.state;
    const corners = getCorners(car.x, car.y, CAR_COLLIDER_LENGTH, CAR_COLLIDER_WIDTH, car.angle);

    const walls = this.level.walls;
    for (let i = 0; i < walls.length; i += 1) {
      const w = walls[i];
      if (!w) continue;
      // Walls are TOP-LEFT + size: convert to center before getCorners.
      const wallCorners = getCorners(w.x + w.w / 2, w.y + w.h / 2, w.w, w.h, 0);
      if (checkOBBCollision(corners, wallCorners)) {
        return { kind: 'wall', detail: `wall#${i} rect(${w.x},${w.y},${w.w},${w.h})` };
      }
    }

    const parked = this.level.parkedCars;
    for (let i = 0; i < parked.length; i += 1) {
      const p = parked[i];
      if (!p) continue;
      const pCorners = getCorners(p.x, p.y, p.w - 2, p.h - 2, p.angle);
      if (checkOBBCollision(corners, pCorners)) {
        return { kind: 'parked', detail: `parked#${i} at(${Math.round(p.x)},${Math.round(p.y)})` };
      }
    }

    for (let i = 0; i < this.movers.length; i += 1) {
      const m = this.movers[i];
      if (!m) continue;
      const mCorners = getCorners(m.x, m.y, m.w - 2, m.h - 2, m.angle);
      if (checkOBBCollision(corners, mCorners)) {
        return { kind: 'mover', detail: `mover#${i} at(${Math.round(m.x)},${Math.round(m.y)})` };
      }
    }

    const cones = this.level.cones;
    for (let i = 0; i < cones.length; i += 1) {
      const c = cones[i];
      if (!c) continue;
      if (
        checkCircleOBBCollision(
          { x: c.x, y: c.y, r: c.r ?? 10 },
          car.x,
          car.y,
          CAR_COLLIDER_LENGTH,
          CAR_COLLIDER_WIDTH,
          car.angle,
        )
      ) {
        return { kind: 'cone', detail: `cone#${i} at(${Math.round(c.x)},${Math.round(c.y)})` };
      }
    }

    return null;
  }

  private handleCollision(kind: 'wall' | 'parked' | 'mover' | 'cone', detail: string): void {
    this.collisions += 1;
    this.state.speed = 0;
    // Full diagnostic: what was hit + exactly where the car is (2D units).
    console.warn(
      `[road] collision ${kind} ${detail} car=(x=${this.state.x.toFixed(1)}, y=${this.state.y.toFixed(1)}, ` +
        `angle=${this.state.angle.toFixed(2)}, collider=${CAR_COLLIDER_LENGTH}x${CAR_COLLIDER_WIDTH})`,
    );
    if (!this.failed) {
      this.failed = true;
      this.options.onCrash?.();
      this.options.onCollision(kind, detail);
    }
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
