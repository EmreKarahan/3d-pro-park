import * as THREE from 'three';
import type { Collider, GameMap, ParkingSpot, Prop, SpawnPoint, Vec3Tuple } from '../content/maps/types';
import type { Prefab, PrefabRegistry } from '../content/prefabs/types';
import { disposeObjectTree } from './SceneManager';

/**
 * Builds the level's visual objects + runtime collider list from map data.
 *
 * Contract: `build(map)` is synchronous and never throws for missing assets —
 * unknown prefabs/placeholders degrade to a solid fallback box with a warning.
 */

export interface MapBuilderOptions {
  /** Resolved prefab lookup (id -> prefab). */
  prefabs?: PrefabRegistry;
  /** Draw wireframe collider boxes (debug only). */
  debugColliders?: boolean;
  /**
   * Build the primitive player vehicle at the spawn point.
   * `false` when the caller adds its own vehicle (Phase 6 VehicleFactory).
   */
  createPlayer?: boolean;
  /**
   * Async GLB prop resolver used by `buildAsync()`. Returns `null` to keep the
   * primitive prefab (never throws; implementations must degrade gracefully).
   */
  propLoader?: PropLoader;
}

/** Resolves an optional real model for a prop; `null` = use the prefab. */
export type PropLoader = (prop: Prop) => Promise<THREE.Object3D | null>;

export interface BuiltMap {
  /** Root object added under `SceneManager.worldRoot`. */
  readonly group: THREE.Group;
  /** Solid colliders in world space, ready for the collision system. */
  readonly colliders: Collider[];
  /**
   * Camera follow target. The primitive player vehicle when `createPlayer` is
   * enabled, otherwise an empty anchor at the spawn point.
   */
  readonly target: THREE.Object3D;
  readonly spawn: SpawnPoint;
  readonly parkingSpot: ParkingSpot;
  dispose(): string[];
}

const FALLBACK_COLOR = 0xff2d95;

function tuple(vec: Vec3Tuple): [number, number, number] {
  return [vec[0], vec[1], vec[2]];
}

/**
 * Disposes every geometry/material under `root` and detaches it.
 * Exposed separately so callers can clean up a built map without keeping the
 * builder instance.
 */
export function disposeMap(root: THREE.Object3D): string[] {
  const released = disposeObjectTree(root);
  root.removeFromParent();
  released.push('map:detach');
  return released;
}

export class MapBuilder {
  private readonly prefabs: PrefabRegistry;
  private readonly debugColliders: boolean;
  private readonly createPlayer: boolean;
  private readonly propLoader: PropLoader | undefined;

  constructor(options: MapBuilderOptions = {}) {
    this.prefabs = options.prefabs ?? new Map<string, Prefab>();
    this.debugColliders = options.debugColliders ?? false;
    this.createPlayer = options.createPlayer ?? true;
    this.propLoader = options.propLoader;
  }

  build(map: GameMap): BuiltMap {
    const group = new THREE.Group();
    group.name = `map:${map.id}`;

    const colliders = this.collectColliders(map);

    for (const prop of map.props) {
      group.add(this.createProp(prop));
    }

    group.add(this.createParkingMarker(map.objective.parkingSpot));

    const target = this.createPlayer
      ? this.createPlayerPlaceholder(map.spawn)
      : this.createSpawnAnchor(map.spawn);
    group.add(target);

    if (this.debugColliders) group.add(this.createColliderDebug(colliders));

    return {
      group,
      colliders,
      target,
      spawn: map.spawn,
      parkingSpot: map.objective.parkingSpot,
      dispose: () => disposeMap(group),
    };
  }

  /**
   * Same as `build()` but swaps props that declare an `assetId` for their real
   * GLB via `propLoader`. Any failure keeps the primitive prefab (no throw).
   */
  async buildAsync(map: GameMap): Promise<BuiltMap> {
    const built = this.build(map);
    if (!this.propLoader) return built;

    const loadable = map.props.filter((prop) => prop.assetId !== undefined);
    if (loadable.length === 0) return built;

    const wrappers = new Map<string, THREE.Object3D>();
    built.group.traverse((object) => {
      if (object.name.startsWith('prop:')) wrappers.set(object.name.slice('prop:'.length), object);
    });

    for (const prop of loadable) {
      const wrapper = wrappers.get(prop.id);
      if (!wrapper) continue;

      let model: THREE.Object3D | null = null;
      try {
        model = await this.propLoader(prop);
      } catch (error) {
        console.warn(`[mapbuilder] prop loader failed for "${prop.id}", keeping prefab`, error);
        model = null;
      }
      if (!model) continue;

      // Replace the primitive child, keeping the prop transform on the wrapper.
      for (const child of [...wrapper.children]) {
        wrapper.remove(child);
        disposeObjectTree(child);
      }
      wrapper.add(model);
    }

    return built;
  }

