import * as THREE from 'three';
import { EventBus } from './EventBus';
import { GameLoop } from './GameLoop';
import { DisposableBag } from './Disposable';
import type { LevelContent, LevelLoader } from './LevelContent';
import { APP_CONFIG } from '../config/appConfig';
import {
  createRendererHost,
  type RendererHost,
  type RendererHostOptions,
  type RendererSize,
} from '../rendering/RendererFactory';
import { SceneManager } from '../rendering/SceneManager';
import {
  VehicleCameraController,
  type VehicleCameraConfig,
} from '../rendering/VehicleCameraController';
import { createPlaceholderLevel } from '../rendering/PlaceholderLevel';

/** Typed engine events (subscribed via `engine.events.on(...)`). */
export type EngineEvents = {
  'engine:started': { timestamp: number };
  'engine:stopped': { timestamp: number };
  'engine:resized': RendererSize;
  'engine:disposed': { released: string[] };
  'level:loaded': { levelId: string };
  'level:load-failed': { levelId: string; message: string };
};

export interface GameEngineOptions {
  /** Element the canvas fills. Must have a resolved size (CSS height 100%). */
  container: HTMLElement;
  /** Renderer pixel-ratio clamp. Defaults to APP_CONFIG.MAX_PIXEL_RATIO. */
  maxPixelRatio?: number;
  /** MSAA. Default false (mobile). */
  antialias?: boolean;
  /** Shadow maps. Default false (mobile). */
  shadows?: boolean;
  /** Level source; replace with MapBuilder in Phase 5. */
  levelLoader?: LevelLoader;
  /** Camera tuning overrides. */
  cameraConfig?: Partial<VehicleCameraConfig>;
  /** Scene fog. Default false. */
  fog?: boolean;
  /** Start the RAF loop in the constructor. Default false. */
  autoStart?: boolean;
  /** Renderer host factory; overridable for headless tests. */
  rendererFactory?: (options: RendererHostOptions) => RendererHost;
}

/**
 * Owns the Three.js scene, renderer, camera rig, fixed-step loop and level
 * content. `loadLevel` is the single seam for Phase 5 map data.
 */
export class GameEngine {
  readonly events = new EventBus<EngineEvents>();
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  private readonly container: HTMLElement;
  private readonly rendererHost: RendererHost;
  private readonly sceneManager: SceneManager;
  private readonly cameraController: VehicleCameraController;
  private readonly loop: GameLoop;
  private readonly resizeDisposables = new DisposableBag();
  private readonly levelLoader: LevelLoader;

  private level: LevelContent | null = null;
  private started = false;
  private disposed = false;

  constructor(options: GameEngineOptions) {
    this.container = options.container;
    this.levelLoader = options.levelLoader ?? createPlaceholderLevel;

    this.sceneManager = new SceneManager({ fog: options.fog ?? false });
    this.scene = this.sceneManager.scene;

    this.rendererHost = (options.rendererFactory ?? createRendererHost)({
      container: this.container,
      maxPixelRatio: options.maxPixelRatio ?? APP_CONFIG.MAX_PIXEL_RATIO,
      antialias: options.antialias ?? false,
      shadows: options.shadows ?? false,
    });

    this.camera = new THREE.PerspectiveCamera(options.cameraConfig?.fov ?? 60, 1, 0.1, 500);
    this.camera.position.set(0, 6, 12);
    this.camera.lookAt(0, 1, 0);

    this.cameraController = new VehicleCameraController(this.camera, options.cameraConfig);

    this.loop = new GameLoop({
      fixedUpdate: (fixedDelta) => this.fixedUpdate(fixedDelta),
      render: (alpha, delta) => this.renderFrame(alpha, delta),
    });

    this.setupResize();
    this.resize();

    if (options.autoStart) this.start();
  }

  get renderer(): THREE.WebGLRenderer {
    return this.rendererHost.renderer;
  }

  get canvas(): HTMLCanvasElement {
    return this.rendererHost.canvas;
  }

