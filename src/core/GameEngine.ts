import * as THREE from 'three';
import { EventBus } from './EventBus';
import { GameLoop } from './GameLoop';
import { DisposableBag } from './Disposable';
import type {
  LevelContent,
  LevelEnvironment,
  LevelGameplay,
  LevelLoader,
} from './LevelContent';
import { APP_CONFIG } from '../config/appConfig';
import {
  createRendererHost,
  type RendererHost,
  type RendererHostOptions,
  type RendererSize,
} from '../rendering/RendererFactory';
import { DEFAULT_BACKGROUND, SceneManager } from '../rendering/SceneManager';
import {
  VehicleCameraController,
  type VehicleCameraConfig,
} from '../rendering/VehicleCameraController';
import { MapBuilder } from '../rendering/MapBuilder';
import { PropFactory } from '../rendering/PropFactory';
import { buildStreetEnvironment, buildStreetLevel } from '../rendering/streetLevelBuilder';
import {
  getStreetLevel,
  streetIndexFromMapId,
  streetToGameMap,
} from '../content/street/streetLevel';
import { buildEnvironment } from '../rendering/EnvironmentFactory';
import { VehicleFactory, type CreatedVehicle } from '../rendering/VehicleFactory';
import type { MapRepository } from '../content/maps/MapRepository';
import { JsonMapRepository } from '../content/maps/JsonMapRepository';
import type { PrefabRepository, Prefab } from '../content/prefabs/types';
import { JsonPrefabRepository } from '../content/prefabs/PrefabRepository';
import type { VehicleRepository } from '../content/cars/VehicleRepository';
import { JsonVehicleRepository } from '../content/cars/JsonVehicleRepository';
import type { VehicleDef } from '../content/cars/types';
import { getCarAsset } from '../content/manifest/assets';
import type { Collider, GameMap } from '../content/maps/types';
import { InputManager } from '../input/InputManager';
import type { GameInputState } from '../input/types';
import { VehicleController } from '../gameplay/VehicleController';
import { testCollisionOBB, vehicleOBB } from '../gameplay/CollisionSystem';
import { ParkingObjective } from '../gameplay/ParkingObjective';
import { ScoringSystem, type LevelCompletedPayload } from '../gameplay/ScoringSystem';

/** Default player vehicle id (content/cars/<id>.json). Hero = SPORT_CAR_01. */
export const DEFAULT_VEHICLE_ID = 'sport_red';

/** Typed engine events (subscribed via `engine.events.on(...)`). */
export type EngineEvents = {
  'engine:started': { timestamp: number };
  'engine:stopped': { timestamp: number };
  'engine:resized': RendererSize;
  'engine:disposed': { released: string[] };
  'level:loaded': { levelId: string };
  'level:load-failed': { levelId: string; message: string };
  'level:completed': LevelCompletedPayload;
  'level:failed': { levelId: string; reason: 'collision' };
  'vehicle:collision': { colliderId: string; tag: string; penetration: number };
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
  /** Overrides the JSON map loader (tests/legacy placeholder). */
  levelLoader?: LevelLoader;
  /** Map source. Defaults to bundled JSON maps. */
  mapRepository?: MapRepository;
  /** Prefab source. Defaults to bundled JSON prefabs. */
  prefabRepository?: PrefabRepository;
  /** Vehicle definitions. Defaults to bundled JSON vehicles. */
  vehicleRepository?: VehicleRepository;
  /** Player vehicle id. Defaults to `sport_red` (hero car, SPORT_CAR_01). */
  vehicleId?: string;
  /** Vehicle model builder. Defaults to a new `VehicleFactory`. */
  vehicleFactory?: VehicleFactory;
  /** Input source. Defaults to an `InputManager` with no adapters. */
  inputManager?: InputManager;
  /** Camera tuning overrides (merged over the vehicle's own camera block). */
  cameraConfig?: Partial<VehicleCameraConfig>;
  /** Distance fog for levels without their own environment. Default false. */
  fog?: boolean;
  /** Start the RAF loop in the constructor. Default false. */
  autoStart?: boolean;
  /** Renderer host factory; overridable for headless tests. */
  rendererFactory?: (options: RendererHostOptions) => RendererHost;
}

