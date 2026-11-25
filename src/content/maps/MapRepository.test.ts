import { describe, expect, it } from 'vitest';
import { JsonMapRepository } from './JsonMapRepository';
import { MapNotFoundError, MapValidationError, migrateMap, validateMap } from './MapRepository';
import level001Raw from './level_001.json';

/** Raw level_001 as a mutable record (the bundled JSON is correct by design). */
const RAW = level001Raw as unknown as Record<string, unknown>;

describe('MapRepository / validateMap', () => {
  it('validates level_001 and exposes every required field', async () => {
    const repository = new JsonMapRepository();

    const map = await repository.getMap('level_001');

    expect(map.schemaVersion).toBe(1);
    expect(map.id).toBe('level_001');
    expect(map.name).toBe('Park Alıştırma');

    // Spawn is a full transform the car can be placed on.
    expect(map.spawn.position).toHaveLength(3);
    expect(Number.isFinite(map.spawn.rotationY)).toBe(true);

    // Colliders are in the box format the collision system consumes.
    expect(map.colliders.length).toBeGreaterThan(0);
    const wall = map.colliders.find((collider) => collider.id === 'wall_north');
    expect(wall).toBeDefined();
    expect(wall?.shape).toBe('box');
    expect(wall?.size).toHaveLength(3);
    expect(wall?.solid).toBe(true);

    expect(map.objective.type).toBe('parking');
    expect(map.objective.parkingSpot.size.width).toBeGreaterThan(0);
    expect(map.objective.timeLimitSeconds).toBe(90);

    expect(map.environment.preset).toBe('day');
    expect(map.environment.ground.size).toBeGreaterThan(0);
    expect(map.props.length).toBeGreaterThan(0);
  });

  it('throws for a missing required field', () => {
    const withoutSpawn = { ...RAW };
    delete withoutSpawn['spawn'];
    expect(() => validateMap(withoutSpawn)).toThrow(MapValidationError);
    expect(() => validateMap(withoutSpawn)).toThrow(/spawn/);

    expect(() => validateMap({ ...RAW, colliders: undefined })).toThrow(/colliders/);
    expect(() => validateMap({ ...RAW, id: '' })).toThrow(/id/);
    expect(() => validateMap({ ...RAW, objective: undefined })).toThrow(/objective/);

    // Non-object payloads fail cleanly too.
    expect(() => validateMap(null)).toThrow(MapValidationError);
    expect(() => validateMap('nope')).toThrow(MapValidationError);
  });

  it('rejects colliders with invalid sizes', () => {
    const broken = {
      ...RAW,
      colliders: [{ id: 'bad', shape: 'box', position: [0, 0, 0], size: [0, 1, 1] }],
    };

    expect(() => validateMap(broken)).toThrow(/colliders\[0\]\.size/);
  });

  it('migrates a schemaVersion 0 legacy map to v1 without crashing', () => {
    const legacy = {
      schemaVersion: 0,
      mapId: 'legacy_01',
      title: 'Eski Otopark',
      start: { position: [-16, 0, -18], rotationY: 0 },
      lighting: { preset: 'dusk', timeOfDay: 18 },
      obstacles: [
        { id: 'o1', x: 4, z: -8, w: 2, h: 3, d: 2 },
        { id: 'o2', x: -4, z: -8, w: 2, h: 3, d: 2 },
      ],
      parking: { id: 'spot_old', x: 0, z: 10, rotationY: 0, width: 3, depth: 5 },
    };

    const migrated = migrateMap(legacy) as Record<string, unknown>;
    expect(migrated['schemaVersion']).toBe(1);

    const map = validateMap(legacy);
    expect(map.schemaVersion).toBe(1);
    expect(map.id).toBe('legacy_01');
    expect(map.name).toBe('Eski Otopark');
    expect(map.colliders).toHaveLength(2);
    expect(map.colliders[0]).toMatchObject({
      id: 'o1',
      shape: 'box',
      position: [4, 1.5, -8],
      size: [2, 3, 2],
    });
    expect(map.objective.parkingSpot.id).toBe('spot_old');
    expect(map.objective.parkingSpot.size).toEqual({ width: 3, depth: 5 });
    expect(map.environment.preset).toBe('dusk');
    expect(map.spawn.position).toEqual([-16, 0, -18]);
  });

  it('leaves schemaVersion 1 payloads untouched and rejects future versions', () => {
    expect(migrateMap(RAW)).toBe(RAW);
    expect(() => migrateMap({ ...RAW, schemaVersion: 2 })).toThrow(MapValidationError);
  });

  it('lists maps from index.json in order', async () => {
    const repository = new JsonMapRepository();

    const maps = await repository.listMaps();
    const ids = maps.map((entry) => entry.id);

    // 50 progression levels, then the bonus mall map.
    expect(ids).toHaveLength(51);
    expect(ids.slice(0, 50)).toEqual(
      Array.from({ length: 50 }, (_value, index) => `level_${String(index + 1).padStart(3, '0')}`),
    );
    expect(ids[50]).toBe('mall_lot_01');
    expect(maps[50]?.bonus).toBe(true);

    const levelsOnly = await repository.listLevelMaps();
    expect(levelsOnly).toHaveLength(50);
    expect(levelsOnly.every((entry) => entry.bonus !== true)).toBe(true);
  });

  it('loads level_001 from the handcrafted JSON and level_050 from the generator', async () => {
    const repository = new JsonMapRepository();

    const bundled = await repository.getMap('level_001');
    expect(bundled.name).toBe('Park Alıştırma');
    expect(bundled.objective.parkingSpot.id).toBe('spot_03');

    const generated = await repository.getMap('level_050');
    expect(generated.id).toBe('level_050');
    expect(generated.name).toBe('Bölüm 50');
    // Difficulty overrides come from the generated config.
    expect(generated.objective.angleToleranceDeg).toBeDefined();
    expect(generated.objective.posTolerance).toBeDefined();
    expect(generated.colliders.length).toBeGreaterThan(0);

    // The bonus map still loads from its own JSON.
    const bonus = await repository.getMap('mall_lot_01');
    expect(bonus.objective.parkingSpot.id).toBe('spot_mall_01');
    expect(bonus.environment.preset).toBe('dusk');

    // Generated levels are procedurally built, not bundled: same id twice
    // returns an identical, deterministic map.
    const again = await repository.getMap('level_050');
    expect(again).toEqual(generated);
  });

  it('exposes a different preset and collider count for mall_lot_01', async () => {
    const repository = new JsonMapRepository();

    const [training, mall] = await Promise.all([
      repository.getMap('level_001'),
      repository.getMap('mall_lot_01'),
    ]);

    expect(mall.environment.preset).not.toBe(training.environment.preset);
    expect(mall.colliders.length).not.toBe(training.colliders.length);
    expect(mall.props.length).toBeGreaterThan(training.props.length);
    expect(mall.objective.parkingSpot.id).toBe('spot_mall_01');
  });

  it('reports a missing map instead of crashing', async () => {
    const repository = new JsonMapRepository({ fetchImpl: null });

    await expect(repository.getMap('does_not_exist')).rejects.toBeInstanceOf(MapNotFoundError);
  });

  it('falls back to fetch when the map is not bundled', async () => {
    const fetched = JSON.parse(JSON.stringify(RAW)) as Record<string, unknown>;
    fetched['id'] = 'remote_01';
    const urls: string[] = [];
    const repository = new JsonMapRepository({
      localMaps: {},
      baseUrl: 'https://example.test/maps/',
      index: { schemaVersion: 1, levels: [{ id: 'remote_01', file: 'remote_01.json', name: 'R', order: 1 }] },
      fetchImpl: async (url) => {
        urls.push(url);
        return { ok: true, json: async () => fetched };
      },
    });

    const map = await repository.getMap('remote_01');

    expect(map.id).toBe('remote_01');
    expect(urls).toEqual(['https://example.test/maps/remote_01.json']);
  });
});
