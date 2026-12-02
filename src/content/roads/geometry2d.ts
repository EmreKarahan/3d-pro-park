/**
 * 2D collision math (ported verbatim from the reference game).
 *
 * Bodies are oriented boxes (OBB) plus a circle-vs-OBB test for cones. This is
 * the ONLY collision path for road levels: 3D meshes/bounding boxes/raycasts
 * are never used.
 */

export interface Vec2 {
  x: number;
  y: number;
}

/**
 * Corners of a box centred at `(cx, cy)`.
 * NOTE: expects the CENTER + full width/height, exactly like the reference.
 */
export function getCorners(cx: number, cy: number, w: number, h: number, angle: number): Vec2[] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const hw = w / 2;
  const hh = h / 2;
  return [
    { x: cx + hw * cos - hh * sin, y: cy + hw * sin + hh * cos },
    { x: cx - hw * cos - hh * sin, y: cy - hw * sin + hh * cos },
    { x: cx - hw * cos + hh * sin, y: cy - hw * sin - hh * cos },
    { x: cx + hw * cos + hh * sin, y: cy + hw * sin - hh * cos },
  ];
}

/**
 * Corners of a rectangle whose corners are cut at 45° (an octagon), centred at
 * `(cx, cy)` and rotated by `angle`. This is the visible-body shape of the
 * cars: flat flanks/ends with rounded corners, so two bodies can never
 * "collide" in the empty space above a rounded corner (ghost contact).
 */
export function getChamferedCorners(
  cx: number,
  cy: number,
  w: number,
  h: number,
  angle: number,
  chamfer: number,
): Vec2[] {
  const hw = w / 2;
  const hh = h / 2;
  const c = Math.max(0, Math.min(chamfer, hw, hh));
  const local: Array<[number, number]> = [
    [-(hw - c), hh],
    [hw - c, hh],
    [hw, hh - c],
    [hw, -(hh - c)],
    [hw - c, -hh],
    [-(hw - c), -hh],
    [-hw, -(hh - c)],
    [-hw, hh - c],
  ];
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return local.map(([x, y]) => ({
    x: cx + x * cos - y * sin,
    y: cy + x * sin + y * cos,
  }));
}

/** Separating Axis Theorem for two convex quads. */
export function checkOBBCollision(cornersA: Vec2[], cornersB: Vec2[]): boolean {
  const polygons = [cornersA, cornersB];
  for (let i = 0; i < polygons.length; i += 1) {
    const polygon = polygons[i] as Vec2[];
    for (let i1 = 0; i1 < polygon.length; i1 += 1) {
      const i2 = (i1 + 1) % polygon.length;
      const p1 = polygon[i1] as Vec2;
      const p2 = polygon[i2] as Vec2;
      const normalX = p2.y - p1.y;
      const normalY = p1.x - p2.x;

      let minA = Infinity;
      let maxA = -Infinity;
      for (const p of cornersA) {
        const projected = normalX * p.x + normalY * p.y;
        if (projected < minA) minA = projected;
        if (projected > maxA) maxA = projected;
      }

      let minB = Infinity;
      let maxB = -Infinity;
      for (const p of cornersB) {
        const projected = normalX * p.x + normalY * p.y;
        if (projected < minB) minB = projected;
        if (projected > maxB) maxB = projected;
      }

      if (maxA < minB || maxB < minA) return false;
    }
  }
  return true;
}

/**
 * Minimum Translation Vector that separates `cornersA` (the car) from
 * `cornersB`, or null when they are disjoint. `depth` is the overlap along the
 * least-penetrating SAT axis; `(nx, ny)` is that axis as a UNIT vector pointing
 * FROM B TOWARD A (the direction A must travel to get out). Used for the
 * slide/de-penetration collision response.
 */
export function getOBBMTV(cornersA: Vec2[], cornersB: Vec2[]): { nx: number; ny: number; depth: number } | null {
  let ax = 0;
  let ay = 0;
  let best = Infinity;
  const cax = (cornersA[0]!.x + cornersA[2]!.x) / 2;
  const cay = (cornersA[0]!.y + cornersA[2]!.y) / 2;
  const cbx = (cornersB[0]!.x + cornersB[2]!.x) / 2;
  const cby = (cornersB[0]!.y + cornersB[2]!.y) / 2;

  for (const polygon of [cornersA, cornersB]) {
    for (let i = 0; i < polygon.length; i += 1) {
      const p1 = polygon[i] as Vec2;
      const p2 = polygon[(i + 1) % polygon.length] as Vec2;
      const normalX = p2.y - p1.y;
      const normalY = p1.x - p2.x;
      const length = Math.hypot(normalX, normalY);
      if (length === 0) continue;
      let ux = normalX / length;
      let uy = normalY / length;
      let minA = Infinity;
      let maxA = -Infinity;
      let minB = Infinity;
      let maxB = -Infinity;
      for (const p of cornersA) {
        const t = ux * p.x + uy * p.y;
        if (t < minA) minA = t;
        if (t > maxA) maxA = t;
      }
      for (const p of cornersB) {
        const t = ux * p.x + uy * p.y;
        if (t < minB) minB = t;
        if (t > maxB) maxB = t;
      }
      const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
      if (overlap <= 0) return null;
      if (overlap < best) {
        // Orient the axis from B toward A (the escaping direction).
        if (ux * (cax - cbx) + uy * (cay - cby) < 0) {
          ux = -ux;
          uy = -uy;
        }
        best = overlap;
        ax = ux;
        ay = uy;
      }
    }
  }
  return best === Infinity ? null : { nx: ax, ny: ay, depth: best };
}

/**
 * SAT overlap (MTV) depth of two convex quads along the least-penetrating axis.
 * Returns 0 when they are separated or merely touching. Used by the debug
 * freeze overlay to show HOW DEEP a collision really is (ghost hits show ~0).
 */
export function getOBBOverlapDepth(cornersA: Vec2[], cornersB: Vec2[]): number {
  const mtv = getOBBMTV(cornersA, cornersB);
  return mtv === null ? 0 : mtv.depth;
}

/** Circle vs oriented box (circle in box-local space, clamped closest point). */
export function checkCircleOBBCollision(
  circle: { x: number; y: number; r: number },
  cx: number,
  cy: number,
  w: number,
  h: number,
  angle: number,
): boolean {
  return circleOBBPenetration(circle, cx, cy, w, h, angle) > 0;
}

/**
 * Circle-vs-OBB overlap depth (0 when merely touching or separated). Used by
 * the zero-tolerance rule: any positive depth above the noise epsilon crashes.
 */
export function circleOBBPenetration(
  circle: { x: number; y: number; r: number },
  cx: number,
  cy: number,
  w: number,
  h: number,
  angle: number,
): number {
  const dx = circle.x - cx;
  const dy = circle.y - cy;
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const localX = dx * cos - dy * sin;
  const localY = dx * sin + dy * cos;

  const closestX = Math.max(-w / 2, Math.min(w / 2, localX));
  const closestY = Math.max(-h / 2, Math.min(h / 2, localY));

  const dist = Math.hypot(localX - closestX, localY - closestY);
  return circle.r - dist;
}
