import { describe, expect, it } from 'vitest';
import { LEVELS } from '../street/levelsData';
import { getCorners, checkOBBCollision, checkCircleOBBCollision } from './geometry2d';
import {
  CAR_COLLIDER_LENGTH,
  CAR_COLLIDER_WIDTH,
  roadLevelAt,
} from './levels';
import type { RoadLevel } from './levels';

/**
 * Reference validation ported from `tools/val.js` + `tools/idle.js`:
 * - spawn and target must not overlap anything,
 * - target lateral/longitudinal slack must be >= tolD,
 * - a parked (idle) player must survive 15 s of moving traffic.
 */

const raw = LEVELS as unknown as RoadLevel[];

function hit(level: RoadLevel, cx: number, cy: number, angle: number): string | null {
  const corners = getCorners(cx, cy, CAR_COLLIDER_LENGTH, CAR_COLLIDER_WIDTH, angle);
  for (const w of level.walls) {
    if (checkOBBCollision(corners, getCorners(w.x + w.w / 2, w.y + w.h / 2, w.w, w.h, 0))) {
      return 'wall';
    }
  }
  for (const p of level.parkedCars) {
    if (checkOBBCollision(corners, getCorners(p.x, p.y, p.w - 2, p.h - 2, p.angle))) {
      return 'parked';
    }
  }
  for (const m of level.movers) {
    if (checkOBBCollision(corners, getCorners(m.x, m.y, m.w - 2, m.h - 2, m.angle))) {
      return 'mover';
    }
  }
  for (const c of level.cones) {
    if (
      checkCircleOBBCollision(
        { x: c.x, y: c.y, r: c.r ?? 10 },
        cx,
        cy,
        CAR_COLLIDER_LENGTH,
        CAR_COLLIDER_WIDTH,
        angle,
      )
    ) {
      return 'cone';
    }
  }
  return null;
}

describe('road levels (reference val.js)', () => {
  it('ships the 50 validated levels', () => {
    expect(raw.length).toBe(50);
  });

  it('spawn and target are clear with enough slack', () => {
    const failures: string[] = [];
    raw.forEach((_source, index) => {
      const level = roadLevelAt(index);
      const startHit = hit(level, level.start.x, level.start.y, level.start.angle);
      const targetHit = hit(level, level.target.x, level.target.y, level.target.angle);
      if (startHit) failures.push(`#${index + 1} start hits ${startHit}`);
      if (targetHit) failures.push(`#${index + 1} target hits ${targetHit}`);

      const t = level.target;
      let lat = 0;
      for (let offset = 0; offset < 40; offset += 1) {
        const nx = -Math.sin(t.angle) * offset;
        const ny = Math.cos(t.angle) * offset;
        if (
          hit(level, t.x + nx, t.y + ny, t.angle) ||
          hit(level, t.x - nx, t.y - ny, t.angle)
        ) {
          break;
        }
        lat = offset;
      }
      let lon = 0;
      for (let offset = 0; offset < 60; offset += 1) {
        const nx = Math.cos(t.angle) * offset;
        const ny = Math.sin(t.angle) * offset;
        if (
          hit(level, t.x + nx, t.y + ny, t.angle) ||
          hit(level, t.x - nx, t.y - ny, t.angle)
        ) {
          break;
        }
        lon = offset;
      }
      if (lat < t.tolD) failures.push(`#${index + 1} latSlack ${lat} < tolD ${t.tolD}`);
      if (lon < t.tolD) failures.push(`#${index + 1} lonSlack ${lon} < tolD ${t.tolD}`);
    });
    expect(failures).toEqual([]);
  });

  it('an idle player is never hit by moving traffic within 15 s', () => {
    const crashes: string[] = [];
    raw.forEach((_source, index) => {
      const level = roadLevelAt(index);
      if (level.movers.length === 0) return;
      const movers = level.movers.map((mover) => ({ ...mover }));
      const start = level.start;
      const corners = getCorners(
        start.x,
        start.y,
        CAR_COLLIDER_LENGTH,
        CAR_COLLIDER_WIDTH,
        start.angle,
      );
      for (let frame = 0; frame < 900; frame += 1) {
        for (const mover of movers) {
          mover.x += mover.vx;
          mover.y += mover.vy;
          if (mover.x <= mover.minX || mover.x >= mover.maxX) mover.vx *= -1;
          if (mover.y <= mover.minY || mover.y >= mover.maxY) mover.vy *= -1;
          const moverCorners = getCorners(
            mover.x,
            mover.y,
            mover.w - 2,
            mover.h - 2,
            Math.atan2(mover.vy, mover.vx),
          );
          if (checkOBBCollision(corners, moverCorners)) {
            crashes.push(`#${index + 1} at frame ${frame}`);
            return;
          }
        }
      }
    });
    expect(crashes).toEqual([]);
  });
});
