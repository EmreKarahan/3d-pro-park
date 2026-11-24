import * as THREE from 'three';

/**
 * Config-driven third-person follow camera.
 *
 * The camera lerps toward a position expressed in the target's local space
 * (behind + above) and looks slightly ahead of it. Smoothing is exponential
 * and frame-rate independent, so behaviour is identical at 30/60/120 FPS.
 */

export interface VehicleCameraConfig {
  /** Distance behind the target, in world units. */
  distance: number;
  /** Height above the target. */
  height: number;
  /** How far ahead of the target to look. */
  lookAhead: number;
  /** Extra height on the look-at point. */
  lookHeight: number;
  /** Follow stiffness; higher = snappier. */
  followLerp: number;
  /** Camera field of view in degrees. */
  fov: number;
  /** Maximum delta (seconds) accepted per update. */
  maxDelta: number;
}

export const DEFAULT_VEHICLE_CAMERA: VehicleCameraConfig = Object.freeze({
  distance: 7,
  height: 3.2,
  lookAhead: 3,
  lookHeight: 1,
  followLerp: 6,
  fov: 60,
  maxDelta: 0.1,
});

export class VehicleCameraController {
  private readonly camera: THREE.PerspectiveCamera;
  private config: VehicleCameraConfig;

  private target: THREE.Object3D | null = null;

  private readonly desiredPosition = new THREE.Vector3();
  private readonly smoothedLookAt = new THREE.Vector3();
  private readonly targetPosition = new THREE.Vector3();
  private readonly targetQuaternion = new THREE.Quaternion();
  private readonly forward = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private readonly lookAtPoint = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera, config: Partial<VehicleCameraConfig> = {}) {
    this.camera = camera;
    this.config = { ...DEFAULT_VEHICLE_CAMERA, ...config };
    this.applyFov();
    this.snap();
  }

  get currentTarget(): THREE.Object3D | null {
    return this.target;
  }

  /** Updates follow tuning (e.g. per-vehicle camera from its definition). */
  configure(partial: Partial<VehicleCameraConfig>): void {
    this.config = { ...this.config, ...partial };
    this.applyFov();
  }

  /** Current (read-only) tuning. */
  get configSnapshot(): Readonly<VehicleCameraConfig> {
    return this.config;
  }

  /** Changes the followed object. Snaps instantly to avoid a fly-in. */
  setTarget(target: THREE.Object3D | null): void {
    this.target = target;
    this.snap();
  }

  /** Immediately places the camera behind the target (no smoothing). */
  snap(): void {
    const target = this.target;
    if (!target) return;

    this.readTarget();
    this.desiredPosition
      .copy(this.offset.set(0, this.config.height, this.config.distance))
      .applyQuaternion(this.targetQuaternion)
      .add(this.targetPosition);

    this.camera.position.copy(this.desiredPosition);
    this.smoothedLookAt.copy(this.computeLookAt());
    this.camera.lookAt(this.smoothedLookAt);
  }

  /** Per-frame update; safe to call before a target is assigned. */
  update(delta: number): void {
    const target = this.target;
    if (!target) return;

    const dt = Math.max(0, Math.min(delta, this.config.maxDelta));
    const alpha = dt <= 0 ? 1 : 1 - Math.exp(-this.config.followLerp * dt);

    this.readTarget();
    this.desiredPosition
      .copy(this.offset.set(0, this.config.height, this.config.distance))
      .applyQuaternion(this.targetQuaternion)
      .add(this.targetPosition);

    this.camera.position.lerp(this.desiredPosition, alpha);
    this.smoothedLookAt.lerp(this.computeLookAt(), alpha);
    this.camera.lookAt(this.smoothedLookAt);
  }

  dispose(): void {
    this.target = null;
  }

  private computeLookAt(): THREE.Vector3 {
    this.forward.set(0, 0, -1).applyQuaternion(this.targetQuaternion);
    this.lookAtPoint
      .copy(this.targetPosition)
      .addScaledVector(this.forward, this.config.lookAhead);
    this.lookAtPoint.y += this.config.lookHeight;
    return this.lookAtPoint;
  }

  private readTarget(): void {
    const target = this.target;
    if (!target) return;
    target.getWorldPosition(this.targetPosition);
    target.getWorldQuaternion(this.targetQuaternion);
  }

  private applyFov(): void {
    if (this.camera.fov !== this.config.fov) {
      this.camera.fov = this.config.fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
