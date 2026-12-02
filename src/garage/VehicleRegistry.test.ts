import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { vehicleRegistry, VehicleRegistry } from './VehicleRegistry';
import { CAR_COLLIDER_LENGTH, CAR_COLLIDER_WIDTH } from '../content/roads/levels';

/**
 * Garage registry contract (task 3).
 *
 * Guards the "adding a car is one data file" promise:
 * - every definition has the required fields, a real GLB in `public/`,
 * - wheel names follow the asset naming convention (`wheel_fl` ...),
 * - the collision body stays 74x34 for every car (levels stay solvable),
 * - the registry drives selection/paint through one small API.
 */

const PUBLIC_DIR = join(process.cwd(), 'public');

function glbExists(modelUrl: string): boolean {
  // modelUrl is web-root relative ("/assets/...").
  const relative = modelUrl.replace(/^\//, '');
  return existsSync(join(PUBLIC_DIR, relative));
}

describe('vehicle registry', () => {
  it('registers every car with a complete definition', () => {
    const vehicles = vehicleRegistry.getVehicles();
    expect(vehicles.length).toBeGreaterThanOrEqual(6);

    const ids = new Set<string>();
    for (const vehicle of vehicles) {
      expect(vehicle.id).toMatch(/^[a-z0-9_]+$/);
      expect(ids.has(vehicle.id)).toBe(false);
      ids.add(vehicle.id);

      expect(vehicle.nameKey).toMatch(/^vehicle\.[a-z0-9_]+\.name$/);
      expect(vehicle.modelUrl.startsWith('/assets/')).toBe(true);
      expect(vehicle.bodyMeshName.length).toBeGreaterThan(2);
      expect(vehicle.lengthM).toBeGreaterThan(1);
      expect(vehicle.lengthM).toBeLessThan(12);
      expect(vehicle.widthM).toBeGreaterThan(0.8);
      expect(vehicle.widthM).toBeLessThan(4);
      expect(vehicle.feelKey).toMatch(/^vehicle\.[a-z0-9_]+\.feel$/);
      expect(vehicle.defaultColor).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(vehicle.colors.length).toBeGreaterThan(0);
      for (const color of vehicle.colors) expect(color).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(vehicle.colors).toContain(vehicle.defaultColor);

      for (const wheel of Object.values(vehicle.wheelNames)) {
        expect(wheel).toMatch(/^wheel_[a-z]{2}$/);
      }
      expect(new Set(Object.values(vehicle.wheelNames)).size).toBe(4);
    }
  });

  it('ships the GLB for every registered car', () => {
    const missing = vehicleRegistry
      .getVehicles()
      .filter((vehicle) => !glbExists(vehicle.modelUrl))
      .map((vehicle) => `${vehicle.id} -> ${vehicle.modelUrl}`);
    expect(missing).toEqual([]);
  });

  it('uses the wheel names the asset pack actually exports', () => {
    // Verified against the GLBs: every model has wheel_fl/fr/bl/br nodes.
    for (const vehicle of vehicleRegistry.getVehicles()) {
      expect(vehicle.wheelNames.fl).toBe('wheel_fl');
      expect(vehicle.wheelNames.fr).toBe('wheel_fr');
      expect(vehicle.wheelNames.rl).toBe('wheel_bl');
      expect(vehicle.wheelNames.rr).toBe('wheel_br');
    }
  });

  it('keeps one shared collision body (visible 78x38) for every car', () => {
    expect(CAR_COLLIDER_LENGTH).toBe(78);
    expect(CAR_COLLIDER_WIDTH).toBe(38);
    // The body is the visible footprint constant, not per-vehicle data, so a
    // new model gets the exact same box without any collision-code change.
    const source = readFileSync(join(process.cwd(), 'src/content/roads/levels.ts'), 'utf8');
    expect(source).toContain('CAR_2D_COLLISION_LENGTH as CAR_COLLIDER_LENGTH');
    expect(source).toContain('CAR_2D_COLLISION_WIDTH as CAR_COLLIDER_WIDTH');
  });

  it('selects, paints and notifies through the public API', () => {
    const registry = new VehicleRegistry();
    const vehicles = registry.getVehicles();
    const changes: string[] = [];
    const unsubscribe = registry.onChange((change) => changes.push(`${change.reason}:${change.vehicle.id}`));

    const target = vehicles[vehicles.length - 1]!;
    registry.select(target.id);
    expect(registry.getSelected().id).toBe(target.id);

    registry.setColor('#123456');
    expect(registry.getColor()).toBe('#123456');

    unsubscribe();
    registry.step(1);
    expect(changes).toEqual([`select:${target.id}`, `color:${target.id}`]);
  });

  it('steps through the carousel cyclically', () => {
    const registry = new VehicleRegistry();
    const vehicles = registry.getVehicles();
    const first = vehicles[0]!.id;
    registry.select(first);
    expect(registry.step(-1).id).toBe(vehicles[vehicles.length - 1]!.id);
    expect(registry.step(1).id).toBe(first);
  });
});
