/**
 * THE single source of truth for the collision rule.
 *
 * Rule: ANY contact between the player's visible body and any solid object
 * (outer wall/fence, barrier, parked car, moving car, cone) is a crash —
 * in every gear, at every speed, at every angle. There are no speed, depth,
 * scrape-time or cooldown thresholds.
 *
 * `CONTACT_EPSILON` only filters floating-point noise (a mathematically
 * touching pair, depth ~1e-12), never a real visible touch. It is far below
 * one screen pixel at the game's 0.1 world-units-per-2D-unit scale.
 */

/** SAT overlap depth above this is a real contact (noise floor only). */
export const CONTACT_EPSILON = 0.05;

/** Fixed steps after (re)spawn during which contacts are ignored. */
export const GRACE_STEPS = 30;

/**
 * How long the crash message stays before the level restarts (seconds).
 * Must stay comfortably below the UI banner lifetime so the old message can
 * never survive into the fresh run.
 */
export const CRASH_RESTART_DELAY_SECONDS = 0.6;

export type CollisionKind = 'wall' | 'parked' | 'mover' | 'cone';

/** Single mapping from gameplay collider kind to the public event tag. */
export function collisionTag(kind: CollisionKind): 'barrier' | 'cone' | 'vehicle' {
  if (kind === 'wall') return 'barrier';
  if (kind === 'cone') return 'cone';
  return 'vehicle';
}

/** Single mapping from public tag to the i18n message key (no copy here). */
export function crashMessageKeyForTag(tag: string | null | undefined): string {
  if (tag === 'barrier') return 'crash.wall';
  if (tag === 'cone') return 'crash.cone';
  if (tag === 'vehicle') return 'crash.vehicle';
  return 'crash.generic';
}

/** True when an SAT overlap depth is a real (visible) contact. */
export function isContactDepth(depth: number): boolean {
  return depth > CONTACT_EPSILON;
}