/** Gameplay bundle attached to a loaded level. */
interface GameplaySession {
  controller: VehicleController;
  vehicle: CreatedVehicle;
  objective: ParkingObjective;
  scoring: ScoringSystem;
  colliders: readonly Collider[];
  collisionCooldown: number;
  /** Seconds left where contacts are ignored (spawn is never a false positive). */
  graceRemaining: number;
  /** Set once the level was failed so a restart is queued exactly once. */
  failed: boolean;
}

/**
 * Owns the Three.js scene, renderer, camera rig, fixed-step loop and level
 * content. `loadLevel(id)` resolves JSON map + prefabs + the player vehicle and
 * wires physics, collisions and the parking objective.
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
  private readonly mapRepository: MapRepository;
  private readonly prefabRepository: PrefabRepository;
  private readonly vehicleRepository: VehicleRepository;
  private readonly vehicleFactory: VehicleFactory;
  private readonly propFactory: PropFactory;
  private readonly input: InputManager;
  private readonly cameraOverrides: Partial<VehicleCameraConfig> | undefined;
  private vehicleId: string;
  private fogEnabled: boolean;

  private level: LevelContent | null = null;
  private prefabs: Map<string, Prefab> | null = null;
  private gameplay: GameplaySession | null = null;
  private started = false;
  private disposed = false;
  private simSeconds = 0;
  /** Level id queued for a collision restart (handled between fixed steps). */
  private pendingRestart: string | null = null;
  /** Seconds after spawn during which contacts are ignored. */
  private readonly spawnGraceSeconds = 0.6;

  constructor(options: GameEngineOptions) {
    this.container = options.container;
    this.mapRepository = options.mapRepository ?? new JsonMapRepository();
    this.prefabRepository = options.prefabRepository ?? new JsonPrefabRepository();
    this.vehicleRepository = options.vehicleRepository ?? new JsonVehicleRepository();
    this.vehicleFactory = options.vehicleFactory ?? new VehicleFactory();
    this.propFactory = new PropFactory();
    this.input = options.inputManager ?? new InputManager();
    this.cameraOverrides = options.cameraConfig;
    this.vehicleId = options.vehicleId ?? DEFAULT_VEHICLE_ID;
    // Fog follows the map unless the player turns it off (settings toggle).
    this.fogEnabled = options.fog ?? true;
    this.levelLoader = options.levelLoader ?? ((levelId) => this.buildJsonLevel(levelId));

    this.sceneManager = new SceneManager({ fog: this.fogEnabled });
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

  /** Solid colliders of the active level (world space). */
  get colliders(): readonly Collider[] {
    return this.level?.colliders ?? [];
  }

  /** Live vehicle state (null before a level is loaded). */
  get vehicleState(): VehicleController['state'] | null {
    return this.gameplay?.controller.state ?? null;
  }

  /** Live parking progress (null before a level is loaded). */
  get parkingState(): ParkingObjective['state'] | null {
    return this.gameplay?.objective.state ?? null;
  }

  /** Collisions recorded this run. */
  get collisionCount(): number {
    return this.gameplay?.scoring.collisionCount ?? 0;
  }

  /** Currently selected player vehicle id. */
  get selectedVehicleId(): string {
    return this.vehicleId;
  }

  /**
   * Swaps the player vehicle. Reloads the active level so the new model and
   * handling apply immediately (menu/garage use).
   */
  async setVehicleId(vehicleId: string): Promise<void> {
    if (vehicleId === this.vehicleId) return;
    this.vehicleId = vehicleId;
    const levelId = this.level?.levelId;
    if (levelId) await this.loadLevel(levelId);
  }

  /** The engine's input manager (register adapters here). */
  get inputManager(): InputManager {
    return this.input;
  }

  /**
   * Applies player visual preferences (settings screen).
   * Safe to call at any time; re-applies fog for the active level.
   */
  setVisuals(options: { shadows?: boolean; fog?: boolean }): void {
    if (this.disposed) return;

    if (typeof options.shadows === 'boolean') {
      this.rendererHost.renderer.shadowMap.enabled = options.shadows;
      this.scene.traverse((object) => {
        const mesh = object as unknown as { castShadow?: boolean; receiveShadow?: boolean };
        if (typeof mesh.castShadow === 'boolean') mesh.castShadow = options.shadows === true;
        if (typeof mesh.receiveShadow === 'boolean') mesh.receiveShadow = options.shadows === true;
      });
    }

    if (typeof options.fog === 'boolean' && options.fog !== this.fogEnabled) {
      this.fogEnabled = options.fog;
      this.applyEnvironment(this.level?.environment);
    }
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
   * Swaps level content through the injected loader (JSON maps by default).
   * Resolves to the built level, or `null` when loading failed.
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
      this.simSeconds = 0;
      this.sceneManager.setWorld(level.root);
      this.applyEnvironment(level.environment);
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
   * RAF -> resize listeners -> level (gameplay + vehicle + map) ->
   * scene (environment + geometry/material) -> camera rig -> renderer/canvas ->
   * event listeners.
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

  // --- internals -----------------------------------------------------------

  /**
   * Street level path: 2D layout data -> ported scenery + colliders from the
   * SAME arrays. Returns `null` when the id is not a street level.
   */
  private async buildStreetLevelContent(levelId: string): Promise<LevelContent | null> {
    const index = streetIndexFromMapId(levelId);
    if (index === null) return null;
    const streetLevel = getStreetLevel(index);
    if (!streetLevel) return null;

    const vehicleDef = await this.vehicleRepository.getVehicle(this.vehicleId);
    const def = vehicleDef ?? (await this.fallbackVehicleDef());

    const built = buildStreetLevel(levelId, this.rendererHost.renderer.capabilities.getMaxAnisotropy());
    if (!built) return null;

    const vehicle = await this.vehicleFactory.createVehicle(
      def,
      getCarAsset(def.model),
      this.rendererHost.renderer,
    );
    // Street scene is scaled as one block; the player car lives in world units.
    built.root.add(vehicle.root);

    const map = streetToGameMap(streetLevel, index);
    const gameplay = this.createGameplay(map, built.colliders, vehicle, def);
    this.gameplay = gameplay.session;

    const environment = buildStreetEnvironment();
    const levelEnvironment: LevelEnvironment = {
      root: environment.root,
      background: environment.background,
      fog: null,
      fogDensity: environment.fogDensity,
    };

    const levelGameplay: LevelGameplay = {
      update: (dt, input) => gameplay.update(dt, input),
      dispose: () => {
        const labels = gameplay.dispose();
        this.gameplay = null;
        return labels;
      },
    };

    this.cameraController.configure({
      distance: def.camera.distance,
      height: def.camera.height,
      lookAhead: def.camera.lookAhead,
      fov: def.camera.fov,
      ...this.cameraOverrides,
    });

    return {
      levelId: map.id,
      root: built.root,
      cameraTarget: vehicle.root,
      colliders: built.colliders,
      environment: levelEnvironment,
      gameplay: levelGameplay,
      update: (fixedDelta) => built.update(fixedDelta),
      dispose: () => {
        const released: string[] = [];
        try {
          released.push(...levelGameplay.dispose());
        } catch (error) {
          console.warn('[engine] street gameplay dispose failed', error);
        }
        released.push(...environment.dispose());
        released.push(...vehicle.dispose());
        released.push(...built.dispose());
        return released;
      },
    };
  }

  /**
   * JSON map + prefabs + player vehicle -> `LevelContent` with gameplay.
   * Phase 5's map/collider/environment contract is preserved; the only change
   * is that the primitive player box is replaced by `VehicleFactory` output.
   */
  private async buildJsonLevel(levelId: string): Promise<LevelContent> {
    // Street levels (1..50) use the 2D layout data + ported scenery renderer.
    const street = await this.buildStreetLevelContent(levelId);
    if (street) return street;

    const [map, prefabList, vehicleDef] = await Promise.all([
      this.mapRepository.getMap(levelId),
      this.getPrefabs(),
      this.vehicleRepository.getVehicle(this.vehicleId),
    ]);
    const def = vehicleDef ?? (await this.fallbackVehicleDef());

    const builder = new MapBuilder({
      prefabs: prefabList,
      createPlayer: false,
      propLoader: (prop) => this.propFactory.create(prop),
    });
    const built = await builder.buildAsync(map);

    const vehicle = await this.vehicleFactory.createVehicle(
      def,
      getCarAsset(def.model),
      this.rendererHost.renderer,
    );
    built.group.add(vehicle.root);

    const gameplay = this.createGameplay(map, built.colliders, vehicle, def);
    this.gameplay = gameplay.session;

    const environment = buildEnvironment(map.environment);
    const levelEnvironment: LevelEnvironment = {
      root: environment.group,
      background: environment.background,
      fog: environment.fog,
      fogDensity: environment.fogDensity,
    };

    const levelGameplay: LevelGameplay = {
      update: (dt, input) => gameplay.update(dt, input),
      dispose: () => {
        const labels = gameplay.dispose();
        this.gameplay = null;
        return labels;
      },
    };

    this.cameraController.configure({
      distance: def.camera.distance,
      height: def.camera.height,
      lookAhead: def.camera.lookAhead,
      fov: def.camera.fov,
      ...this.cameraOverrides,
    });

    return {
      levelId: map.id,
      root: built.group,
      cameraTarget: vehicle.root,
      colliders: built.colliders,
      environment: levelEnvironment,
      gameplay: levelGameplay,
      dispose: () => {
        const released: string[] = [];
        try {
          released.push(...levelGameplay.dispose());
        } catch (error) {
          console.warn('[engine] gameplay dispose failed', error);
        }
        released.push(...vehicle.dispose());
        released.push(...built.dispose());
        return released;
      },
    };
  }

  /** Wires controller + collision + objective + scoring for one level. */
  private createGameplay(
    map: GameMap,
    colliders: readonly Collider[],
    vehicle: CreatedVehicle,
    def: VehicleDef,
  ): { session: GameplaySession; update: (dt: number, input: GameInputState) => void; dispose: () => string[] } {
    const spawn = map.spawn;
    const controller = VehicleController.fromDefinition(def, {
      spawn: { x: spawn.position[0], z: spawn.position[2], heading: spawn.rotationY },
    });
    controller.state.y = spawn.position[1];

    const scoring = new ScoringSystem({
      starConfig: map.rules.starConfig ?? undefined,
    });
    scoring.begin(0);

    const spot = map.objective.parkingSpot;
    const objective = new ParkingObjective(
      {
        spotPos: { x: spot.position[0], z: spot.position[2] },
        headingY: spot.rotationY,
        // Per-map difficulty when present; the Phase 6 defaults keep the
        // handcrafted maps (level_001, mall_lot_01) behaving exactly as before.
        posTolerance:
          map.objective.posTolerance ?? Math.max(spot.size.width, spot.size.depth) * 0.45,
        angleToleranceDeg: map.objective.angleToleranceDeg ?? 25,
        requiredSecondsInside: map.objective.requiredSecondsInside ?? 2,
      },
      {
        levelId: map.id,
        events: this.events,
        scoring,
        collisionCount: () => scoring.collisionCount,
      },
    );

    vehicle.root.position.set(spawn.position[0], spawn.position[1], spawn.position[2]);
    vehicle.root.rotation.y = spawn.rotationY;

    const size = def.collider.size;
    const offsetY = def.collider.centerOffset[1];
    const colliderCount = colliders.length;
    const session: GameplaySession = {
      controller,
      vehicle,
      objective,
      scoring,
      colliders,
      collisionCooldown: 0,
      graceRemaining: this.spawnGraceSeconds,
      failed: false,
    };

    const update = (dt: number, input: GameInputState): void => {
      if (!(dt > 0)) return;
      this.simSeconds += dt;

      if (session.graceRemaining > 0) session.graceRemaining = Math.max(0, session.graceRemaining - dt);

      const state = controller.update(dt, input);

      // --- collision resolve ------------------------------------------------
      if (session.collisionCooldown > 0) session.collisionCooldown -= dt;
      if (colliderCount > 0 && session.graceRemaining <= 0) {
        const obb = vehicleOBB(state.x, state.z, offsetY, size, state.heading);
        const result = testCollisionOBB(obb, session.colliders);
        if (result.hit) {
          // Push out along the surface normal and kill the speed into it.
          state.x += result.normal[0] * result.minPenetration;
          state.z += result.normal[2] * result.minPenetration;
          controller.stop();
          if (session.collisionCooldown <= 0) {
            session.collisionCooldown = 0.35;
            scoring.addCollision();
            // Diagnose the exact box that was hit (type + id + rect).
            console.debug('[collision]', {
              type: result.tag,
              id: result.colliderId,
              normal: result.normal.map((v) => Number(v.toFixed(2))),
              penetration: Number(result.minPenetration.toFixed(3)),
              at: [Number(state.x.toFixed(2)), Number(state.z.toFixed(2))],
            });
            this.events.emit('vehicle:collision', {
              colliderId: result.colliderId,
              tag: result.tag,
              penetration: result.minPenetration,
            });

            // Game rule: the first solid contact ends the run — unless the
            // level was already completed (winning beats crashing).
            if (!objective.isCompleted && !session.failed) {
              session.failed = true;
              this.events.emit('level:failed', { levelId: map.id, reason: 'collision' });
              this.pendingRestart = map.id;
            }
          }
        }
      }

      // --- parking objective ------------------------------------------------
      objective.update(dt, state);

      // --- render sync (fixed step -> visual) --------------------------------
      vehicle.root.position.set(state.x, state.y, state.z);
      vehicle.root.rotation.y = state.heading;
    };

    const dispose = (): string[] => {
      const released: string[] = [];
      objective.reset();
      released.push('gameplay:objective');
      released.push(`gameplay:vehicle:${def.id}`);
      return released;
    };

    return { session, update, dispose };
  }

  /** Last-resort definition if the repository lost the default car. */
  private async fallbackVehicleDef(): Promise<VehicleDef> {
    const vehicles = await this.vehicleRepository.listVehicles();
    const first = vehicles[0];
    if (first) return first;
    console.warn('[engine] no vehicle definitions found, using built-in defaults');
    return {
      schemaVersion: 1,
      id: 'fallback_car',
      name: 'Fallback',
      model: 'car_hero',
      collider: { type: 'box', centerOffset: [0, 0.75, 0], size: [1.8, 1.4, 4.2] },
      handling: {
        maxSpeed: 100,
        accel: 28,
        brake: 60,
        steerRate: 1.2,
        steerResponse: 6,
        drag: 0.35,
        rollFriction: 8,
        turnRadius: 6,
      },
      skinTargets: { body: ['body'], wheels: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] },
      camera: { distance: 7, height: 3.2, lookAhead: 3, fov: 60 },
      placeholder: true,
    };
  }

  private async getPrefabs(): Promise<ReadonlyMap<string, Prefab>> {
    if (this.prefabs) return this.prefabs;
    const list = await this.prefabRepository.listPrefabs();
    this.prefabs = new Map(list.map((prefab) => [prefab.id, prefab]));
    return this.prefabs;
  }

  private applyEnvironment(environment: LevelEnvironment | undefined): void {
    const fogAllowed = this.fogEnabled;
    const applyFog = (color: number, density: number): void => {
      this.scene.fog = fogAllowed && density > 0 ? new THREE.FogExp2(color, density) : null;
    };

    if (!environment) {
      this.sceneManager.setEnvironment(null);
      this.scene.background = new THREE.Color(DEFAULT_BACKGROUND);
      this.scene.fog = fogAllowed ? new THREE.Fog(DEFAULT_BACKGROUND, 40, 140) : null;
      return;
    }

    this.sceneManager.setEnvironment(environment.root);
    this.scene.background = new THREE.Color(environment.background);

    const density = environment.fogDensity ?? 0;
    if (density > 0) {
      applyFog(environment.fog?.color ?? environment.background, density);
    } else {
      this.scene.fog = fogAllowed && environment.fog
        ? new THREE.Fog(environment.fog.color, environment.fog.near, environment.fog.far)
        : null;
    }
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
    // A queued restart is handled between steps so we never dispose the level
    // from inside its own update().
    const restartId = this.pendingRestart;
    if (restartId !== null) {
      this.pendingRestart = null;
      this.loop.stop();
      void this.loadLevel(restartId).finally(() => {
        if (!this.disposed && this.started) this.loop.start();
      });
      return;
    }

    const level = this.level;
    if (!level) return;

    if (level.gameplay) {
      const input = this.input.getState();
      level.gameplay.update(fixedDelta, input);
    }

    level.update?.(fixedDelta);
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
