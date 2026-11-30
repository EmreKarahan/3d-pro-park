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
  getOBBMTV,
  getOBBOverlapDepth,
} from '../content/roads/geometry2d';
import {
  COLLISION_GRAZE_DEPTH,
  CRASH_CLOSING_SPEED,
  DEPENETRATION_CAP,
  HARD_PENETRATION_DEPTH,
  SCRAPE_CRASH_SECONDS,
  SCRAPE_MIN_MOVE,
  STUCK_TIMEOUT_SECONDS,
} from '../content/street/streetConstants';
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
  /**
   * Debug mode (`?debug=1`): collisions do NOT end the level. Instead the
   * simulation freezes on the exact contact pose and `onCollisionFreeze` gets
   * full forensics (which collider, both boxes, SAT penetration depth).
   */
  debugFreeze?: boolean;
  onCollisionFreeze?(diag: CollisionDebug): void;
  /**
   * Stuck safety net fired (throttle held in contact, no movement for
   * STUCK_TIMEOUT_SECONDS) after a one-off escape push. The argument is the
   * i18n KEY of the hint to show (`road.stuckHint`), never copy.
   */
  onStuck?(hintKey: string): void;
}

/** One frozen collision: every number needed to prove/disprove a ghost hit. */
export interface CollisionDebug {
  kind: 'wall' | 'parked' | 'mover' | 'cone';
  index: number;
  detail: string;
  /** SAT MTV overlap depth in 2D units (ghost hits are ~0–2). */
  penetration: number;
  /** Player collider box (centre + full size). */
  car: { x: number; y: number; angle: number; w: number; h: number };
  /** Hit collider box (centre + full size; cones as 2r squares). */
  box: { x: number; y: number; angle: number; w: number; h: number };
  /** Seconds since level start. */
  elapsed: number;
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
  private frozen = false;
  private lastCollisionDebug: CollisionDebug | null = null;
  private lastGrazeLog = -10;
  private lastGrazeInfo: { detail: string; depth: number; elapsed: number } | null = null;
  /** Stuck safety-net bookkeeping (see STUCK_TIMEOUT_SECONDS). */
  private stuckTime = 0;
  private stuckAnchorX = 0;
  private stuckAnchorY = 0;
  /**
   * Frames remaining during which the car is considered "recently touching"
   * a wall/parked body. While > 0 the @impact crash rule is suppressed: the
   * car is SLIDING on the body (de-penetration lets it hop out and back in
   * between frames), it is not arriving at a fresh high-speed impact.
   */
  /**
   * Frames remaining during which a specific collider is considered "recently
   * touching" (see `touchCooldownByDetail`). Suppresses @impact crashes on
   * re-entry into the SAME box after de-penetration.
   */
  private readonly touchCooldownByDetail = new Map<string, number>();
  /** Continuous-scrape tracker: detail + seconds of moving contact. */
  private scrapeDetail: string | null = null;
  private scrapeSeconds = 0;
  /** Actual displacement of the previous frame (real approach velocity). */
  private lastMoveX = 0;
  private lastMoveY = 0;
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

  /**
   * Most recent non-fatal graze (penetration < COLLISION_GRAZE_DEPTH), or the
   * last one seen before a crash. Debug robots use it to "feel" a touch.
   */
  get lastGraze(): { detail: string; depth: number; elapsed: number } | null {
    return this.lastGrazeInfo;
  }

  get collisionCount(): number {
    return this.collisions;
  }

  /** Seconds since the level started. */
  get elapsed(): number {
    return this.elapsedSeconds;
  }

