import { describe, expect, it } from 'vitest';
import { JsonVehicleRepository, loadVehicleDefinition, migrateVehicle, validateVehicle, VehicleValidationError } from './JsonVehicleRepository';
import compactGreenSedan from './compact_green_sedan.json';
import sportRed from './sport_red.json';

const COMPACT = compactGreenSedan as unknown as Record<string, unknown>;
const SPORT = sportRed as unknown as Record<string, unknown>;

describe('JsonVehicleRepository', () => {
  it('validates the bundled compact sedan and reads every required field', async () => {
    const repository = new JsonVehicleRepository();
    const def = await repository.getVehicle('compact_green_sedan');

    expect(def).not.toBeNull();
    expect(def?.schemaVersion).toBe(1);
    expect(def?.id).toBe('compact_green_sedan');
    expect(def?.name).toBe('Yeşil Kompakt Sedan');
    expect(def?.model).toBe('car_compact');
    expect(def?.placeholder).toBe(false);

    expect(def?.collider.type).toBe('box');
    expect(def?.collider.size).toHaveLength(3);
    expect(def?.collider.centerOffset[1]).toBeGreaterThan(0);

    expect(def?.handling.maxSpeed).toBe(135);
    expect(def?.handling.accel).toBe(48);
    expect(def?.handling.brake).toBe(80);
    expect(def?.handling.turnRadius).toBeGreaterThan(0);

    expect(def?.skinTargets.body.length).toBeGreaterThan(0);
    expect(def?.skinTargets.wheels).toEqual([
      'wheel_fl',
      'wheel_fr',
      'wheel_rl',
      'wheel_rr',
    ]);

    expect(def?.camera.fov).toBe(60);
  });

  it('keeps the same collider box but a different handling profile for sport_red', async () => {
    const repository = new JsonVehicleRepository();

    const [compact, sport] = await Promise.all([
      repository.getVehicle('compact_green_sedan'),
      repository.getVehicle('sport_red'),
    ]);

    expect(sport).not.toBeNull();
    expect(sport?.collider.size).toEqual(compact?.collider.size);
    expect(sport?.collider.centerOffset).toEqual(compact?.collider.centerOffset);

    expect(sport!.handling.maxSpeed).toBeGreaterThan(compact!.handling.maxSpeed);
    expect(sport!.handling.accel).toBeGreaterThan(compact!.handling.accel);
    expect(sport!.handling.brake).toBeGreaterThan(compact!.handling.brake);
    expect(sport!.handling.turnRadius).toBeLessThan(compact!.handling.turnRadius);
  });

  it('lists every bundled vehicle (all six authored models)', async () => {
    const repository = new JsonVehicleRepository();

    const ids = (await repository.listVehicles()).map((def) => def.id).sort();

    expect(ids).toEqual([
      'compact_green_sedan',
      'pickup_tarp',
      'sport_red',
      'suv_4door',
      'suv_twodoor',
      'truck_cargo',
    ]);
  });

  it('throws with a dotted path when a handling field is missing', () => {
    const brokenHandling = {
      ...COMPACT,
      handling: { ...(COMPACT['handling'] as Record<string, unknown>) },
    };
    delete (brokenHandling.handling as Record<string, unknown>)['accel'];

    expect(() => validateVehicle(brokenHandling)).toThrow(/handling\.accel/);

    // Nested collider path as well.
    const brokenCollider = {
      ...COMPACT,
      collider: { type: 'box', centerOffset: [0, 0.75, 0] },
    };
    expect(() => validateVehicle(brokenCollider)).toThrow(/collider\.size/);

    // Top-level required fields.
    expect(() => validateVehicle({ ...COMPACT, id: '' })).toThrow(/id/);
    expect(() => validateVehicle({ ...COMPACT, model: '' })).toThrow(/model/);
    expect(() => validateVehicle(null)).toThrow(VehicleValidationError);
  });

  it('migrates a schemaVersion 0 vehicle without crashing', () => {
    const legacy = {
      schemaVersion: 0,
      vehicleId: 'legacy_car',
      title: 'Eski Araç',
      modelPath: 'car_hero',
      topSpeed: 110,
      acceleration: 30,
      braking: 65,
      steerRate: 1.1,
      steerResponse: 6,
      drag: 0.34,
      rollFriction: 8,
      turnRadius: 6.2,
      collider: { type: 'box', centerOffset: [0, 0.7, 0], size: [1.8, 1.4, 4.2] },
      skinTargets: { body: ['body'], wheels: ['wheel_fl'] },
      camera: { distance: 7, height: 3, lookAhead: 3, fov: 60 },
      placeholder: true,
    };

    const migrated = migrateVehicle(legacy) as Record<string, unknown>;
    expect(migrated['schemaVersion']).toBe(1);
    expect(migrated['id']).toBe('legacy_car');
    expect(migrated['model']).toBe('car_hero');

    const def = loadVehicleDefinition(legacy);
    expect(def.id).toBe('legacy_car');
    expect(def.name).toBe('Eski Araç');
    expect(def.handling.maxSpeed).toBe(110);
    expect(def.handling.accel).toBe(30);
    expect(def.handling.brake).toBe(65);
    expect(def.collider.size).toEqual([1.8, 1.4, 4.2]);
  });

  it('leaves schemaVersion 1 payloads untouched and rejects future versions', () => {
    expect(migrateVehicle(SPORT)).toBe(SPORT);
    expect(() => migrateVehicle({ ...SPORT, schemaVersion: 2 })).toThrow(VehicleValidationError);
  });

  it('skips invalid definitions instead of throwing at construction', async () => {
    const repository = new JsonVehicleRepository({
      vehicles: [COMPACT, { id: 'broken' }],
    });

    const vehicles = await repository.listVehicles();

    expect(vehicles.map((def) => def.id)).toEqual(['compact_green_sedan']);
    expect(await repository.getVehicle('broken')).toBeNull();
    expect(await repository.getVehicle('unknown_id')).toBeNull();
  });

  it('supports synchronous lookup for builders', () => {
    const repository = new JsonVehicleRepository();

    expect(repository.getVehicleSync('sport_red')?.id).toBe('sport_red');
    expect(repository.getVehicleSync('nope')).toBeNull();
  });
});
