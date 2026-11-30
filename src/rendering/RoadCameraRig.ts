import * as THREE from 'three';
import { to3DX, to3DZ } from '../content/roads/levels';
import type { StreetWall } from '../content/street/streetLevel';
import { t } from '../i18n';

/**
 * Camera rig for the road levels: follow, two top-down modes and isometric
 * (ported from the reference `CAMERA_MODES` + `updateCamera`).
 */

export interface RoadCameraRigOptions {
  camera: THREE.PerspectiveCamera;
  target: THREE.Object3D;
  walls: readonly StreetWall[];
}

interface Mode {
  /** i18n key of the mode name. */
  nameKey: string;
}

export const ROAD_CAMERA_MODES: readonly Mode[] = Object.freeze([
  { nameKey: 'cameraModes.follow' },
  { nameKey: 'cameraModes.topOverview' },
  { nameKey: 'cameraModes.topCarRelative' },
  { nameKey: 'cameraModes.isometric' },
]);

export class RoadCameraRig {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly target: THREE.Object3D;
  private readonly bounds: { cx: number; cz: number; w: number; d: number };

  private modeIndex = 0;
  private snapNext = true;
  private yawOffset = 0;
  private pitchOffset = 0;

  private readonly currentPos = new THREE.Vector3(0, 30, 30);
  private readonly currentLook = new THREE.Vector3(0, 0, 0);
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();

  constructor(options: RoadCameraRigOptions) {
    this.camera = options.camera;
    this.target = options.target;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const w of options.walls) {
      minX = Math.min(minX, w.x);
      minY = Math.min(minY, w.y);
      maxX = Math.max(maxX, w.x + w.w);
      maxY = Math.max(maxY, w.y + w.h);
    }
    if (!Number.isFinite(minX)) {
      minX = 0;
      minY = 0;
      maxX = 1200;
      maxY = 650;
    }
    this.bounds = {
      cx: to3DX((minX + maxX) / 2),
      cz: to3DZ((minY + maxY) / 2),
      w: (maxX - minX) * 0.1,
      d: (maxY - minY) * 0.1,
    };
    this.snap();
  }

  get modeName(): string {
    const mode = ROAD_CAMERA_MODES[this.modeIndex];
    return mode ? t(mode.nameKey) : '';
  }

  /** 0-based active camera mode (debug/verification). */
  get mode(): number {
    return this.modeIndex;
  }

  /** The perspective camera this rig drives (debug/verification). */
  get cameraObject(): THREE.PerspectiveCamera {
    return this.camera;
  }

  cycle(): string {
    this.modeIndex = (this.modeIndex + 1) % ROAD_CAMERA_MODES.length;
    this.yawOffset = 0;
    this.pitchOffset = 0;
    this.snapNext = true;
    return this.modeName;
  }

  /** Drag to orbit the follow/iso camera (touch friendly). */
  drag(dx: number, dy: number): void {
    if (this.modeIndex === 0) {
      this.yawOffset -= dx * 0.007;
      this.pitchOffset = Math.max(-0.35, Math.min(0.6, this.pitchOffset + dy * 0.0049));
    } else if (this.modeIndex === 3) {
      this.yawOffset -= dx * 0.007;
    }
  }

  snap(): void {
    this.snapNext = true;
    this.update(1 / 60);
  }

  update(delta: number): void {
    const dt = Number.isFinite(delta) ? Math.min(Math.max(delta, 0), 0.1) : 1 / 60;
    void dt;
    this.target.getWorldPosition(this.targetPos);
    const carX = this.targetPos.x;
    const carZ = this.targetPos.z;
    const angle = this.readAngle();
    const fx = Math.cos(angle);
    const fz = Math.sin(angle);

    // Task 6: 4:3 tablets (aspect < 1.6) have much less horizontal FOV than a
    // phone, so the same camera distance pushes the car/target off the sides.
    // Pull back progressively; phones (>= 1.6) keep their exact framing.
    const aspect = this.camera.aspect;
    const tabletPull = aspect < 1.6 ? Math.min(1.45, 1 + (1.6 - aspect) * 1.32) : 1;

    let posLerp = 0.12;
    let lookLerp = 0.16;

    if (this.modeIndex === 0) {
      // Portrait phones have a narrow horizontal FOV, so pull back to keep the
      // whole car (7.8 units long) framed the same way as on desktop.
      const portrait = this.camera.aspect < 1 ? Math.min(1.9, 1 / Math.max(0.5, this.camera.aspect)) : 1;
      const pull = Math.max(portrait, tabletPull);
      const followAngle = angle + this.yawOffset;
      const height = (14 + this.pitchOffset * 18) * pull;
      const distance = 24 * pull;
      this.desiredPos.set(
        carX - Math.cos(followAngle) * distance,
        height,
        carZ - Math.sin(followAngle) * distance,
      );
      this.desiredLook.set(carX + fx * 6, 1.5, carZ + fz * 6);
    } else if (this.modeIndex === 1) {
      const tanFov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const pad = 1.22;
      const hV = ((this.bounds.d / 2) * pad) / Math.max(0.0001, tanFov);
      const hH = ((this.bounds.w / 2) * pad) / Math.max(0.0001, tanFov * this.camera.aspect);
      const H = Math.max(hV, hH, 30);
      this.desiredPos.set(this.bounds.cx, H, this.bounds.cz + H * 0.06);
      this.desiredLook.set(this.bounds.cx, 0, this.bounds.cz);
      posLerp = 0.1;
      lookLerp = 0.1;
    } else if (this.modeIndex === 2) {
      const portrait = this.camera.aspect < 1 ? Math.min(1.6, 1 / Math.max(0.55, this.camera.aspect)) : 1;
      const pull = Math.max(portrait, tabletPull);
      this.desiredPos.set(carX - fx * 6.5 * pull, 46 * pull, carZ - fz * 6.5 * pull);
      this.desiredLook.set(carX + fx * 2.5, 0, carZ + fz * 2.5);
      posLerp = 0.14;
      lookLerp = 0.18;
    } else {
      const a = this.yawOffset;
      this.desiredPos.set(
        carX + Math.sin(a) * 19 * tabletPull,
        44 * tabletPull,
        carZ + Math.cos(a) * 19 * tabletPull,
      );
      this.desiredLook.set(carX, 0, carZ);
    }

    if (this.snapNext) {
      this.currentPos.copy(this.desiredPos);
      this.currentLook.copy(this.desiredLook);
      this.snapNext = false;
    } else {
      this.currentPos.lerp(this.desiredPos, posLerp);
      this.currentLook.lerp(this.desiredLook, lookLerp);
    }
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  /**
   * Reads the 2D angle stored on the target's userData (set by the gameplay
   * layer). Falls back to the mesh yaw so the camera never goes stale.
   */
  private readAngle(): number {
    const stored = this.target.userData['roadAngle'];
    if (typeof stored === 'number' && Number.isFinite(stored)) return stored;
    return -this.target.rotation.y;
  }
}
