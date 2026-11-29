import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  acceptLampClusters,
  areaOfTriangles,
  clusterLampTriangles,
  LAMP_CLUSTER_MAX_WIDTH_RATIO,
  LAMP_OVERLAY_AREA_BUDGET,
  selectOverlayLamps,
  type LampKind,
  type LampTriangle,
} from './RoadCarLamps';

/**
 * Overlay lamp selection (task: truck/pickup brake+reverse lamps).
 *
 * The pack paints big body surfaces with the same palette swatch as a lamp
 * (FREE_TRUCK_01's cream cargo doors, FREE_PICKUP_TARP_01's red tarp), which
 * used to light up as one huge lamp. These tests pin the clustering rules and
 * the small/balanced/inside-body guarantees that replaced the naive
 * "everything lamp-coloured" selection.
 *
 * The real GLB geometry runs in `tools/lamp-symmetry.cjs` (browser); here the
 * same rules are exercised on synthetic triangles so they can fail fast.
 */

const FORWARD = new THREE.Vector3(0, 0, 1);

function lampTriangle(
  kind: LampKind,
  x: number,
  y: number,
  z: number,
  size = 0.2,
): LampTriangle {
  const corners: LampTriangle['corners'] = [
    new THREE.Vector3(x, y, z),
    new THREE.Vector3(x + size, y, z),
    new THREE.Vector3(x, y + size, z),
  ];
  return {
    kind,
    corners,
    uv: [0, 0],
    centre: new THREE.Vector3(x + size / 3, y + size / 3, z),
    normal: new THREE.Vector3(0, 0, -1),
    end: 'rear',
    side: x >= 0 ? 'left' : 'right',
    depth: Math.abs(z),
    woundInward: false,
  };
}

/** A small grid of triangles forming one solid lamp rectangle. */
function lampGrid(kind: LampKind, cx: number, cy: number, z: number, w = 0.4, h = 0.2): LampTriangle[] {
  const cols = 3;
  const rows = 2;
  const out: LampTriangle[] = [];
  for (let i = 0; i < cols; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      const x = cx - w / 2 + (i * w) / cols;
      const y = cy - h / 2 + (j * h) / rows;
      out.push(lampTriangle(kind, x, y, z, Math.min(w / cols, h / rows)));
    }
  }
  return out;
}

const CAR_BOX = new THREE.Box3(new THREE.Vector3(-1.1, 0, -2.2), new THREE.Vector3(1.1, 1.5, 2.2));

describe('lamp clustering', () => {
  it('groups touching triangles and splits disjoint ones', () => {
    const left = lampGrid('red', 0.8, 0.6, -2.1);
    const right = lampGrid('red', -0.8, 0.6, -2.1);
    const clusters = clusterLampTriangles([...left, ...right], FORWARD, 0.12);
    expect(clusters).toHaveLength(2);
    expect(clusters.map((c) => c.side).sort()).toEqual(['left', 'right']);
  });

  it('a panel-scale surface exceeds the lamp size limits', () => {
    // One big sheet (like a cargo door) spanning the whole rear face.
    const big: LampTriangle[] = [];
    for (let i = 0; i < 20; i += 1) {
      for (let j = 0; j < 10; j += 1) {
        big.push(lampTriangle('white', -1.0 + i * 0.1, 0.2 + j * 0.1, -2.2, 0.1));
      }
    }
    const clusters = clusterLampTriangles(big, FORWARD, 0.03);
    expect(clusters).toHaveLength(1);
    const size = clusters[0]!.size;
    expect(size.x).toBeGreaterThan(CAR_BOX.getSize(new THREE.Vector3()).x * LAMP_CLUSTER_MAX_WIDTH_RATIO);
    expect(acceptLampClusters(clusters, CAR_BOX, FORWARD)).toHaveLength(0);
  });

  it('small tail lamps near the rear plane are accepted', () => {
    const clusters = clusterLampTriangles(lampGrid('red', 0.8, 0.6, -2.1), FORWARD, 0.12);
    expect(acceptLampClusters(clusters, CAR_BOX, FORWARD)).toHaveLength(clusters.length);
  });

  it('a lamp-sized cluster near the middle of the car is rejected (depth)', () => {
    const clusters = clusterLampTriangles(lampGrid('red', 0.8, 0.6, 0.2), FORWARD, 0.12);
    expect(acceptLampClusters(clusters, CAR_BOX, FORWARD)).toHaveLength(0);
  });
});

