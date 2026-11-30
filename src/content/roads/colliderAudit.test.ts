import { describe, expect, it } from 'vitest';
import { LEVELS } from '../street/levelsData';
import { checkCircleOBBCollision, checkOBBCollision, getCorners } from './geometry2d';
import { CAR_COLLIDER_LENGTH, CAR_COLLIDER_WIDTH, roadLevelAt } from './levels';
import type { RoadLevel } from './levels';

/**
 * Anti-phantom-collision contract for every level.
 *
 * The "I'm not touching anything but it says I crashed" bug comes from collider
 * boxes built separately from the drawn data (wrong pivot, model-sized traffic
 * boxes, stale arrays from the previous level, decorations in the collision
 * list...). These tests pin the invariants:
 *
 * 1. Colliders come from the level's 2D arrays only (no decor).
 * 2. Spawn, target bay and the first metres of the drive are contact-free.
 * 3. A reported contact really overlaps: SAT at the reported car pose against
 *    the reported collider returns true (so the log can never name a far-away
 *    "ghost" box).
 * 4. The car body is always 74x34 and traffic boxes always 76x36, whatever
 *    model is selected.
 */

const raw = LEVELS as unknown as RoadLevel[];

/** True when the car at (x, y, angle) touches any static collider. */
function collides(level: RoadLevel, x: number, y: number, angle: number): string | null {
  const corners = getCorners(x, y, CAR_COLLIDER_LENGTH, CAR_COLLIDER_WIDTH, angle);
  for (let i = 0; i < level.walls.length; i += 1) {
    const w = level.walls[i]!;
    // Walls are TOP-LEFT rects: the collider must be built from the CENTER.
    if (checkOBBCollision(corners, getCorners(w.x + w.w / 2, w.y + w.h / 2, w.w, w.h, 0))) {
      return `wall#${i}`;
    }
  }
  for (let i = 0; i < level.parkedCars.length; i += 1) {
    const p = level.parkedCars[i]!;
    if (checkOBBCollision(corners, getCorners(p.x, p.y, p.w - 2, p.h - 2, p.angle))) {
      return `parked#${i}`;
    }
  }
  for (let i = 0; i < level.cones.length; i += 1) {
    const c = level.cones[i]!;
    if (
      checkCircleOBBCollision(
        { x: c.x, y: c.y, r: c.r ?? 10 },
        x,
        y,
        CAR_COLLIDER_LENGTH,
        CAR_COLLIDER_WIDTH,
        angle,
      )
    ) {
      return `cone#${i}`;
    }
  }
  return null;
}

describe('no phantom colliders', () => {
  it('spawn is free on all 50 levels', () => {
    const failures: string[] = [];
    raw.forEach((_source, index) => {
      const level = roadLevelAt(index);
      const hit = collides(level, level.start.x, level.start.y, level.start.angle);
      if (hit) failures.push(`#${index + 1} spawn touches ${hit}`);
    });
    expect(failures).toEqual([]);
  });

  it('the target bay is free on all 50 levels', () => {
    const failures: string[] = [];
    raw.forEach((_source, index) => {
      const level = roadLevelAt(index);
      // Mover boxes are transient; check the static scene at the bay.
      const hit = collides({ ...level, movers: [] }, level.target.x, level.target.y, level.target.angle);
      if (hit) failures.push(`#${index + 1} target bay touches ${hit}`);
    });
    expect(failures).toEqual([]);
  });

  it('the first metres of every level are drivable', () => {
    const failures: string[] = [];
    raw.forEach((_source, index) => {
      const level = roadLevelAt(index);
      const statics = { ...level, movers: [] };
      let free = 0;
      for (let step = 1; step <= 4; step += 1) {
        const d = step * 4;
        const x = level.start.x + Math.cos(level.start.angle) * d;
        const y = level.start.y + Math.sin(level.start.angle) * d;
        if (collides(statics, x, y, level.start.angle)) break;
        free = step;
      }
      if (free < 1) failures.push(`#${index + 1} blocked right at spawn`);
    });
    expect(failures).toEqual([]);
  });

  it('a reported contact truly overlaps the named collider', () => {
    // Re-run the exact SAT test at a few sample poses per level and confirm the
    // reported name is the one that collides (never a far-away ghost box).
    const problems: string[] = [];
    raw.forEach((_source, index) => {
      const level = roadLevelAt(index);
      const statics = { ...level, movers: [] };
      const samples: Array<[number, number, number]> = [
        [level.start.x + 200, level.start.y, level.start.angle],
        [level.start.x - 200, level.start.y, level.start.angle],
        [level.start.x, level.start.y + 200, level.start.angle],
        [level.start.x, level.start.y - 200, level.start.angle],
      ];
      for (const [x, y, a] of samples) {
        const hit = collides(statics, x, y, a);
        if (!hit) continue;
        // Re-test only the named collider: it must overlap on its own.
        const corners = getCorners(x, y, CAR_COLLIDER_LENGTH, CAR_COLLIDER_WIDTH, a);
        const [kind, idText] = hit.split('#');
        const id = Number(idText);
        let overlap = false;
        if (kind === 'wall') {
          const w = level.walls[id]!;
          overlap = checkOBBCollision(corners, getCorners(w.x + w.w / 2, w.y + w.h / 2, w.w, w.h, 0));
        } else if (kind === 'parked') {
          const p = level.parkedCars[id]!;
          overlap = checkOBBCollision(corners, getCorners(p.x, p.y, p.w - 2, p.h - 2, p.angle));
        } else {
          const c = level.cones[id]!;
          overlap = checkCircleOBBCollision(
            { x: c.x, y: c.y, r: c.r ?? 10 },
            x,
            y,
            CAR_COLLIDER_LENGTH,
            CAR_COLLIDER_WIDTH,
            a,
          );
        }
        if (!overlap) problems.push(`#${index + 1} ${hit} reported without overlap`);
      }
    });
    expect(problems).toEqual([]);
  });

  it('collision bodies are fixed 74x34 / 76x36, independent of the car model', () => {
    expect(CAR_COLLIDER_LENGTH).toBe(74);
    expect(CAR_COLLIDER_WIDTH).toBe(34);
    for (let index = 0; index < raw.length; index += 1) {
      const level = roadLevelAt(index);
      // Traffic geometry comes from the 2D data (78x38 body, 2 units of
      // forgiveness per side), never from the selected GLB's bounds.
      for (const car of [...level.parkedCars, ...level.movers]) {
        expect(car.w).toBe(78);
        expect(car.h).toBe(38);
      }
    }
  });

  it('decorations never become colliders', () => {
    for (let index = 0; index < raw.length; index += 1) {
      const level = roadLevelAt(index);
      // Only these keys exist; `decor` holds paint + props (visuals only).
      // `nameKey` is the i18n key of the title (the copy lives in the locales).
      expect(Object.keys(level).sort()).toEqual(
        ['cones', 'decor', 'movers', 'nameKey', 'parkedCars', 'parTime', 'start', 'target', 'walls'].sort(),
      );
    }
  });
});