  // --- props ---------------------------------------------------------------

  private createProp(prop: Prop): THREE.Object3D {
    const wrapper = new THREE.Group();
    wrapper.name = `prop:${prop.id}`;
    wrapper.position.set(prop.position[0], prop.position[1], prop.position[2]);
    wrapper.rotation.y = prop.rotationY;
    wrapper.scale.set(prop.scale[0], prop.scale[1], prop.scale[2]);

    const prefab = this.prefabs.get(prop.prefabId);
    if (!prefab) {
      console.warn(
        `[mapbuilder] prefab "${prop.prefabId}" not found for prop "${prop.id}", using fallback box`,
      );
      wrapper.add(this.createFallbackProp(prop));
      return wrapper;
    }

    wrapper.add(this.createPrefabMesh(prefab));
    return wrapper;
  }

  private createPrefabMesh(prefab: Prefab): THREE.Object3D {
    // Multi-part prefabs (tree, lamp, dashed line, red/white curb, ...).
    if (prefab.parts && prefab.parts.length > 0) {
      const group = new THREE.Group();
      group.name = `prefab:${prefab.id}:parts`;
      for (const [index, part] of prefab.parts.entries()) {
        const mesh = this.createPrimitive(
          part.primitive,
          part.size,
          part.color,
          `prefab:${prefab.id}:part-${index}`,
          undefined,
        );
        mesh.position.x = part.position[0];
        // Parts are authored relative to their own base; the wrapper decides Y.
        mesh.position.y += part.position[1];
        mesh.position.z = part.position[2];
        if (part.rotationY) mesh.rotation.y += part.rotationY;
        group.add(mesh);
      }
      return group;
    }

    return this.createPrimitive(
      prefab.primitive,
      prefab.size,
      prefab.color,
      `prefab:${prefab.id}`,
      prefab.opacity,
    );
  }

