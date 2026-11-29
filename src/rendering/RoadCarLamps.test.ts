import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  classifyLampColour,
  countCorners,
  isLampColour,
  type LampTriangle,
} from './RoadCarLamps';

/**
 * Lamp rules (task: sport car missing lamps + square brake lights).
 *
 * The geometry-heavy checks (mirroring, overlay bounds) need a real GLB and a
 * DOM canvas, so they run in `tools/lamps.cjs` against the live app. These
 * tests pin the pure rules and the wiring that made the bug possible.
 */

const source = readFileSync(new URL('./RoadCarLamps.ts', import.meta.url), 'utf8');
const factory = readFileSync(new URL('./RoadCarFactory.ts', import.meta.url), 'utf8');

describe('lamp colour classification', () => {
  it('recognises the pack lamp swatches', () => {
    expect(classifyLampColour([250, 249, 240])).toBe('white'); // head lamp
    expect(classifyLampColour([196, 32, 28])).toBe('red'); // tail lamp
    expect(classifyLampColour([224, 150, 40])).toBe('amber'); // indicator
  });

  it('never mistakes body paint or trim for a lamp', () => {
    expect(classifyLampColour([69, 102, 169])).toBeNull(); // sport blue
    expect(classifyLampColour([53, 85, 46])).toBeNull(); // compact green
    expect(classifyLampColour([40, 40, 42])).toBeNull(); // black trim
    expect(classifyLampColour([120, 120, 124])).toBeNull(); // grey trim
  });

  it('exposes a guard used by the painter', () => {
    expect(isLampColour([196, 32, 28])).toBe(true);
    expect(isLampColour([53, 85, 46])).toBe(false);
  });
});

function triangle(partial: Partial<LampTriangle>): LampTriangle {
  const corners: LampTriangle['corners'] = [
    { x: 0, y: 0, z: 0 } as never,
    { x: 1, y: 0, z: 0 } as never,
    { x: 0, y: 1, z: 0 } as never,
  ];
  return {
    kind: 'red',
    corners,
    uv: [0.5, 0.5],
    centre: { x: 0, y: 0, z: 0 } as never,
    normal: { x: 0, y: 0, z: 1 } as never,
    end: 'rear',
    side: 'left',
    depth: 2,
    woundInward: false,
    ...partial,
  };
}

describe('lamp corner counting', () => {
  it('counts per corner and ignores side markers', () => {
    const corners = countCorners([
      triangle({ kind: 'red', end: 'rear', side: 'left' }),
      triangle({ kind: 'red', end: 'rear', side: 'right' }),
      triangle({ kind: 'white', end: 'front', side: 'left' }),
      triangle({ kind: 'white', end: 'side' }),
    ]);
    expect(corners['rear-left']?.red).toBe(1);
    expect(corners['rear-right']?.red).toBe(1);
    expect(corners['front-left']?.white).toBe(1);
    // The side marker is not counted as front/rear.
    expect(corners['side-left']).toBeUndefined();
  });
});

describe('lamp repair wiring', () => {
  it('lamp swatches are excluded from the paint set', () => {
    // measurePaintSwatches must skip lamp colours, or tail lamps get painted.
    const measure = factory.slice(factory.indexOf('function measurePaintSwatches'));
    const body = measure.slice(0, measure.indexOf('function extractPalette'));
    expect(body).toContain('isLampColour');
    expect(body).toContain('protectedSwatches');
  });

  it('the palette repaint protects lamp swatches', () => {
    expect(factory).toMatch(/recolorPalette\(`#\$\{bodyColor\.getHexString\(\)\}`, template\.paintSwatches, template\.lampSwatches\)/);
    expect(factory).toContain('isLampPixel');
  });

  it('lamp faces are drawn double-sided (fixes inward-wound lamps)', () => {
    expect(source).toContain('export function buildLampFaceTwin');
    expect(source).toContain('THREE.DoubleSide');
    expect(factory).toContain('buildLampFaceTwin(template.lampTwinTriangles, twinMaterial)');
  });

  it('the overlay is built from the model tail lamp triangles, not a BoxGeometry', () => {
    expect(source).toContain('export function buildLampOverlay');
    // Lamp overlays must not use the old box geometry path.
    expect(factory).not.toContain('getLightAssets');
    expect(factory).not.toMatch(/new THREE\.BoxGeometry\(1, 1, 1\), brake/);
  });

  it('overlay and twin meshes are excluded from body repaint and static merge', () => {
    expect(factory).toMatch(/\/\^road-car-\(brake\|reverse\)\/\.test\(mesh\.name\)/);
    expect(factory).toMatch(/\/\^road-car-\(brake\|reverse\|lamp-faces\)\/\.test\(mesh\.name\)/);
  });

  it('lamp materials are shared and disposed with the level', () => {
    expect(source).toContain('let overlayMaterials');
    expect(source).toContain('export function getOverlayMaterials');
    expect(source).toContain('export function disposeOverlayMaterials');
    expect(factory).toMatch(/disposeRoadCarSharedAssets\(\)[\s\S]{0,80}disposeOverlayMaterials\(\)/);
  });
});
