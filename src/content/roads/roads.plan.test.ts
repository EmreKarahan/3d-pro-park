import { describe, expect, it } from 'vitest';
import { LEVELS } from '../street/levelsData';
import { roadLevelAt } from './levels';
import type { RoadLevel } from './levels';
import { planPath } from './planner';

/**
 * Reference solvability planner, ported from `tools/plan.js`.
 *
 * The planner itself lives in `planner.ts` so the ghost-collision detector and
 * this suite share ONE implementation (and therefore one collision rule).
 *
 * Movers are ignored, exactly like the reference planner (they are transient).
 */

const raw = LEVELS as unknown as RoadLevel[];

describe('road levels (reference plan.js)', () => {
  it(
    'every level is reachable with the visible-body box',
    { timeout: 300_000 },
    () => {
      const failures: string[] = [];
      raw.forEach((_source, index) => {
        const level = roadLevelAt(index);
        // Plan with a 1-unit safety margin so the returned solution is not a
        // hairline graze that zero tolerance would turn into a crash.
        if (!planPath(level, 1)) failures.push(`#${index + 1} ${level.nameKey}`);
      });
      expect(failures).toEqual([]);
    },
  );
});
