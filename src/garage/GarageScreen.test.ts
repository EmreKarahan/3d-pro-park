import { describe, expect, it } from 'vitest';
import { VehicleRegistry } from './VehicleRegistry';
import type { VehicleDefinition } from './vehicles/types';

/**
 * Garage module boundary (task 3).
 *
 * The game shell only needs this small API: `getVehicles()`, `getSelected()`,
 * `select(id)`, `onChange` (+ paint). These tests pin that surface and the
 * "one data file per car" structure. DOM/WebGL behaviour is covered by the
 * browser verification run (tools/verify-road.cjs + the garage checks).
 */

function makeRegistry(): VehicleRegistry {
  const defs: VehicleDefinition[] = [
    {
      id: 'alpha',
      nameKey: 'vehicle.alpha.name',
      modelUrl: '/assets/models/cars/FREE_CAR_01.glb',
      bodyMeshName: 'car_body',
      wheelNames: { fl: 'wheel_fl', fr: 'wheel_fr', rl: 'wheel_bl', rr: 'wheel_br' },
      lengthM: 4,
      widthM: 2,
      feelKey: 'vehicle.feel.test',
      defaultColor: '#111111',
      colors: ['#111111', '#222222'],
      order: 1,
    },
    {
      id: 'beta',
      nameKey: 'vehicle.beta.name',
      modelUrl: '/assets/models/cars/FREE_TRUCK_01.glb',
      bodyMeshName: 'truck_body',
      wheelNames: { fl: 'wheel_fl', fr: 'wheel_fr', rl: 'wheel_bl', rr: 'wheel_br' },
      lengthM: 7,
      widthM: 3,
      feelKey: 'vehicle.feel.test',
      defaultColor: '#333333',
      colors: ['#333333'],
      order: 2,
    },
  ];
  return new VehicleRegistry(defs);
}

describe('garage module API', () => {
  it('exposes exactly the public surface the game uses', () => {
    const registry = makeRegistry();
    for (const method of ['getVehicles', 'getSelected', 'select', 'onChange', 'step', 'getColor', 'setColor']) {
      expect(typeof (registry as unknown as Record<string, unknown>)[method]).toBe('function');
    }
  });

  it('drives everything from registry data (no hardcoded cars in the UI)', () => {
    const registry = makeRegistry();
    // A registry with custom ids is honoured verbatim by the public API.
    expect(registry.getVehicles().map((v) => v.id)).toEqual(['alpha', 'beta']);
    expect(registry.getSelected().id).toBe('alpha');
    expect(registry.getColor()).toBe('#111111');
    expect(registry.getColor('beta')).toBe('#333333');
    registry.step(1);
    expect(registry.getSelected().nameKey).toBe('vehicle.beta.name');
  });

  it('notifies on select and colour with the registry vehicle', () => {
    const registry = makeRegistry();
    const seen: Array<[string, string, string]> = [];
    registry.onChange((change) => seen.push([change.reason, change.vehicle.id, change.color]));
    registry.select('beta');
    registry.setColor('#abcdef', 'beta');
    expect(seen).toEqual([
      ['select', 'beta', '#333333'],
      ['color', 'beta', '#abcdef'],
    ]);
  });

  it('keeps one definition file per car (no god file)', async () => {
    const modules = await Promise.all([
      import('./vehicles/sport'),
      import('./vehicles/compact'),
      import('./vehicles/suv4'),
      import('./vehicles/suv2'),
      import('./vehicles/pickup'),
      import('./vehicles/truck'),
    ]);
    const ids = modules.map((module) => (module.default as VehicleDefinition).id);
    expect(new Set(ids).size).toBe(6);
    for (const module of modules) {
      const def = module.default as VehicleDefinition;
      expect(def.modelUrl.startsWith('/assets/')).toBe(true);
      expect(def.colors.length).toBeGreaterThan(0);
    }
  });

  it('tolerates storage being unavailable (private mode / SSR)', () => {
    // No throw, in-memory behaviour only.
    const registry = makeRegistry();
    expect(() => {
      registry.select('beta');
      registry.setColor('#00ff00');
      registry.step(-1);
    }).not.toThrow();
  });
});
