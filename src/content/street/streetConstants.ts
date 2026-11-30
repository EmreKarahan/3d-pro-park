/**
 * Shared constants + coordinate conversion for the street/road map system.
 *
 * The reference architecture is 2D: the world is 1200 x 650 "2D units" with
 * the y axis pointing DOWN (screen space). Everything (walls, cars, cones,
 * target) is authored in that space and converted only at render/collision
 * time, so there is exactly one source of truth.
 *
 * `SCALE_3D = 0.1` is the reference factor: `to3DX`/`to3DZ` map 2D units to
 * world units, and the 78-unit reference car becomes 7.8 units long.
 */

/** Reference 2D -> 3D factor (kept faithful to the ported scenery code). */
export const SCALE_3D = 0.1;

/** 2D world bounds (reference: 1200 x 650, origin top-left). */
export const WORLD_2D_WIDTH = 1200;
export const WORLD_2D_HEIGHT = 650;

export const WORLD_2D_CX = WORLD_2D_WIDTH / 2;
export const WORLD_2D_CY = WORLD_2D_HEIGHT / 2;

/** 2D -> 3D (reference scale). Used by the scenery builder and gameplay. */
export function to3DX(x: number): number {
  return (x - WORLD_2D_CX) * SCALE_3D;
}

export function to3DZ(y: number): number {
  return (y - WORLD_2D_CY) * SCALE_3D;
}

/** 2D object yaw for meshes authored with +X forward (2D angle 0 = +X). */
export function to3DAngle(angle2d: number): number {
  return -angle2d;
}

/** Reference car body (2D units). The GLB models are scale-normalised to
 *  exactly this footprint in `RoadCarFactory` (single source of truth). */
export const CAR_2D_LENGTH = 78;
export const CAR_2D_WIDTH = 38;
/** Collision body: visible footprint MINUS 2 units of margin on every side,
 *  so the player box always stays strictly inside the painted body. */
export const CAR_2D_COLLISION_LENGTH = CAR_2D_LENGTH - 4; // 74
export const CAR_2D_COLLISION_WIDTH = CAR_2D_WIDTH - 4; // 34
/**
 * A contact whose SAT penetration is below this depth is a GRAZE ("sürtme"),
 * not a crash. Proof (Level 37 robot, all 6 models, debug-freeze): the normal
 * reverse-park line touches the slot neighbour corner-to-corner with a
 * penetration of only 0.01-0.17 units (~1-2 cm) while the visible cars still
 * show a clear gap.
 */
export const COLLISION_GRAZE_DEPTH = 1.5;
/**
 * Crash threshold on the CLOSING speed (2D units per fixed step): the part of
 * the car's velocity that points INTO the contacted surface, i.e.
 * `-(v . MTV normal)`.
 *
 * Why closing speed and not absolute speed: the old rule required
 * `|speed| >= 1.0`, but reverse caps at 0.95, so reversing into anything could
 * never fail the level. Closing speed measures how hard the car actually hits.
 *
 * Value chosen from measured data (planner solutions of all 50 levels, walls +
 * parked cars, contacts resampled every 0.2 units): legit contacts have a
 * closing fraction p50=0.003, p90=0.064, p99=0.097, max=0.508 of the travel
 * direction, all at shallow penetration (p99 0.30, max 0.31 units). Converted
 * to game speed that is at most 0.79 units/step even when a mapped path is
 * driven at FULL forward speed, and 0.48 in reverse. The threshold is set at
 * 0.62 (40% of max forward 1.55), which is:
 *   - above the legit p99 (0.15) and above the worst legit graze at half
 *     throttle (0.39), so parking/leaning never fails;
 *   - 65% of max reverse (0.95) and 40% of max forward, so a committed ram in
 *     EITHER direction fails. One constant serves both directions (verified).
 */
export const CRASH_CLOSING_SPEED = 0.62;
/**
 * Speed-independent crash: an overlap this deep (2D units, more than half the
 * car's width) is a real impact no matter how slowly it was reached. 4 units is
 * ~10% of the car length; the de-penetration cap (0.5/frame) means a resting
 * car can never drift into it, so wedged/leaning contact stays legal.
 */
export const HARD_PENETRATION_DEPTH = 4;
/**
 * Continuous-scrape crash: after this many seconds of uninterrupted, MOVING
 * contact with the SAME collider while still pressing into it, the run fails
 * (prevents "lean on the wall and grind through"). A resting/wedged car does
 * not move, so its timer never advances (Level 41 wedge escape stays legal).
 */
export const SCRAPE_CRASH_SECONDS = 1.2;
/**
 * Minimum per-frame displacement for contact to count as "scraping" rather
 * than "resting". Below this the scrape timer resets.
 */
export const SCRAPE_MIN_MOVE = 0.02;
/**
 * Legacy alias kept for the parked-touch tests: the fastest speed a
 * NON-crashing touch may carry (reverse max 0.95 sits under it).
 */
export const CAR_2D_TOUCH_IMPACT_SPEED = 1.0;
/**
 * Soft de-penetration applied once per frame while resting in contact: the
 * car is pushed out along the summed MTVs, at most this many 2D units per
 * frame. Keeps resting contact jitter-free and guarantees the car can never
 * remain buried in a collider.
 */
export const DEPENETRATION_CAP = 0.5;
/**
 * Stuck safety net: if the car is in contact, has throttle/reverse held and
 * has not moved for this many seconds, a larger one-off escape push is
 * applied and the player gets a hint toast. (The slide + de-penetration
 * response should make this practically unreachable; it is only a net.)
 */
export const STUCK_TIMEOUT_SECONDS = 1.5;
/** Cone radius used when the level data omits `r`. */
export const CONE_2D_RADIUS = 10;

/** Car colour used for the player vehicle (all other cars use level colours). */
export const PLAYER_COLORS = ['#2563eb'] as const;
