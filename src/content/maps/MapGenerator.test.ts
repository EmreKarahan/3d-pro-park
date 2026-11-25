import { describe, expect, it } from 'vitest';
import { generateMap, LEVEL_COUNT, MIN_CORRIDOR, SLOT_DEPTH, SLOT_WIDTH } from './MapGenerator';
import { LEVEL_CONFIGS, levelConfigFor } from './levelConfigs';
import { LAYOUT_TYPES } from './layoutTypes';
import { validateMap } from './MapRepository';
import { testCollision, vehicleAABB } from '../../gameplay/CollisionSystem';
import { CAR_WIDTH } from './MapGenerator';

/** Vehicle collider used by the game (see content/cars/*.json). */
const VEHICLE_SIZE: [number, number, number] = [1.85, 1.5, 4.3];
const VEHICLE_OFFSET_Y = 0.75;

describe('MapGenerator', () => {
  it('generates a valid map for all 50 configs', () => {
    for (let id = 1; id <= LEVEL_COUNT; id += 1) {
      const config = levelConfigFor(id);
      const map = generateMap(config);

      // validateMap throws on any structural problem.
      expect(() => validateMap(map)).not.toThrow();
      expect(map.id).toBe(`level_${String(id).padStart(3, '0')}`);
      expect(map.spawn.position).toHaveLength(3);
      expect(map.colliders.length).toBeGreaterThan(0);
      expect(map.props.length).toBeGreaterThan(0);
    }
  });

  it('carries the parking tolerance over from the config', () => {
    for (const id of [1, 25, 50]) {
      const config = levelConfigFor(id);
      const map = generateMap(config);
      const validated = validateMap(map);

      expect(validated.objective.posTolerance).toBe(config.posTolerance);
      expect(validated.objective.angleToleranceDeg).toBe(config.angleToleranceDeg);
      expect(validated.objective.requiredSecondsInside).toBe(config.requiredSeconds);
      expect(validated.objective.timeLimitSeconds).toBe(config.timeLimit);
    }
  });

  it('uses the configured layout for every level', () => {
    for (let id = 1; id <= LEVEL_COUNT; id += 1) {
      const config = levelConfigFor(id);
      expect(LAYOUT_TYPES).toContain(config.layoutType);
      // The description is generated from the layout, keep them in sync.
      expect(generateMap(config).description).toContain(config.layoutType);
    }
  });

  it('spreads levels across multiple layouts, all from the known set', () => {
    const layouts = new Set(LEVEL_CONFIGS.map((config) => config.layoutType));

    expect(layouts.size).toBeGreaterThanOrEqual(3);
    for (const layout of layouts) expect(LAYOUT_TYPES).toContain(layout);
    // Every layout family appears somewhere in the 50 levels.
    for (const layout of LAYOUT_TYPES) expect(layouts.has(layout)).toBe(true);
  });

  it('orients stalls correctly for perpendicular and angled layouts', () => {
    // Perpendicular: stalls at ±90°, so |rotation| ≈ π/2.
    const perpendicular = generateMap(levelConfigFor(35));
    const perpParked = perpendicular.props.filter((prop) => prop.assetId !== undefined);
    expect(perpParked.length).toBeGreaterThan(0);
    for (const car of perpParked) {
      expect(Math.abs(Math.abs(car.rotationY) - Math.PI / 2)).toBeLessThan(1e-6);
    }
    expect(Math.abs(Math.abs(perpendicular.objective.parkingSpot.rotationY) - Math.PI / 2))
      .toBeLessThan(1e-6);

    // Angled: stalls at ±45°.
    const angled = generateMap(levelConfigFor(30));
    const angledParked = angled.props.filter((prop) => prop.assetId !== undefined);
    expect(angledParked.length).toBeGreaterThan(0);
    for (const car of angledParked) {
      expect(Math.abs(Math.abs(car.rotationY) - Math.PI / 4)).toBeLessThan(1e-6);
    }

    // Parallel: cars run with the lane.
    const parallel = generateMap(levelConfigFor(5));
    for (const car of parallel.props.filter((prop) => prop.assetId !== undefined)) {
      expect(Math.abs(Math.sin(car.rotationY))).toBeLessThan(1e-6);
    }
  });

  it('has no parking stalls in corridor levels', () => {
    const corridorIds = LEVEL_CONFIGS.filter((config) => config.layoutType === 'corridor');
    expect(corridorIds.length).toBeGreaterThan(0);

    for (const config of corridorIds) {
      const map = generateMap(config);
      expect(map.props.filter((prop) => prop.assetId !== undefined)).toHaveLength(0);
      expect(map.props.some((prop) => prop.prefabId === 'parking_line')).toBe(false);
      // Still a real level: asphalt, cones and a reachable target.
      expect(map.props.some((prop) => prop.prefabId === 'lot_asphalt')).toBe(true);
      expect(map.props.some((prop) => prop.prefabId === 'traffic_cone')).toBe(true);
      const spot = map.objective.parkingSpot;
      const parked = vehicleAABB(
        spot.position[0],
        spot.position[2],
        VEHICLE_OFFSET_Y,
        VEHICLE_SIZE,
        spot.rotationY,
      );
      expect(testCollision(parked, map.colliders).hit).toBe(false);
    }
  });

  it('puts spawn and target in different arms for L-shaped levels', () => {
    const lShapes = LEVEL_CONFIGS.filter((config) => config.layoutType === 'l-shape');
    expect(lShapes.length).toBeGreaterThan(0);

    for (const config of lShapes) {
      const map = generateMap(config);
      const spot = map.objective.parkingSpot;
      const spawn = map.spawn;

      // The second arm runs along -X, so the target sits well off the lane.
      expect(spot.position[0]).toBeLessThan(-4);
      expect(Math.abs(spawn.position[0] - spot.position[0])).toBeGreaterThan(4);
      expect(Math.abs(spawn.position[2] - spot.position[2])).toBeGreaterThan(15);
    }
  });

  it('ramps difficulty monotonically across levels', () => {
    for (let index = 1; index < LEVEL_COUNT; index += 1) {
      const prevConfig = levelConfigFor(index);
      const currConfig = levelConfigFor(index + 1);

      // Difficulty axes come from the config and never go backwards.
      expect(currConfig.obstacleCount).toBeGreaterThanOrEqual(prevConfig.obstacleCount);
      expect(currConfig.timeLimit).toBeLessThanOrEqual(prevConfig.timeLimit);
      expect(currConfig.angleToleranceDeg).toBeLessThanOrEqual(prevConfig.angleToleranceDeg);
      expect(currConfig.posTolerance).toBeLessThanOrEqual(prevConfig.posTolerance);

      // Corridor narrows but never below the car width + margin.
      expect(currConfig.corridorWidth).toBeLessThanOrEqual(prevConfig.corridorWidth);
      expect(currConfig.corridorWidth).toBeGreaterThanOrEqual(MIN_CORRIDOR);
      expect(currConfig.corridorWidth).toBeGreaterThan(CAR_WIDTH);
    }

    // Collider *count* is layout-dependent (a driving-only corridor has no
    // stalls), so it is checked for sanity rather than monotonicity.
    for (let id = 1; id <= LEVEL_COUNT; id += 1) {
      const map = generateMap(levelConfigFor(id));
      expect(map.colliders.length).toBeGreaterThan(8);
      expect(map.colliders.length).toBeLessThan(80);
    }

    // The endpoints show the full ramp.
    const first = levelConfigFor(1);
    const last = levelConfigFor(LEVEL_COUNT);
    expect(first.obstacleCount).toBeLessThan(last.obstacleCount);
    expect(first.corridorWidth).toBeGreaterThan(last.corridorWidth);
    expect(first.timeLimit).toBeGreaterThan(last.timeLimit);
    expect(first.angleToleranceDeg).toBeGreaterThan(last.angleToleranceDeg);
    expect(first.posTolerance).toBeGreaterThan(last.posTolerance);
  });

  it('spawns the car clear of every solid collider', () => {
    for (let id = 1; id <= LEVEL_COUNT; id += 1) {
      const map = generateMap(levelConfigFor(id));
      const spawn = map.spawn;
      const aabb = vehicleAABB(
        spawn.position[0],
        spawn.position[2],
        VEHICLE_OFFSET_Y,
        VEHICLE_SIZE,
        spawn.rotationY,
      );

      const hit = testCollision(aabb, map.colliders);
      expect(hit.hit, `level_${id} spawn collides with ${hit.hit ? hit.colliderId : ''}`).toBe(false);
    }
  });

  it('places a reachable, empty target stall away from the spawn', () => {
    for (let id = 1; id <= LEVEL_COUNT; id += 1) {
      const map = generateMap(levelConfigFor(id));
      const spot = map.objective.parkingSpot;
      const spawn = map.spawn;

      // Target sits a drive away from the spawn point.
      const distance = Math.hypot(
        spot.position[0] - spawn.position[0],
        spot.position[2] - spawn.position[2],
      );
      expect(distance).toBeGreaterThan(SLOT_DEPTH);
      expect(spot.size.width).toBe(SLOT_WIDTH);

      // Parked in the stall, the car must not intersect anything solid.
      const parked = vehicleAABB(
        spot.position[0],
        spot.position[2],
        VEHICLE_OFFSET_Y,
        VEHICLE_SIZE,
        spot.rotationY,
      );
      expect(testCollision(parked, map.colliders).hit).toBe(false);
    }
  });

  it('keeps the target stall free of parked cars', () => {
    for (let id = 1; id <= LEVEL_COUNT; id += 1) {
      const map = generateMap(levelConfigFor(id));
      const spot = map.objective.parkingSpot;
      const parkedNear = map.colliders.filter(
        (collider) =>
          collider.solid &&
          Math.abs(collider.position[0] - spot.position[0]) < 0.5 &&
          Math.abs(collider.position[2] - spot.position[2]) < 0.5,
      );
      expect(parkedNear).toHaveLength(0);
    }
  });

  it('is deterministic for the same config', () => {
    const config = levelConfigFor(37);

    const first = generateMap(config);
    const second = generateMap(config);

    expect(second).toEqual(first);
  });

  it('uses the rich lot prefabs in generated levels', () => {
    const map = generateMap(levelConfigFor(30));
    const prefabIds = new Set(map.props.map((prop) => prop.prefabId));

    // Asphalt lot + grass frame + regular parking furniture.
    expect(prefabIds.has('lot_asphalt')).toBe(true);
    expect(prefabIds.has('grass_patch')).toBe(true);
    expect(prefabIds.has('parking_line')).toBe(true);
    expect(prefabIds.has('line_dashed')).toBe(true);
    expect(prefabIds.has('curb')).toBe(true);
    expect(prefabIds.has('curb_redwhite')).toBe(true);
    expect(prefabIds.has('fence')).toBe(true);
    // Lane furniture + roadside decoration.
    expect(prefabIds.has('traffic_cone')).toBe(true);
    expect(prefabIds.has('sign')).toBe(true);
    expect(prefabIds.has('tree')).toBe(true);
    expect(prefabIds.has('streetlamp')).toBe(true);
    // Scattered pillars are gone: the layout is a regular lot now.
    expect(prefabIds.has('pillar')).toBe(false);
  });

  it('renders one asphalt slab and a grass frame around it', () => {
    for (const id of [2, 25, 50]) {
      const map = generateMap(levelConfigFor(id));
      const slab = map.props.find((prop) => prop.prefabId === 'lot_asphalt');

      expect(slab).toBeDefined();
      // The slab is a flat plane scaled to the drivable rectangle.
      expect(slab!.scale[0]).toBeGreaterThan(10);
      expect(slab!.scale[2]).toBeGreaterThan(10);

      const slabMinX = slab!.position[0] - slab!.scale[0] / 2;
      const slabMaxX = slab!.position[0] + slab!.scale[0] / 2;
      const slabMinZ = slab!.position[2] - slab!.scale[2] / 2;
      const slabMaxZ = slab!.position[2] + slab!.scale[2] / 2;

        // Grass strips frame the slab: they must not overlap its surface.
        // A 1 cm tolerance absorbs float error where strips merely touch.
        const EPS = 0.01;
        const grassStrips = map.props.filter((prop) => prop.prefabId === 'grass_patch');
        expect(grassStrips).toHaveLength(4);
        for (const strip of grassStrips) {
          const sMinX = strip.position[0] - strip.scale[0] / 2;
          const sMaxX = strip.position[0] + strip.scale[0] / 2;
          const sMinZ = strip.position[2] - strip.scale[2] / 2;
          const sMaxZ = strip.position[2] + strip.scale[2] / 2;
          const overlaps =
            sMinX < slabMaxX - EPS &&
            sMaxX > slabMinX + EPS &&
            sMinZ < slabMaxZ - EPS &&
            sMaxZ > slabMinZ + EPS;
          expect(overlaps).toBe(false);
        }

      // The ground itself is grass; asphalt comes from the slab.
      expect(map.environment.ground.base).toBe('grass');
      expect(map.environment.showGrid).toBe(false);
    }
  });

  it('lays out parking dividers at equal spacing', () => {
    // Parallel layout: stalls run along the lane with a constant frontage.
    const map = generateMap(levelConfigFor(5));
    const lines = map.props
      .filter((prop) => prop.prefabId === 'parking_line' && prop.position[0] < 0)
      .map((prop) => prop.position[2])
      .sort((a, b) => a - b);

    expect(lines.length).toBeGreaterThanOrEqual(3);
    const gaps = lines.slice(1).map((z, index) => Number((z - lines[index]!).toFixed(3)));
    const uniqueGaps = new Set(gaps);
    // Every divider is one stall apart: a single, constant gap.
    expect(uniqueGaps.size).toBe(1);
    expect([...uniqueGaps][0]).toBeCloseTo(SLOT_DEPTH, 2);
  });

  it('parks exactly parkedCount cars in stalls, never on the target', () => {
    // `corridor` layouts are driving-only by design (verified separately).
    for (const id of [2, 8, 35, 50]) {
      const config = levelConfigFor(id);
      expect(config.layoutType).not.toBe('corridor');
      const map = generateMap(config);
      const parked = map.props.filter((prop) => prop.assetId !== undefined);
      const spot = map.objective.parkingSpot;

      expect(parked).toHaveLength(config.parkedCount);
      for (const car of parked) {
        const sameStall =
          Math.abs(car.position[0] - spot.position[0]) < 0.5 &&
          Math.abs(car.position[2] - spot.position[2]) < 0.5;
        expect(sameStall).toBe(false);
      }
    }
  });

  it('assigns varied parked-car assets and colours later levels', () => {
    const map = generateMap(levelConfigFor(45));
    const assetIds = new Set(
      map.props.filter((prop) => prop.assetId).map((prop) => prop.assetId),
    );

    expect(assetIds.size).toBeGreaterThan(1);
    for (const assetId of assetIds) {
      expect([
        'prop_parked_sedan',
        'prop_parked_pickup',
        'prop_parked_truck',
        'prop_parked_suv4',
        'prop_parked_compact',
      ]).toContain(assetId);
    }
  });
});
