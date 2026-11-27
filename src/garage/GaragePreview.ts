import * as THREE from 'three';
import { RoadCarFactory, type RoadCarInstance } from '../rendering/RoadCarFactory';
import type { VehicleDefinition } from './vehicles/types';

/**
 * Small 3D garage preview.
 *
 * Uses the SAME `RoadCarFactory` as gameplay (one loading/painting path), owns
 * its own renderer/scene and runs a RAF loop only while visible. `dispose()`
 * releases renderer, geometries, materials and textures so opening/closing the
 * garage cannot leak GPU memory.
 *
 * No OrbitControls: dragging horizontally rotates the model around Y.
 */

const IDLE_SPIN = 0.35; // rad/s
const DRAG_SENSITIVITY = 0.011;

export interface GaragePreviewOptions {
  /** Container that receives the canvas (its size defines the viewport). */
  container: HTMLElement;
  /** Factory instance shared with the game (optional; one is created here). */
  factory?: RoadCarFactory;
}

export class GaragePreview {
  private readonly container: HTMLElement;
  private readonly factory: RoadCarFactory;
  private readonly ownsFactory: boolean;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private car: RoadCarInstance | null = null;

  private rafId: number | null = null;
  private lastTime = 0;
  private yaw = -0.7;
  private dragging = false;
  private dragPointer: number | null = null;
  private lastX = 0;
  private ready = false;
  private disposed = false;
  private readonly bindings: Array<{ target: EventTarget; type: string; handler: EventListener }> = [];

  constructor(options: GaragePreviewOptions) {
    this.container = options.container;
    this.factory = options.factory ?? new RoadCarFactory();
    this.ownsFactory = options.factory === undefined;
  }

  /** True once the WebGL context exists. */
  get isReady(): boolean {
    return this.ready;
  }

  /** True while the RAF loop is running. */
  get isRunning(): boolean {
    return this.rafId !== null;
  }

  /** Creates the renderer/scene lazily and loads the models. */
  async init(): Promise<void> {
    if (this.disposed) return;
    await this.factory.prepare();
    if (this.disposed) return;
    if (!this.renderer) this.createRenderer();
    this.ready = this.renderer !== null;
    if (this.ready) this.resize();
  }

  /** Shows a car (disposes the previous one). */
  show(vehicle: VehicleDefinition, color: string): void {
    if (this.disposed || !this.scene) return;
    this.currentVehicle = vehicle;
    this.disposeCar();
    try {
      this.car = this.factory.create(color, {
        model: vehicle.id,
        isPlayer: false,
        withWheels: true,
      });
      this.car.root.rotation.y = this.yaw;
      // Fit the model to the preview frame (long trucks included).
      const box = new THREE.Box3().setFromObject(this.car.root);
      const size = new THREE.Vector3();
      box.getSize(size);
      const longest = Math.max(size.x, size.z, 0.001);
      const scale = Math.min(1.6, 7.4 / longest);
      this.car.root.scale.multiplyScalar(scale);

      // Re-measure after scaling to sit it on the platform.
      const scaledBox = new THREE.Box3().setFromObject(this.car.root);
      const center = new THREE.Vector3();
      scaledBox.getCenter(center);
      this.car.root.position.set(-center.x, -scaledBox.min.y, -center.z);

      this.scene.add(this.car.root);
    } catch (error) {
      console.warn('[garage] could not build preview car', error);
      this.car = null;
    }
    this.renderOnce();
  }

  /**
   * Repaints the shown car instantly.
   *
   * Rebuilds the instance through the shared factory: geometry is shared with
   * the cached template and palette textures are cached per colour, so this is
   * a few milliseconds and can never desync from the in-game paint.
   */
  repaint(color: string): void {
    if (this.disposed || !this.currentVehicle) return;
    this.show(this.currentVehicle, color);
  }

