import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Draw-call budget guards (task 7).
 *
 * Measured with `tools/perf.cjs` on Chrome/swiftshader (same scene, same
 * materials, identical pixels - see tools/shots/perf_before_* vs
 * perf_after3_*):
 *
 *   level   before          after
 *   L01     127 calls       52 calls
 *   L20     244 calls       81 calls
 *   L36     270 calls       65 calls
 *   L41     616 calls      104 calls
 *   --------------------------------
 *   avg     314             76      (target < 250: MET)
 *   tris    unchanged (~40.9k avg), textures unchanged
 *
 * Two batching passes deliver this:
 *  1. streetScene: every shared-geometry static prop (trees, lamps, hedges,
 *     barrier stripes, curbs, sign poles) becomes an InstancedMesh group per
 *     (geometry x material).
 *  2. RoadCarFactory: parked/traffic cars merge their body+glass primitives
 *     into one geometry per material (2 draw calls per car instead of ~8).
 * The player car keeps its wheel pivots and light overlays, so it is never
 * merged.
 *
 * These source guards keep both passes wired up.
 */

const streetScene = readFileSync(new URL('../rendering/streetScene.ts', import.meta.url), 'utf8');
const carFactory = readFileSync(new URL('../rendering/RoadCarFactory.ts', import.meta.url), 'utf8');
const engine = readFileSync(new URL('../core/GameEngine.ts', import.meta.url), 'utf8');

describe('draw-call budget', () => {
  it('static street props are batched into InstancedMesh groups', () => {
    expect(streetScene).toContain('function batchStaticProps');
    expect(streetScene).toContain('new THREE.InstancedMesh(');
    // Called at the end of every build so no level can skip batching.
    expect(streetScene).toMatch(/batchStaticProps\(world\);\s*\n}/);
  });

  it('parked and moving cars merge static primitives (player keeps its rig)', () => {
    expect(carFactory).toContain('function mergeModelByMaterial');
    expect(carFactory).toContain('mergeGeometries(');
    // mergeStatic is opt-in: exactly the two traffic call sites pass it.
    const mergeStaticUses = engine.match(/mergeStatic: true/g) ?? [];
    expect(mergeStaticUses.length).toBe(2);
    expect(engine).toMatch(/isPlayer: true[\s\S]{0,120}withWheels: true[\s\S]{0,80}}\);/);
  });

  it('merged car geometry is disposed with the instance (no GPU leak)', () => {
    expect(carFactory).toMatch(/for \(const geometry of mergedGeometries\) geometry\.dispose\(\);/);
  });

  it('quality settings can still turn shadows off (low-end GPUs)', () => {
    expect(engine).toContain('setVisuals');
    expect(engine).toContain('shadowMap.enabled = options.shadows');
  });
});