  get isRunning(): boolean {
    return this.loop.isRunning;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  get currentLevel(): LevelContent | null {
    return this.level;
  }

  /** Starts the RAF loop. */
  start(): void {
    if (this.disposed) {
      console.warn('[engine] start() ignored: engine is disposed');
      return;
    }
    if (this.started && this.loop.isRunning) return;
    this.started = true;
    this.loop.start();
    this.events.emit('engine:started', { timestamp: Date.now() });
  }

  /** Stops the RAF loop (renderer/scene stay alive for a later restart). */
  stop(): void {
    if (!this.loop.isRunning) {
      this.started = false;
      return;
    }
    this.loop.stop();
    this.started = false;
    this.events.emit('engine:stopped', { timestamp: Date.now() });
  }

  /**
   * Swaps level content through the injected loader.
   * Phase 4 default loader builds the placeholder box car.
   */
  async loadLevel(levelId: string, loader?: LevelLoader): Promise<LevelContent | null> {
    if (this.disposed) return null;

    this.disposeLevel();

    try {
      const resolve = loader ?? this.levelLoader;
      const level = await resolve(levelId);

      // Engine may have been disposed while an async loader was pending.
      if (this.disposed) {
        level.dispose();
        return null;
      }

      this.level = level;
      this.sceneManager.setWorld(level.root);
      if (level.cameraTarget) this.cameraController.setTarget(level.cameraTarget);
      this.events.emit('level:loaded', { levelId });
      return level;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('[engine] level load failed', { levelId, error });
      this.events.emit('level:load-failed', { levelId, message });
      return null;
    }
  }

  /** Measures the container and resizes renderer + camera projection. */
  resize(): RendererSize {
    const width = Math.max(
      1,
      Math.floor(this.container.clientWidth || this.container.getBoundingClientRect().width || 0),
    );
    const height = Math.max(
      1,
      Math.floor(this.container.clientHeight || this.container.getBoundingClientRect().height || 0),
    );

    const size = this.rendererHost.resize(width, height);
    this.camera.aspect = size.width / size.height;
    this.camera.updateProjectionMatrix();
    this.events.emit('engine:resized', size);
    return size;
  }

  /**
   * Releases every resource in a fixed, logged order:
   * RAF -> resize listeners -> level -> scene (geometry/material) ->
   * camera rig -> renderer/canvas -> event listeners.
   */
  dispose(): string[] {
    if (this.disposed) return [];
    this.disposed = true;

    const released: string[] = [];

    this.loop.stop();
    this.loop.dispose();
    released.push('game-loop:RAF(cancelAnimationFrame)');

    for (const label of this.resizeDisposables.dispose()) {
      released.push(`listener:${label}`);
    }

    released.push(...this.disposeLevel());

    const sceneDisposal = this.sceneManager.dispose();
    released.push(...sceneDisposal.released);

    this.cameraController.dispose();
    released.push('camera-controller');

    released.push(...this.rendererHost.dispose());

    const listenerCount = this.events.size;
    this.events.emit('engine:disposed', { released });
    this.events.clear();
    released.push(`event-listeners:${listenerCount}`);

    for (const label of released) console.info(`[engine] disposed ${label}`);
    return released;
  }

  private disposeLevel(): string[] {
    const level = this.level;
    if (!level) return [];
    this.level = null;
    this.cameraController.setTarget(null);
    try {
      return level.dispose().map((label) => `level:${level.levelId}:${label}`);
    } catch (error) {
      console.warn('[engine] level dispose failed', error);
      return [`level:${level.levelId}:dispose-failed`];
    }
  }

  private fixedUpdate(fixedDelta: number): void {
    this.level?.update?.(fixedDelta);
  }

  private renderFrame(_alpha: number, delta: number): void {
    this.cameraController.update(delta);
    this.rendererHost.renderer.render(this.scene, this.camera);
  }

  private setupResize(): void {
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => this.resize());
      observer.observe(this.container);
      this.resizeDisposables.addFn(() => observer.disconnect(), 'resize-observer');
    }

    if (typeof window !== 'undefined') {
      const handleResize = (): void => {
        this.resize();
      };
      window.addEventListener('resize', handleResize);
      window.addEventListener('orientationchange', handleResize);
      this.resizeDisposables.addFn(() => {
        window.removeEventListener('resize', handleResize);
        window.removeEventListener('orientationchange', handleResize);
      }, 'window-resize+orientationchange');
    }
  }
}