  update(dt: number, input: GameInputState): void {
    if (!(dt > 0) || this.completed || this.frozen) return;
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
    const prevAngle = car.angle;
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
    // The "new contact at speed" crash rule may only fire on the TRANSITION
    // into touch (a car already resting on a collider is sliding/pressing,
    // never re-crashing).
    const startContacts = this.staticContacts();
    const frameStartX = car.x;
    const frameStartY = car.y;
    // Age every collider's "recently touching" counter once per frame.
    for (const [detail, frames] of this.touchCooldownByDetail) {
      if (frames <= 1) this.touchCooldownByDetail.delete(detail);
      else this.touchCooldownByDetail.set(detail, frames - 1);
    }
    const touchedAtFrameStart = startContacts.length > 0;
    // Absolute overlap the car ALREADY has at frame start. The deep-overlap
    // crash rule only fires when the overlap GROWS past the threshold inside
    // this frame - a car resting wedged (or moved there by the stuck net's
    // push) is stuck, not crashing, and must never fail.
    let depthAtFrameStart = 0;
    for (const contact of startContacts) {
      if (contact.depth > depthAtFrameStart) depthAtFrameStart = contact.depth;
    }
    let touchDetail: string | null = null;

    for (let i = 0; i < substeps; i += 1) {
      const prevX = car.x;
      const prevY = car.y;
      car.x += dirX * stepDistance;
      car.y += dirY * stepDistance;
      // The run is over: stop integrating/scanning (avoids contact spam and a
      // second crash banner while the restart is queued).
      if (this.failed) break;
      if (this.grace > 0) continue;
      const hit = this.detectCollision();
      if (!hit) continue;
      const penetration = getOBBOverlapDepth(
        this.carCornersAt(car.x, car.y),
        getCorners(hit.box.x, hit.box.y, hit.box.w, hit.box.h, hit.box.angle),
      );
      const info = { index: hit.index, penetration, box: hit.box };

      // Debug forensics: freeze on the FIRST contact, whatever its depth.
      if (this.options.debugFreeze) {
        this.handleCollision(hit.kind, hit.detail, info);
        break;
      }

      // Movers & cones keep the classic rule (any overlap fails the run):
      // traffic must stay lethal and cones are meant to be cleared around.
      // Walls/parked only fail when the overlap GROWS by a full graze-depth
      // inside one frame (real deep impact); resting wedged depth does not.
      // HARD_PENETRATION_DEPTH is a speed-independent deep-impact rule.
      const deepImpact =
        penetration >= COLLISION_GRAZE_DEPTH && penetration > depthAtFrameStart + COLLISION_GRAZE_DEPTH - 1e-6;
      const hardImpact = penetration >= HARD_PENETRATION_DEPTH && penetration > depthAtFrameStart + 1e-6;
      if (hit.kind === 'mover' || hit.kind === 'cone' || deepImpact || hardImpact) {
        this.handleCollision(hit.kind, hit.detail, info);
        break;
      }

      // WALL / PARKED touch. The old rule rejected the WHOLE sub-step and
      // zeroed the speed - which locked the car completely when every
      // direction re-entered the collider (Level 41: "ne ileri ne geri").
      // New rule: SLIDE. Cancel only the velocity component that presses the
      // car INTO the collider; the tangential/separating part stays free, so
      // the car can lean and slide along bodies and always drive away.
      const closingSpeed = this.closingSpeed(hit.box, this.lastMoveX, this.lastMoveY);
      if (closingSpeed > this.peakClosingSpeed) this.peakClosingSpeed = closingSpeed;
      // Suppress the impact rule when this collider was already in contact this
      // frame (leaning/pressing is not a new impact) or was touched within the
      // last few frames (de-penetration re-entry into the SAME box).
      const suppressImpact =
        touchedAtFrameStart || (this.touchCooldownByDetail.get(hit.detail) ?? 0) > 0;
      if (!suppressImpact && closingSpeed >= CRASH_CLOSING_SPEED) {
        // A real impact: the car ARRIVES at the contact with enough CLOSING
        // speed (the velocity component along the contact normal). This works
        // in BOTH directions - reverse max 0.95 is 65% above the threshold,
        // while a slow park/lean stays far below it. The per-collider cooldown
        // only suppresses re-entry into the SAME box after de-penetration, so
        // sliding on wall A cannot hide a genuine hit on wall B.
        this.handleCollision(hit.kind, `${hit.detail} @impact`, info);
        break;
      }
      let vx = dirX * stepDistance;
      let vy = dirY * stepDistance;
      car.x = prevX;
      car.y = prevY;
      for (let pass = 0; pass < 2; pass += 1) {
        const contacts = this.staticContacts(car.x + vx, car.y + vy);
        if (contacts.length === 0) break;
        for (const contact of contacts) {
          const along = vx * contact.nx + vy * contact.ny;
          if (along < 0) {
            vx -= contact.nx * along;
            vy -= contact.ny * along;
          }
        }
      }
      car.x += vx;
      car.y += vy;
      touchDetail = hit.detail;
      // Refresh the "recently touching" guard for THIS collider from the SLIDE
      // path too: the projection parks the car at depth ~0, so the resting pass
      // may see no overlap while the driver is still pressing - without this a
      // re-entry at full speed after cooldown expiry would fake a crash.
      this.touchCooldownByDetail.set(hit.detail, 6);
      // No break: remaining sub-steps continue with the freed tangential
      // motion (that is the escape path).
    }

    // --- resting contact: soft de-penetration + yaw veto -------------------
    let stuckNow = false;
    if (!this.failed && !this.frozen && this.grace === 0) {
      const contacts = this.staticContacts();
      if (contacts.length > 0) {
        stuckNow = true;
        if (!touchDetail) touchDetail = contacts[0]!.detail;
        // Push out along the summed MTVs, capped per frame so a resting car
        // floats free without jitter and can never stay buried.
        let pushX = 0;
        let pushY = 0;
        for (const contact of contacts) {
          const scale = Math.min(contact.depth, DEPENETRATION_CAP);
          pushX += contact.nx * scale;
          pushY += contact.ny * scale;
        }
        const mag = Math.hypot(pushX, pushY);
        if (mag > 1e-6) {
          const k = Math.min(1, DEPENETRATION_CAP / mag);
          car.x += pushX * k;
          car.y += pushY * k;
        }
        // Yaw veto: a rotation that presses the car deeper than the soft
        // de-penetration can undo in the same frame is rejected. Allowing up
        // to DEPENETRATION_CAP of growth is what lets a wedged car PIVOT its
        // tail along a wall and turn out of a tight spot - rejecting every
        // epsilon of rotation locked the car completely (Level 41 repro).
        const depthNew = this.maxStaticDepth(car.x, car.y, car.angle);
        const depthOld = this.maxStaticDepth(car.x, car.y, prevAngle);
        if (depthNew > depthOld + DEPENETRATION_CAP + 1e-9) car.angle = prevAngle;
        for (const contact of contacts) this.touchCooldownByDetail.set(contact.detail, 6);
      } else {
        // Nothing in contact: the scrape timer resets (no stale state).
        this.scrapeSeconds = 0;
        this.scrapeDetail = null;
      }
    }

    // --- continuous-scrape crash ------------------------------------------
    // Pressing into the SAME collider while genuinely moving for
    // SCRAPE_CRASH_SECONDS fails the run, no matter how slowly it started.
    // A resting/wedged car does not move, so its timer never advances.
    if (!this.failed && !this.frozen && this.grace === 0) {
      const contact = this.staticContacts()[0] ?? null;
      const moved = Math.hypot(this.lastMoveX, this.lastMoveY);
      const closing = contact ? this.closingSpeed(contact.box, this.lastMoveX, this.lastMoveY) : 0;
      if (
        contact &&
        moved >= SCRAPE_MIN_MOVE &&
        closing > 0 &&
        contact.detail === this.scrapeDetail
      ) {
        this.scrapeSeconds += dt;
        if (this.scrapeSeconds >= SCRAPE_CRASH_SECONDS) {
          const penetration = contact.depth;
          this.scrapeSeconds = 0;
          this.scrapeDetail = null;
          this.handleCollision(
            contact.kind,
            `${contact.detail} @scrape`,
            { index: 0, penetration, box: contact.box },
          );
        }
      } else {
        this.scrapeSeconds = 0;
        this.scrapeDetail = contact ? contact.detail : null;
      }
    }

    // --- stuck safety net (should be unreachable with slide + de-penetrate) -
    const driving = (gear === 'D' || gear === 'R') && throttle > 0.01;
    if (stuckNow && driving) {
      if (Math.hypot(car.x - this.stuckAnchorX, car.y - this.stuckAnchorY) >= 0.5) {
        this.stuckAnchorX = car.x;
        this.stuckAnchorY = car.y;
        this.stuckTime = 0;
      } else {
        this.stuckTime += dt;
        if (this.stuckTime >= STUCK_TIMEOUT_SECONDS) {
          this.stuckTime = 0;
          // One-off deeper escape push along the dominant MTV (1.5 units).
          const contacts = this.staticContacts();
          if (contacts.length > 0) {
            let deepest = contacts[0]!;
            for (const contact of contacts) if (contact.depth > deepest.depth) deepest = contact;
            car.x += deepest.nx * 1.5;
            car.y += deepest.ny * 1.5;
          }
          console.warn('[road] stuck safety net: escape push applied');
          this.options.onStuck?.('road.stuckHint');
        }
      }
    } else {
      this.stuckTime = 0;
      this.stuckAnchorX = car.x;
      this.stuckAnchorY = car.y;
    }

    if (touchDetail !== null) this.registerGraze(touchDetail, this.maxStaticDepth());

    // Record the ACTUAL displacement for next frame's closing-speed measure.
    this.lastMoveX = car.x - frameStartX;
    this.lastMoveY = car.y - frameStartY;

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

  /** Corners of the player collider at an arbitrary pose. */
  private carCornersAt(x: number, y: number, angle = this.state.angle): ReturnType<typeof getCorners> {
    return getCorners(x, y, CAR_COLLIDER_LENGTH, CAR_COLLIDER_WIDTH, angle);
  }

  /**
   * Wall/parked contacts at a pose, each with the separating MTV (unit normal
   * pointing OUT of the collider toward the car + overlap depth) and the
   * collider box/kind (needed by the closing-speed and scrape rules).
   * Movers and cones are excluded on purpose: their classic instant-fail rule
   * must not turn into a slide response.
   */
  private staticContacts(
    x = this.state.x,
    y = this.state.y,
    angle = this.state.angle,
  ): Array<{
    kind: 'wall' | 'parked';
    detail: string;
    depth: number;
    nx: number;
    ny: number;
    box: { x: number; y: number; w: number; h: number; angle: number };
  }> {
    const car = this.carCornersAt(x, y, angle);
    const out: Array<{
      kind: 'wall' | 'parked';
      detail: string;
      depth: number;
      nx: number;
      ny: number;
      box: { x: number; y: number; w: number; h: number; angle: number };
    }> = [];
    const walls = this.level.walls;
    for (let i = 0; i < walls.length; i += 1) {
      const w = walls[i];
      if (!w) continue;
      const box = { x: w.x + w.w / 2, y: w.y + w.h / 2, w: w.w, h: w.h, angle: 0 };
      const mtv = getOBBMTV(car, getCorners(box.x, box.y, box.w, box.h, box.angle));
      if (mtv) out.push({ kind: 'wall', detail: `wall#${i}`, box, ...mtv });
    }
    const parked = this.level.parkedCars;
    for (let i = 0; i < parked.length; i += 1) {
      const p = parked[i];
      if (!p) continue;
      const box = { x: p.x, y: p.y, w: p.w - 2, h: p.h - 2, angle: p.angle };
      const mtv = getOBBMTV(car, getCorners(box.x, box.y, box.w, box.h, box.angle));
      if (mtv) out.push({ kind: 'parked', detail: `parked#${i}`, box, ...mtv });
    }
    return out;
  }

  /**
   * CLOSING speed against one collider: how fast the car is ACTUALLY moving
   * along the contact normal INTO the surface (2D units per fixed step, >= 0).
   *
   * Uses the real displacement of the previous frame (`lastMoveX/Y`), not the
   * intended speed: a car wedged against a wall keeps its throttle "speed"
   * variable high while not moving at all, and pressing from rest is leaning,
   * not impact. A genuine ram moves fast, so its closing speed is high in both
   * drive directions.
   */
  private closingSpeed(
    box: { x: number; y: number; w: number; h: number; angle: number },
    moveX: number,
    moveY: number,
  ): number {
    const mtv = getOBBMTV(
      this.carCornersAt(this.state.x, this.state.y),
      getCorners(box.x, box.y, box.w, box.h, box.angle),
    );
    if (!mtv) return 0;
    return Math.max(0, -(moveX * mtv.nx + moveY * mtv.ny));
  }

  /** Deepest wall/parked overlap at a pose (0 when fully clear). */
  private maxStaticDepth(x = this.state.x, y = this.state.y, angle = this.state.angle): number {
    let depth = 0;
    for (const contact of this.staticContacts(x, y, angle)) {
      if (contact.depth > depth) depth = contact.depth;
    }
    return depth;
  }

  /** Deepest wall/parked overlap of the CURRENT pose (debug/HUD/tests). */
  get staticContactDepth(): number {
    return this.maxStaticDepth();
  }

  /**
   * Peak closing speed measured against a wall/parked collider since the last
   * reset (2D units per fixed step). The crash rule compares exactly this
   * number with `CRASH_CLOSING_SPEED`, so tests can assert the relationship
   * instead of duplicating the intent.
   */
  private peakClosingSpeed = 0;
  get lastPeakClosingSpeed(): number {
    return this.peakClosingSpeed;
  }
  resetPeakClosingSpeed(): void {
    this.peakClosingSpeed = 0;
  }

  private detectCollision(): {
    kind: 'wall' | 'parked' | 'mover' | 'cone';
    index: number;
    detail: string;
    box: { x: number; y: number; w: number; h: number; angle: number };
  } | null {
    const car = this.state;
    const corners = getCorners(car.x, car.y, CAR_COLLIDER_LENGTH, CAR_COLLIDER_WIDTH, car.angle);

    const walls = this.level.walls;
    for (let i = 0; i < walls.length; i += 1) {
      const w = walls[i];
      if (!w) continue;
      // Walls are TOP-LEFT + size: convert to center before getCorners.
      const wallCorners = getCorners(w.x + w.w / 2, w.y + w.h / 2, w.w, w.h, 0);
      if (checkOBBCollision(corners, wallCorners)) {
        return {
          kind: 'wall',
          index: i,
          detail: `wall#${i} rect(${w.x},${w.y},${w.w},${w.h})`,
          box: { x: w.x + w.w / 2, y: w.y + w.h / 2, w: w.w, h: w.h, angle: 0 },
        };
      }
    }

    const parked = this.level.parkedCars;
    for (let i = 0; i < parked.length; i += 1) {
      const p = parked[i];
      if (!p) continue;
      const pCorners = getCorners(p.x, p.y, p.w - 2, p.h - 2, p.angle);
      if (checkOBBCollision(corners, pCorners)) {
        return {
          kind: 'parked',
          index: i,
          detail: `parked#${i} at(${Math.round(p.x)},${Math.round(p.y)})`,
          box: { x: p.x, y: p.y, w: p.w - 2, h: p.h - 2, angle: p.angle },
        };
      }
    }

    for (let i = 0; i < this.movers.length; i += 1) {
      const m = this.movers[i];
      if (!m) continue;
      const mCorners = getCorners(m.x, m.y, m.w - 2, m.h - 2, m.angle);
      if (checkOBBCollision(corners, mCorners)) {
        return {
          kind: 'mover',
          index: i,
          detail: `mover#${i} at(${Math.round(m.x)},${Math.round(m.y)})`,
          box: { x: m.x, y: m.y, w: m.w - 2, h: m.h - 2, angle: m.angle },
        };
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
        // Represent the circle as a 2r square for the debug overlay (approximate).
        return {
          kind: 'cone',
          index: i,
          detail: `cone#${i} at(${Math.round(c.x)},${Math.round(c.y)})`,
          box: { x: c.x, y: c.y, w: (c.r ?? 10) * 2, h: (c.r ?? 10) * 2, angle: 0 },
        };
      }
    }

    return null;
  }

  /**
   * Process a REAL crash (fatal): log forensics, stop the run, fire events.
   * In debug freeze mode nothing restarts - the sim freezes on the contact
   * pose with full forensics instead. Shallow touches never reach here; they
   * are handled as stop-at-contact grazes in update() (registerGraze).
   */
  private handleCollision(
    kind: 'wall' | 'parked' | 'mover' | 'cone',
    detail: string,
    hit?: { index: number; penetration: number; box: { x: number; y: number; w: number; h: number; angle: number } },
  ): void {
    // --- debug freeze: full forensics, no restart, simulation stops --------
    if (this.options.debugFreeze && hit && !this.frozen) {
      this.frozen = true;
      const car = this.state;
      const diag: CollisionDebug = {
        kind,
        index: hit.index,
        detail,
        penetration: Math.round(hit.penetration * 100) / 100,
        car: {
          x: +car.x.toFixed(1),
          y: +car.y.toFixed(1),
          angle: +car.angle.toFixed(3),
          w: CAR_COLLIDER_LENGTH,
          h: CAR_COLLIDER_WIDTH,
        },
        box: hit.box,
        elapsed: Math.round(this.elapsedSeconds * 100) / 100,
      };
      this.lastCollisionDebug = diag;
      console.warn(`[road][freeze] ${JSON.stringify(diag)}`);
      this.options.onCollisionFreeze?.(diag);
      return;
    }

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

  /**
   * A shallow wall/parked touch: the car has already been stopped at the
   * contact pose by update(); this only records forensics + a throttled log.
   */
  private registerGraze(detail: string, depth: number): void {
    this.lastGrazeInfo = { detail, depth: Math.round(depth * 100) / 100, elapsed: this.elapsedSeconds };
    if (this.elapsedSeconds - this.lastGrazeLog < 2) return;
    this.lastGrazeLog = this.elapsedSeconds;
    console.info(`[road] touch ${detail} depth=${depth.toFixed(2)} (car stopped, not a crash)`);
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