  /** Starts the idle spin loop. */
  start(): void {
    if (this.disposed || !this.ready || this.rafId !== null) return;
    this.lastTime = performance.now();
    const tick = (now: number): void => {
      if (this.disposed) return;
      const dt = Math.min(0.1, (now - this.lastTime) / 1000);
      this.lastTime = now;
      if (!this.dragging) this.yaw += IDLE_SPIN * dt;
      if (this.car) this.car.root.rotation.y = this.yaw;
      this.renderOnce();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  /** Stops the spin loop (renderer stays alive for a fast reopen). */
  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  /** Resizes the canvas to the container (call on window resize). */
  resize(): void {
    if (!this.renderer || !this.camera) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, true);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderOnce();
  }

  /** Binds pointer/keyboard-free drag rotation to the container. */
  attachInput(): void {
    const el = this.container;
    this.bind(el, 'pointerdown', ((event: PointerEvent) => {
      if (event.button !== undefined && event.button !== 0) return;
      // Never capture pointers that start on the carousel arrows: capture would
      // retarget pointerup and swallow the button's click event.
      const target = event.target as HTMLElement | null;
      if (target?.closest('button')) return;
      this.dragging = true;
      this.dragPointer = event.pointerId;
      this.lastX = event.clientX;
      el.setPointerCapture?.(event.pointerId);
    }) as EventListener);
    this.bind(el, 'pointermove', ((event: PointerEvent) => {
      if (!this.dragging || event.pointerId !== this.dragPointer) return;
      const dx = event.clientX - this.lastX;
      this.lastX = event.clientX;
      this.yaw += dx * DRAG_SENSITIVITY;
      if (this.car) this.car.root.rotation.y = this.yaw;
      if (!this.isRunning) this.renderOnce();
    }) as EventListener);
    const end = (event: PointerEvent): void => {
      if (this.dragPointer !== null && event.pointerId !== this.dragPointer) return;
      this.dragging = false;
      this.dragPointer = null;
    };
    this.bind(el, 'pointerup', end as EventListener);
    this.bind(el, 'pointercancel', end as EventListener);
    this.bind(el, 'lostpointercapture', end as EventListener);
  }

  /** Releases the car, scene, renderer and every GPU resource. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    for (const binding of this.bindings) {
      binding.target.removeEventListener(binding.type, binding.handler);
    }
    this.bindings.length = 0;

    this.disposeCar();

    const scene = this.scene;
    if (scene) {
      for (const child of [...scene.children]) {
        if (child === this.car?.root) continue;
        disposeObject(child);
        scene.remove(child);
      }
    }
    this.scene = null;
    this.camera = null;

    const renderer = this.renderer;
    if (renderer) {
      try {
        renderer.setAnimationLoop(null);
        renderer.dispose();
        renderer.forceContextLoss();
      } catch (error) {
        console.debug('[garage] renderer dispose failed', error);
      }
      renderer.domElement.remove();
    }
    this.renderer = null;
    this.ready = false;

    // The factory is shared with gameplay when injected: never dispose models
    // it owns. A garage-owned factory is released here.
    if (this.ownsFactory) {
      this.factory.disposeCache();
    }
  }

  // --- internals -----------------------------------------------------------

  private currentVehicle: VehicleDefinition | null = null;

  private createRenderer(): void {
    try {
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;';
      this.container.appendChild(renderer.domElement);
      this.renderer = renderer;

      const scene = new THREE.Scene();
      this.scene = scene;

      const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
      camera.position.set(7.2, 4.4, 9.4);
      camera.lookAt(0, 1.0, 0);
      this.camera = camera;

      scene.add(new THREE.HemisphereLight(0xeaf2ff, 0x40484f, 1.1));
      const key = new THREE.DirectionalLight(0xfff4e0, 1.5);
      key.position.set(6, 10, 7);
      key.castShadow = true;
      key.shadow.mapSize.width = 1024;
      key.shadow.mapSize.height = 1024;
      key.shadow.camera.near = 1;
      key.shadow.camera.far = 40;
      key.shadow.camera.left = -9;
      key.shadow.camera.right = 9;
      key.shadow.camera.top = 9;
      key.shadow.camera.bottom = -9;
      key.shadow.bias = -0.0006;
      scene.add(key);
      const fill = new THREE.DirectionalLight(0x9dc3ff, 0.45);
      fill.position.set(-8, 5, -6);
      scene.add(fill);

      // Platform + soft contact shadow under the car.
      const platform = new THREE.Mesh(
        new THREE.CylinderGeometry(6.4, 6.8, 0.32, 48),
        new THREE.MeshStandardMaterial({ color: 0x232a32, roughness: 0.85, metalness: 0.15 }),
      );
      platform.position.y = -0.16;
      platform.receiveShadow = true;
      scene.add(platform);

      const shadowPlane = new THREE.Mesh(
        new THREE.CircleGeometry(5.2, 40),
        new THREE.MeshBasicMaterial({
          color: 0x0b0f14,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
        }),
      );
      shadowPlane.rotation.x = -Math.PI / 2;
      shadowPlane.position.y = 0.005;
      scene.add(shadowPlane);
    } catch (error) {
      console.warn('[garage] WebGL preview unavailable', error);
      this.renderer = null;
    }
  }

  private renderOnce(): void {
    const renderer = this.renderer;
    const scene = this.scene;
    const camera = this.camera;
    if (!renderer || !scene || !camera) return;
    try {
      renderer.render(scene, camera);
    } catch (error) {
    }
  }

  private disposeCar(): void {
    if (!this.car) return;
    this.car.root.removeFromParent();
    this.car.dispose();
    this.car = null;
    this.currentVehicle = null;
  }

  private bind(target: EventTarget, type: string, handler: EventListener): void {
    target.addEventListener(type, handler);
    this.bindings.push({ target, type, handler });
  }
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose?.();
    const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const material of materials) {
      const standard = material as THREE.MeshStandardMaterial;
      standard.map?.dispose?.();
      standard.dispose();
    }
  });
}
