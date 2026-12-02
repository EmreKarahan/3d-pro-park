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
import { StreetScene } from '../rendering/streetScene';
import {
  RoadCarFactory,
  disposeRoadCarSharedAssets,
  pickTrafficModel,
  roadCarModelForVehicle,
  roadCarPaintForVehicle,
  type RoadCarInstance,
} from '../rendering/RoadCarFactory';
import { buildRoadEnvironment } from '../rendering/RoadEnvironment';
import { RoadCameraRig } from '../rendering/RoadCameraRig';
import { RoadGameplay, type CollisionDebug } from '../gameplay/RoadGameplay';
import {
  CRASH_RESTART_DELAY_SECONDS,
  collisionTag,
  vehicleBodyShape,
} from '../gameplay/collisionRules';
import { roadLevelFromId, to3DX, to3DZ } from '../content/roads/levels';
import { getChamferedCorners } from '../content/roads/geometry2d';
import { vehicleRegistry } from '../garage/VehicleRegistry';
import type { StreetLevel } from '../content/street/streetLevel';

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
  /** Road levels: elapsed run time (seconds), every fixed step. */
  'road:tick': { levelId: string; elapsedSeconds: number };
  /** Road levels: parking progress 0..1 while inside the bay. */
  'road:parking': { levelId: string; progress: number; inside: boolean };
  /** Road levels: current camera mode name. */
  'road:camera': { mode: string };
  /** Normalised speed + brake state, every fixed step (audio). */
  'drive:state': { speed01: number; braking: boolean };
  /** A collision happened this step (audio). */
  'drive:crash': Record<string, never>;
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
  /** Custom paint for the player car (`#rrggbb`). Defaults to the model's own. */
  vehicleColor?: string;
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
  private vehicleColor: string | null;
  private fogEnabled: boolean;

  private level: LevelContent | null = null;
  private prefabs: Map<string, Prefab> | null = null;
  private gameplay: GameplaySession | null = null;
  private started = false;
  private disposed = false;
  private simSeconds = 0;
  /** Level id queued for a collision restart (handled between fixed steps). */
  private pendingRestart: string | null = null;
  /** Simulation time at which the queued restart may run (crash message). */
  private pendingRestartAt = 0;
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
    this.vehicleColor = options.vehicleColor ?? null;
    // Fog follows the map unless the player turns it off (settings toggle).
    this.fogEnabled = options.fog ?? true;
    this.levelLoader = options.levelLoader ?? ((levelId) => this.resolveLevel(levelId));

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
    const road = this.level?.getVehicleState?.();
    if (road) return road as VehicleController['state'];
    return this.gameplay?.controller.state ?? null;
  }

  /** Current speed magnitude (2D units/s for road levels) for input gating. */
  get currentSpeed(): number {
    const road = this.level?.getVehicleState?.();
    if (road) return Math.abs(road.speed);
    return Math.abs(this.gameplay?.controller.state.speed ?? 0);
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

  /** Current player paint (`#rrggbb`, null = model default). */
  get selectedVehicleColor(): string | null {
    return this.vehicleColor;
  }

  /** Changes the player paint and reloads the active level so it applies. */
  async setVehicleColor(color: string | null): Promise<void> {
    if (color === this.vehicleColor) return;
    this.vehicleColor = color;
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

    // An explicit load supersedes a queued crash restart. Without this a
    // restart from the previous level could fire afterwards and replace the
    // level the player just picked.
    this.pendingRestart = null;
    this.pendingRestartAt = 0;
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

  /** Routes `level_001..050` to the 2D road system, other ids to JSON maps. */
  private resolveLevel(levelId: string): LevelContent | Promise<LevelContent> {
    if (roadLevelFromId(levelId)) return this.buildRoadLevel(levelId);
    return this.buildJsonLevel(levelId);
  }

  /** Cycles the active level's camera (road rig). Returns the mode name. */
  cycleCameraMode(): string | null {
    const mode = this.level?.cameraCycle?.() ?? null;
    if (mode) this.events.emit('road:camera', { mode });
    return mode;
  }

  /** Forwards a camera drag to the active level rig (touch/mouse look). */
  dragCamera(dx: number, dy: number): void {
    this.level?.cameraDrag?.(dx, dy);
  }

  /**
   * Builds a road level from the verbatim 2D data: scenery + cones + parked
   * cars + movers + target marker, with gameplay driven entirely by 2D math.
   */
  private async buildRoadLevel(levelId: string): Promise<LevelContent> {
    const parsed = roadLevelFromId(levelId);
    if (!parsed) throw new Error(`not a road level: ${levelId}`);
    const { index, level } = parsed;
    const renderer = this.rendererHost.renderer;
    const shadows = renderer.shadowMap.enabled;

    const root = new THREE.Group();
    root.name = `road-level:${levelId}`;
    // Debug/verification hook: the exact 2D data both physics and scenery use.
    root.userData['levelData'] = level;

    StreetScene.build(level as unknown as StreetLevel, root, index, renderer.capabilities.getMaxAnisotropy());

    // Debug collider overlay for the street/road levels (`?debug=1`). Without
    // this the street pipeline drew no boxes, so "ghost collision" reports could
    // not be checked against the geometry. Same 2D arrays as the physics.
    {
      const params =
        typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const debug =
        params !== null &&
        (params.get('debugRoad') === '1' ||
          params.get('debug') === 'colliders' ||
          params.get('debug') === '1' ||
          params.get('debug') === 'true');
      if (debug) {
        const material = new THREE.MeshBasicMaterial({
          color: 0xff2222,
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
        });
        const geometries: THREE.BufferGeometry[] = [];
        const addBox = (
          w2d: number,
          h2d: number,
          x2d: number,
          y2d: number,
          angle = 0,
          height = 0.7,
        ): void => {
          const geo = new THREE.BoxGeometry(w2d * 0.1, height, h2d * 0.1);
          geometries.push(geo);
          const mesh = new THREE.Mesh(geo, material);
          mesh.position.set(to3DX(x2d), 0.35, to3DZ(y2d));
          mesh.rotation.y = -angle;
          mesh.name = 'debug-collider';
          root.add(mesh);
        };
        // Walls are TOP-LEFT rects -> centre.
        for (const w of level.walls) addBox(w.w, w.h, w.x + w.w / 2, w.y + w.h / 2);
        for (const p of level.parkedCars) addBox(p.w, p.h, p.x, p.y, p.angle);
        for (const m of level.movers) addBox(m.w, m.h, m.x, m.y, m.angle);
        for (const c of level.cones) {
          const radius = (c.r ?? 10) * 0.1;
          const geo = new THREE.CylinderGeometry(radius, radius, 0.7, 12);
          geometries.push(geo);
          const mesh = new THREE.Mesh(geo, material);
          mesh.position.set(to3DX(c.x), 0.35, to3DZ(c.y));
          mesh.name = 'debug-collider';
          root.add(mesh);
        }
        // Release with the level.
        const disposeOverlay = (): void => {
          for (const geo of geometries) geo.dispose();
          material.dispose();
        };
        root.userData['disposeDebugOverlay'] = disposeOverlay;
      }
    }

    const carFactory = new RoadCarFactory();
    await carFactory.prepare();

    // The player drives the car selected in the garage (mapped to the authored
    // GLB); traffic cycles through every authored model for street variety.
    const playerDef = await this.vehicleRepository.getVehicle(this.vehicleId);
    // Registry ids (garage) are used directly; legacy JSON vehicle ids are
    // mapped through their `model` key so old saves keep working.
    const registryVehicle = vehicleRegistry.getVehicle(this.vehicleId);
    const playerModel = registryVehicle
      ? this.vehicleId
      : roadCarModelForVehicle(playerDef?.model);
    const playerPaint =
      this.vehicleColor ??
      registryVehicle?.defaultColor ??
      roadCarPaintForVehicle(playerDef?.model);

    const carInstances: RoadCarInstance[] = [];
    const player = carFactory.create(playerPaint, {
      model: playerModel,
      isPlayer: true,
      withLights: true,
      withWheels: true,
    });
    carInstances.push(player);
    root.add(player.root);

    // Parked cars (same 2D list used by collisions). The picked model is
    // written back into the level copy so the collider uses the SAME measured
    // body shape as the rendered mesh.
    level.parkedCars.forEach((parked, parkedIndex) => {
      const seed =
        index * 31 +
        parkedIndex * 17 +
        Math.round(parked.x / 40) * 7 +
        Math.round(parked.y / 40) * 13;
      parked.model = pickTrafficModel(seed);
      const instance = carFactory.create(parked.color ?? '#ef4444', {
        model: parked.model,
        mergeStatic: true,
      });
      instance.root.position.set(to3DX(parked.x), 0, to3DZ(parked.y));
      instance.root.rotation.y = -parked.angle;
      carInstances.push(instance);
      root.add(instance.root);
    });

    // Moving traffic.
    const moverMeshes: THREE.Object3D[] = [];
    level.movers.forEach((mover, moverIndex) => {
      const seed = index * 23 + moverIndex * 41 + 5;
      mover.model = pickTrafficModel(seed);
      const instance = carFactory.create(mover.color ?? '#14b8a6', {
        model: mover.model,
        mergeStatic: true,
      });
      instance.root.position.set(to3DX(mover.x), 0, to3DZ(mover.y));
      instance.root.rotation.y = -mover.angle;
      carInstances.push(instance);
      moverMeshes.push(instance.root);
      root.add(instance.root);
    });

    // Cones (3D only; collision uses the 2D circles).
    const coneGeo = {
      base: new THREE.BoxGeometry(1.6, 0.22, 1.6),
      cone: new THREE.ConeGeometry(0.65, 1.75, 16),
      band: new THREE.CylinderGeometry(0.32, 0.45, 0.4, 16),
    };
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.4 });
    const coneBaseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });
    const coneStripeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const c of level.cones) {
      const group = new THREE.Group();
      const base = new THREE.Mesh(coneGeo.base, coneBaseMat);
      base.position.y = 0.11;
      base.castShadow = true;
      const body = new THREE.Mesh(coneGeo.cone, coneMat);
      body.position.y = 1.0;
      body.castShadow = true;
      const band = new THREE.Mesh(coneGeo.band, coneStripeMat);
      band.position.y = 1.1;
      group.add(base, body, band);
      group.position.set(to3DX(c.x), 0, to3DZ(c.y));
      root.add(group);
    }

    // Target bay marker (green dashed frame + P).
    const markerCanvas = document.createElement('canvas');
    markerCanvas.width = 256;
    markerCanvas.height = 128;
    const mctx = markerCanvas.getContext('2d');
    if (mctx) {
      mctx.fillStyle = 'rgba(16, 185, 129, 0.34)';
      mctx.fillRect(0, 0, 256, 128);
      mctx.strokeStyle = '#34d399';
      mctx.lineWidth = 14;
      mctx.setLineDash([24, 12]);
      mctx.strokeRect(7, 7, 242, 114);
      mctx.setLineDash([]);
      mctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      mctx.font = 'bold 68px sans-serif';
      mctx.textAlign = 'center';
      mctx.textBaseline = 'middle';
      mctx.fillText('P', 128, 66);
    }
    const markerTexture = new THREE.CanvasTexture(markerCanvas);
    const markerMaterial = new THREE.MeshBasicMaterial({
      map: markerTexture,
      transparent: true,
      depthWrite: false,
    });
    const markerGeometry = new THREE.PlaneGeometry(level.target.w * 0.1, level.target.h * 0.1);
    const marker = new THREE.Mesh(markerGeometry, markerMaterial);
    marker.rotation.x = -Math.PI / 2;
    marker.rotation.z = -level.target.angle;
    marker.position.set(to3DX(level.target.x), 0.06, to3DZ(level.target.y));
    root.add(marker);

    // Debug collider overlay (`?debug=1` / `?debug=colliders` / `?debugRoad=1`):
    // semi-transparent red boxes built from the SAME 2D arrays physics uses, so a
    // ghost collider is immediately visible next to the drawn scenery.
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const debug =
      params !== null &&
      (params.get('debugRoad') === '1' ||
        params.get('debug') === 'colliders' ||
        params.get('debug') === '1');
    const debugMaterial = debug
      ? new THREE.MeshBasicMaterial({ color: 0xff2222, transparent: true, opacity: 0.35, depthWrite: false })
      : null;
    const debugGeometries: THREE.BufferGeometry[] = [];
    const addDebugBox = (
      w2d: number,
      h2d: number,
      x2d: number,
      y2d: number,
      angle = 0,
      height = 0.6,
    ): THREE.Mesh | null => {
      if (!debugMaterial) return null;
      const geo = new THREE.BoxGeometry(w2d * 0.1, height, h2d * 0.1);
      debugGeometries.push(geo);
      const mesh = new THREE.Mesh(geo, debugMaterial);
      mesh.position.set(to3DX(x2d), 0.3, to3DZ(y2d));
      mesh.rotation.y = -angle;
      root.add(mesh);
      return mesh;
    };
    /**
     * Vehicle colliders are CHAMFERED (octagon): a flat plate of the exact
     * body shape, so the overlay shows the real collider, not its bbox.
     */
    const addDebugVehicle = (
      shape: { halfLength: number; halfWidth: number; chamfer: number },
      x2d: number,
      y2d: number,
      angle = 0,
      material: THREE.Material = debugMaterial ?? new THREE.MeshBasicMaterial(),
      y = 0.3,
    ): THREE.Mesh | null => {
      const poly = getChamferedCorners(
        x2d,
        y2d,
        shape.halfLength * 2,
        shape.halfWidth * 2,
        angle,
        shape.chamfer,
      );
      // Shape XY -> world XZ: rotation.x = -PI/2 maps shape +Y to world -Z,
      // so the 2D y axis is negated here (the two mirrors cancel).
      const shape3 = new THREE.Shape(
        poly.map((p) => new THREE.Vector2((p.x - x2d) * 0.1, -(p.y - y2d) * 0.1)),
      );
      const geo = new THREE.ExtrudeGeometry(shape3, { depth: 0.5, bevelEnabled: false });
      debugGeometries.push(geo);
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.set(to3DX(x2d), y, to3DZ(y2d));
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = 0;
      root.add(mesh);
      return mesh;
    };
    let playerDebugMesh: THREE.Mesh | null = null;
    if (debug) {
      // Walls: top-left rects -> center for the box.
      for (const w of level.walls) addDebugBox(w.w, w.h, w.x + w.w / 2, w.y + w.h / 2);
      // Parked/moving cars: the measured chamfered body shape of their model.
      for (const p of level.parkedCars) addDebugVehicle(vehicleBodyShape(p.model), p.x, p.y, p.angle);
      for (const m of level.movers) addDebugVehicle(vehicleBodyShape(m.model), m.x, m.y, m.angle);
      // Player: the same body shape, follows the car every fixed step.
      playerDebugMesh = addDebugVehicle(
        vehicleBodyShape(playerModel),
        level.start.x,
        level.start.y,
        level.start.angle,
      );
      // Cones: collision circles.
      for (const c of level.cones) {
        if (!debugMaterial) break;
        const radius = (c.r ?? 10) * 0.1;
        const geo = new THREE.CylinderGeometry(radius, radius, 0.6, 12);
        debugGeometries.push(geo);
        const mesh = new THREE.Mesh(geo, debugMaterial);
        mesh.position.set(to3DX(c.x), 0.3, to3DZ(c.y));
        root.add(mesh);
      }
    }

    const environment = buildRoadEnvironment(shadows);
    const cameraRig = new RoadCameraRig({ camera: this.camera, target: player.root, walls: level.walls });

    // --- debug freeze forensics (only with ?debug=1) -----------------------
    // On collision the level does NOT restart: the simulation freezes and the
    // player box (blue) + the hit collider box (yellow) are drawn on top of
    // the red static overlay. Console gets `[road][freeze] {json}`.
    const freezeHighlight = debug
      ? {
          player: null as THREE.Mesh | null,
          hit: null as THREE.Mesh | null,
          playerMaterial: new THREE.MeshBasicMaterial({
            color: 0x2f7bff,
            transparent: true,
            opacity: 0.6,
            depthWrite: false,
          }),
          hitMaterial: new THREE.MeshBasicMaterial({
            color: 0xffee00,
            transparent: true,
            opacity: 0.75,
            depthWrite: false,
          }),
        }
      : null;
    const showFreezeBoxes = (diag: CollisionDebug): void => {
      if (!freezeHighlight) return;
      const make = (
        material: THREE.Material,
        box: { x: number; y: number; w: number; h: number; angle: number; chamfer?: number },
        y: number,
      ): THREE.Mesh => {
        // Vehicle bodies draw their real chamfered collider; walls/cones stay
        // boxes (their colliders ARE boxes).
        const geo =
          box.chamfer !== undefined
            ? new THREE.ExtrudeGeometry(
                new THREE.Shape(
                  getChamferedCorners(box.x, box.y, box.w, box.h, box.angle, box.chamfer).map(
                    (p) => new THREE.Vector2((p.x - box.x) * 0.1, -(p.y - box.y) * 0.1),
                  ),
                ),
                { depth: 0.8, bevelEnabled: false },
              )
            : new THREE.BoxGeometry(box.w * 0.1, 0.8, box.h * 0.1);
        debugGeometries.push(geo);
        const mesh = new THREE.Mesh(geo, material);
        mesh.position.set(to3DX(box.x), y, to3DZ(box.y));
        if (box.chamfer !== undefined) {
          mesh.rotation.x = -Math.PI / 2;
        } else {
          mesh.rotation.y = -box.angle;
        }
        root.add(mesh);
        return mesh;
      };
      freezeHighlight.player = make(freezeHighlight.playerMaterial, diag.car, 0.45);
      freezeHighlight.hit = make(freezeHighlight.hitMaterial, diag.box, 0.55);
    };

    let sessionRef: RoadGameplay | null = null;
    if (debug && typeof window !== 'undefined') {
      const hookWindow = window as unknown as Record<string, any>;
      const prevBuild = hookWindow['__roadDebug']?.build ?? 0;
      hookWindow['__roadDebug'] = {
        build: prevBuild + 1,
        get session(): RoadGameplay | null {
          return sessionRef;
        },
        get camera() {
          return cameraRig.cameraObject;
        },
        get cameraMode(): number {
          return cameraRig.mode;
        },
        level,
        freeze: null as CollisionDebug | null,
      };
    }

    const session = new RoadGameplay({
      level,
      carMesh: player.root,
      moverMeshes,
      movers: level.movers,
      playerModel,
      carLights: player.lights,
      carWheels: player.wheels,
      onDriveState: (speed01, braking) => this.events.emit('drive:state', { speed01, braking }),
      onCrash: () => this.events.emit('drive:crash', {}),
      // Freeze forensics only for the explicit freeze modes; `debug=colliders`
      // runs the REAL game rules (grazes are grazes) with just the overlay on.
      debugFreeze:
        debug &&
        params !== null &&
        (params.get('debug') === '1' || params.get('debug') === 'true' || params.get('debugRoad') === '1'),
      onCollisionFreeze: (diag) => {
        showFreezeBoxes(diag);
        if (typeof window !== 'undefined') {
          const hook = (window as unknown as Record<string, any>)['__roadDebug'];
          if (hook) hook.freeze = diag;
        }
      },
      onCollision: (kind, detail) => {
        this.events.emit('vehicle:collision', {
          colliderId: detail,
          tag: collisionTag(kind),
          penetration: 0,
        });
        // Show the crash message first, then restart (never at the same frame).
        if (!this.pendingRestart) {
          this.events.emit('level:failed', { levelId, reason: 'collision' });
          this.pendingRestart = levelId;
          this.pendingRestartAt = this.simSeconds + CRASH_RESTART_DELAY_SECONDS;
        }
      },
      onComplete: (result) => {
        this.events.emit('level:completed', {
          levelId,
          stars: result.stars,
          timeMs: result.timeMs,
          collisionCount: result.collisions,
        });
      },
      onTick: (elapsedSeconds) => {
        this.events.emit('road:tick', { levelId, elapsedSeconds });
      },
      onObjectiveChange: ({ progress, inside }) => {
        this.events.emit('road:parking', { levelId, progress, inside });
      },
    });
    sessionRef = session;

    const released: string[] = [];
    const levelContent: LevelContent = {
      levelId,
      root,
      environment,
      cameraUpdate: (delta) => cameraRig.update(delta),
      cameraCycle: () => cameraRig.cycle(),
      cameraDrag: (dx, dy) => cameraRig.drag(dx, dy),
      getVehicleState: () => {
        const car = session.state;
        return {
          x: to3DX(car.x),
          y: 0,
          z: to3DZ(car.y),
          // 2D units per fixed step -> comparable "speed" for HUD/debug.
          speed: car.speed * 60,
          heading: -Math.PI / 2 - car.angle,
          forwardX: Math.cos(car.angle),
          forwardZ: Math.sin(car.angle),
        };
      },
      gameplay: {
        update: (dt, input) => {
          session.update(dt, input);
          if (playerDebugMesh) {
            const car = session.state;
            playerDebugMesh.position.set(to3DX(car.x), 0.3, to3DZ(car.y));
            playerDebugMesh.rotation.y = -car.angle;
          }
        },
        dispose: () => ['road:gameplay'],
      },
      dispose: () => {
        StreetScene.disposeLevel();
        released.push('road:scenery');
        for (const instance of carInstances) instance.dispose();
        disposeRoadCarSharedAssets();
        released.push(`road:cars:${carInstances.length}`);
        coneGeo.base.dispose();
        coneGeo.cone.dispose();
        coneGeo.band.dispose();
        coneMat.dispose();
        coneBaseMat.dispose();
        coneStripeMat.dispose();
        markerGeometry.dispose();
        markerMaterial.dispose();
        markerTexture.dispose();
        for (const geo of debugGeometries) geo.dispose();
        debugMaterial?.dispose();
        (root.userData['disposeDebugOverlay'] as (() => void) | undefined)?.();
        released.push('road:cones+marker');
        root.removeFromParent();
        root.clear();
        released.push(`road:root:${levelId}`);
        return released;
      },
    };

    return levelContent;
  }

  /**
   * JSON map + prefabs + player vehicle -> `LevelContent` with gameplay.
   * Phase 5's map/collider/environment contract is preserved; the only change
   * is that the primitive player box is replaced by `VehicleFactory` output.
   */
  private async buildJsonLevel(levelId: string): Promise<LevelContent> {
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
              this.pendingRestartAt = this.simSeconds + CRASH_RESTART_DELAY_SECONDS;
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
    if (restartId !== null && this.simSeconds >= this.pendingRestartAt) {
      this.pendingRestart = null;
      this.pendingRestartAt = 0;
      this.loop.stop();
      void this.loadLevel(restartId).finally(() => {
        if (!this.disposed && this.started) this.loop.start();
      });
      return;
    }

    const level = this.level;
    if (!level) return;

    // One simulation clock for every level type: the crash message delay and
    // pending restarts are measured against it.
    this.simSeconds += fixedDelta;

    if (level.gameplay) {
      const input = this.input.getState();
      level.gameplay.update(fixedDelta, input);
    }

    level.update?.(fixedDelta);
  }

  private renderFrame(_alpha: number, delta: number): void {
    if (this.level?.cameraUpdate) {
      this.level.cameraUpdate(delta);
    } else {
      this.cameraController.update(delta);
    }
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

      // Mobile browsers change the visual viewport when the URL bar collapses
      // (and on foldables when the hinge state changes) without always firing
      // a window resize; follow it so the canvas never keeps a stale size.
      const vv = window.visualViewport;
      if (vv) {
        const handleVisualResize = (): void => {
          this.resize();
        };
        vv.addEventListener('resize', handleVisualResize);
        vv.addEventListener('scroll', handleVisualResize);
        this.resizeDisposables.addFn(() => {
          vv.removeEventListener('resize', handleVisualResize);
          vv.removeEventListener('scroll', handleVisualResize);
        }, 'visual-viewport');
      }

      // Orientation flips often report the OLD viewport during the event:
      // measure once more on the next frame so the projection always matches.
      const handleOrientation = (): void => {
        requestAnimationFrame(() => {
          this.resize();
        });
      };
      window.addEventListener('orientationchange', handleOrientation);
      this.resizeDisposables.addFn(() => {
        window.removeEventListener('orientationchange', handleOrientation);
      }, 'orientation-next-frame');
    }
  }
}