  /** Single primitive mesh (box / cylinder / plane / cone). */
  private createPrimitive(
    primitive: Prefab['primitive'],
    size: [number, number, number],
    color: string,
    name: string,
    prefabOpacity?: number,
  ): THREE.Mesh {
    const [width, height, depth] = size;

    if (primitive === 'plane') {
      const opacity = prefabOpacity ?? 0.85;
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(Math.max(0.01, width), Math.max(0.01, depth)),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(color),
          side: THREE.DoubleSide,
          transparent: opacity < 1,
          opacity,
          depthWrite: opacity >= 1,
        }),
      );
      mesh.rotation.x = -Math.PI / 2;
      // Slightly higher than the paint lines so it never z-fights with them.
      mesh.position.y = 0.015;
      mesh.name = `${name}:plane`;
      return mesh;
    }

    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      roughness: 0.75,
      metalness: 0.1,
    });

    if (primitive === 'cone') {
      const radius = Math.max(0.05, width / 2);
      const coneHeight = Math.max(0.05, height);
      const mesh = new THREE.Mesh(
        new THREE.ConeGeometry(radius, coneHeight, 8),
        material,
      );
      mesh.position.y = coneHeight / 2;
      mesh.name = `${name}:cone`;
      return mesh;
    }

    if (primitive === 'cylinder') {
      const radius = Math.max(0.05, width / 2);
      const cylinderHeight = Math.max(0.05, height);
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, cylinderHeight, 14),
        material,
      );
      mesh.position.y = cylinderHeight / 2;
      mesh.name = `${name}:cylinder`;
      return mesh;
    }

    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(0.05, width), Math.max(0.05, height), Math.max(0.05, depth)),
      material,
    );
    mesh.position.y = height / 2;
    mesh.name = `${name}:box`;
    return mesh;
  }

  private createFallbackProp(prop: Prop): THREE.Object3D {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({
        color: FALLBACK_COLOR,
        emissive: FALLBACK_COLOR,
        emissiveIntensity: 0.25,
        roughness: 0.9,
      }),
    );
    mesh.position.y = 0.5;
    mesh.name = `prop:${prop.id}:fallback`;
    return mesh;
  }

  // --- objective marker ----------------------------------------------------

  private createParkingMarker(spot: ParkingSpot): THREE.Object3D {
    const group = new THREE.Group();
    group.name = `parking:${spot.id}`;
    group.position.set(spot.position[0], 0.03, spot.position[2]);
    group.rotation.y = spot.rotationY;

    const fill = new THREE.Mesh(
      new THREE.PlaneGeometry(spot.size.width, spot.size.depth),
      new THREE.MeshBasicMaterial({
        color: 0x2ecc71,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    fill.rotation.x = -Math.PI / 2;
    fill.name = 'parking-fill';
    group.add(fill);

    const lineMaterial = new THREE.MeshBasicMaterial({ color: 0x2ecc71 });
    const halfWidth = spot.size.width / 2;
    const halfDepth = spot.size.depth / 2;
    const thickness = 0.12;

    const borders: Array<{ size: [number, number, number]; position: [number, number, number] }> = [
      { size: [spot.size.width, 0.04, thickness], position: [0, 0, -halfDepth] },
      { size: [spot.size.width, 0.04, thickness], position: [0, 0, halfDepth] },
      { size: [thickness, 0.04, spot.size.depth], position: [-halfWidth, 0, 0] },
      { size: [thickness, 0.04, spot.size.depth], position: [halfWidth, 0, 0] },
    ];

    for (const [index, border] of borders.entries()) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...border.size), lineMaterial);
      mesh.position.set(border.position[0], border.position[1], border.position[2]);
      mesh.name = `parking-border-${index}`;
      group.add(mesh);
    }

    return group;
  }

  /** Empty camera anchor used when the caller supplies its own vehicle. */
  private createSpawnAnchor(spawn: SpawnPoint): THREE.Object3D {
    const anchor = new THREE.Group();
    anchor.name = 'player-spawn-anchor';
    anchor.position.set(spawn.position[0], spawn.position[1], spawn.position[2]);
    anchor.rotation.y = spawn.rotationY;
    return anchor;
  }

  // --- player placeholder (Phase 6 replaces with the real car) --------------

  private createPlayerPlaceholder(spawn: SpawnPoint): THREE.Object3D {
    const car = new THREE.Group();
    car.name = 'player-vehicle';
    car.position.set(spawn.position[0], spawn.position[1], spawn.position[2]);
    car.rotation.y = spawn.rotationY;

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.7, 4),
      new THREE.MeshStandardMaterial({ color: 0xff6b35, roughness: 0.45, metalness: 0.15 }),
    );
    body.position.y = 0.72;
    body.name = 'player-vehicle-body';
    car.add(body);

    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.6, 1.8),
      new THREE.MeshStandardMaterial({ color: 0x1b2530, roughness: 0.3, metalness: 0.4 }),
    );
    cabin.position.set(0, 1.3, 0.15);
    cabin.name = 'player-vehicle-cabin';
    car.add(cabin);

    return car;
  }

  // --- colliders -----------------------------------------------------------

  private collectColliders(map: GameMap): Collider[] {
    const colliders: Collider[] = map.colliders.map((collider) => ({
      ...collider,
      position: tuple(collider.position),
      size: tuple(collider.size),
    }));

    const knownIds = new Set(colliders.map((collider) => collider.id));

    for (const prop of map.props) {
      if (prop.colliderId && knownIds.has(prop.colliderId)) continue;

      const prefab = this.prefabs.get(prop.prefabId);
      if (!prefab?.collider) continue;

      const id = prop.colliderId ?? `prop:${prop.id}`;
      if (knownIds.has(id)) continue;

      const [sizeX, sizeY, sizeZ] = prefab.collider.size;
      const derived: Collider = {
        id,
        shape: prefab.collider.shape,
        position: [
          prop.position[0],
          prop.position[1] + (sizeY * prop.scale[1]) / 2,
          prop.position[2],
        ],
        size: [sizeX * prop.scale[0], sizeY * prop.scale[1], sizeZ * prop.scale[2]],
        rotationY: prop.rotationY,
        solid: true,
        tag: prefab.type,
      };

      colliders.push(derived);
      knownIds.add(id);
    }

    return colliders;
  }

  private createColliderDebug(colliders: readonly Collider[]): THREE.Group {
    const group = new THREE.Group();
    group.name = 'collider-debug';

    for (const collider of colliders) {
      const [width, height, depth] = collider.size;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(width, height, depth),
        new THREE.MeshBasicMaterial({ color: collider.solid ? 0x00d1ff : 0xffd400, wireframe: true }),
      );
      mesh.position.set(collider.position[0], collider.position[1], collider.position[2]);
      mesh.rotation.y = collider.rotationY;
      mesh.name = `collider:${collider.id}`;
      group.add(mesh);
    }

    return group;
  }
}