describe('overlay selection', () => {
  it('picks the symmetric pair and copies it to both sides at equal size', () => {
    const triangles = [
      ...lampGrid('red', 0.85, 0.6, -2.18),
      ...lampGrid('red', -0.85, 0.6, -2.18),
    ];
    const selection = selectOverlayLamps(triangles, CAR_BOX, FORWARD);
    expect(selection.debug.brakeFallback).toBe(false);
    expect(selection.brake.length).toBeGreaterThan(0);
    expect(selection.debug.brakeLeftArea).toBeCloseTo(selection.debug.brakeRightArea, 6);
  });

  it('ignores a huge painted panel and uses the fallback instead', () => {
    // Body-panel scale white sheet (cargo doors) + no valid reverse lamp.
    const panel: LampTriangle[] = [];
    for (let i = 0; i < 20; i += 1) {
      for (let j = 0; j < 10; j += 1) {
        panel.push(lampTriangle('white', -1.0 + i * 0.1, 0.2 + j * 0.1, -2.2, 0.1));
      }
    }
    const selection = selectOverlayLamps(panel, CAR_BOX, FORWARD);
    // The panel is not used: the overlay is the small fallback pair.
    expect(selection.debug.reverseFallback).toBe(true);
    expect(selection.debug.reverseArea).toBeLessThan(
      selection.debug.rearFaceArea * LAMP_OVERLAY_AREA_BUDGET,
    );
    expect(selection.debug.reverseLeftArea).toBeCloseTo(selection.debug.reverseRightArea, 6);
  });

  it('overlay area is a small share of the rear face and stays inside the body', () => {
    const triangles = [
      ...lampGrid('red', 0.85, 0.6, -2.18),
      ...lampGrid('red', -0.85, 0.6, -2.18),
      ...lampGrid('white', 0.85, 0.42, -2.18),
      ...lampGrid('white', -0.85, 0.42, -2.18),
    ];
    const selection = selectOverlayLamps(triangles, CAR_BOX, FORWARD);
    expect(selection.debug.brakeArea).toBeLessThan(
      selection.debug.rearFaceArea * LAMP_OVERLAY_AREA_BUDGET,
    );
    expect(selection.debug.reverseArea).toBeLessThan(
      selection.debug.rearFaceArea * LAMP_OVERLAY_AREA_BUDGET,
    );
    for (const triangle of [...selection.brake, ...selection.reverse]) {
      for (const corner of triangle.corners) {
        expect(corner.x).toBeGreaterThanOrEqual(CAR_BOX.min.x - 0.05);
        expect(corner.x).toBeLessThanOrEqual(CAR_BOX.max.x + 0.05);
        expect(corner.y).toBeGreaterThanOrEqual(CAR_BOX.min.y - 0.05);
        expect(corner.y).toBeLessThanOrEqual(CAR_BOX.max.y + 0.05);
      }
    }
  });

  it('overlays are snapped onto the rear plane (never buried inside the body)', () => {
    const triangles = [
      ...lampGrid('red', 0.85, 0.6, -1.9), // authored slightly inside
      ...lampGrid('red', -0.85, 0.6, -1.9),
    ];
    const selection = selectOverlayLamps(triangles, CAR_BOX, FORWARD);
    const minZ = Math.min(...selection.brake.flatMap((t) => t.corners.map((c) => c.z)));
    expect(minZ).toBeLessThanOrEqual(CAR_BOX.min.z + 0.05);
    expect(minZ).toBeGreaterThanOrEqual(CAR_BOX.min.z - 0.05);
  });

  it('area helper matches the geometric area', () => {
    // Right triangle with legs 0.2 x 0.2 -> area 0.02
    expect(areaOfTriangles([lampTriangle('red', 0, 0, 0, 0.2)])).toBeCloseTo(0.02, 6);
  });
});
