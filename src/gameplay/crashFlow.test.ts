import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { RoadGameplay } from './RoadGameplay';
import type { RoadLevel } from '../content/roads/levels';
import {
  collisionTag,
  crashMessageKeyForTag,
  CRASH_RESTART_DELAY_SECONDS,
} from './collisionRules';
import type { GameInputState } from '../input/types';
import { de } from '../i18n/locales/de';
import { en } from '../i18n/locales/en';
import { es } from '../i18n/locales/es';
import { fr } from '../i18n/locales/fr';
import { tr } from '../i18n/locales/tr';

/**
 * SECTION E (physics layer) of the collision verification task: the crash
 * flow itself.
 *
 *  - a crash fires EXACTLY once (no double restart),
 *  - the car stops instantly (speed zeroed) and the pose freezes (no
 *    "leaning freeze" — the level ends at the contact step),
 *  - the public tag -> i18n key mapping covers every collider kind,
 *  - every language (EN/TR/DE/ES/FR) has all four crash messages,
 *  - the restart delay stays below the banner lifetime so the message can
 *    never survive into the fresh run (the browser part of section E lives
 *    in tools/crash-flow.cjs).
 */

function mesh(): THREE.Object3D {
  return {
    position: { set() {} },
    rotation: { y: 0 },
    userData: {} as Record<string, unknown>,
  } as unknown as THREE.Object3D;
}

function input(partial: Partial<GameInputState> = {}): GameInputState {
  return { throttle: 0, brake: 0, steer: 0, reverse: false, horn: false, gear: 'D', ...partial };
}

function wallArena(): RoadLevel {
  return {
    nameKey: 'level.1.name',
    parTime: 60,
    start: { x: 500, y: 300, angle: 0 },
    target: { x: 1100, y: 80, angle: 0, w: 60, h: 40, tolD: 5, tolA: 0.1 },
    walls: [
      { x: 0, y: 0, w: 1200, h: 30 },
      { x: 0, y: 620, w: 1200, h: 30 },
      { x: 760, y: 100, w: 30, h: 400 },
    ],
    parkedCars: [],
    cones: [],
    movers: [],
  };
}

describe('crash flow (section E, physics layer)', () => {
  it('a crash fires exactly once and freezes the run immediately', () => {
    const events: Array<{ kind: string; x: number; speed: number }> = [];
    const gameplay = new RoadGameplay({
      level: wallArena(),
      carMesh: mesh(),
      moverMeshes: [],
      movers: [],
      onCollision: (kind) => {
        events.push({ kind, x: gameplay.state.x, speed: gameplay.state.speed });
      },
      onComplete: () => {},
    });
    const st = gameplay.state;
    for (let i = 0; i < 32; i += 1) gameplay.update(1 / 60, input());
    for (let i = 0; i < 400 && !gameplay.isFailed; i += 1) {
      st.speed = 1.55 + 0.022;
      gameplay.update(1 / 60, input({ gear: 'D', throttle: 1 }));
    }
    expect(gameplay.isFailed).toBe(true);
    expect(events).toHaveLength(1);
    expect(events[0]!.kind).toBe('wall');
    // The speed is zeroed the moment the crash fires.
    expect(events[0]!.speed).toBe(0);

    // After the crash the simulation is dead: full throttle must not move
    // the car a hair (no slide, no scrape, no freeze-then-slide). The input
    // manager alone drives the pedals here — a failed run ignores them.
    const pose = { x: st.x, y: st.y, angle: st.angle, speed: st.speed };
    for (let i = 0; i < 300; i += 1) {
      gameplay.update(1 / 60, input({ gear: 'D', throttle: 1 }));
    }
    expect(gameplay.isFailed).toBe(true);
    expect(events).toHaveLength(1); // still exactly one crash
    expect(Math.hypot(st.x - pose.x, st.y - pose.y)).toBeLessThan(0.01);
    expect(st.angle).toBe(pose.angle);
    expect(st.speed).toBe(pose.speed); // still the zeroed value
  });

  it('every collider kind maps to the right public tag and message key', () => {
    expect(collisionTag('wall')).toBe('barrier');
    expect(collisionTag('cone')).toBe('cone');
    expect(collisionTag('parked')).toBe('vehicle');
    expect(collisionTag('mover')).toBe('vehicle');
    expect(crashMessageKeyForTag('barrier')).toBe('crash.wall');
    expect(crashMessageKeyForTag('cone')).toBe('crash.cone');
    expect(crashMessageKeyForTag('vehicle')).toBe('crash.vehicle');
    expect(crashMessageKeyForTag(null)).toBe('crash.generic');
    expect(crashMessageKeyForTag('something-else')).toBe('crash.generic');
  });

  it('every language has all four crash messages', () => {
    const locales: Record<string, unknown> = { en, tr, de, es, fr };
    for (const [code, dict] of Object.entries(locales)) {
      const crash = (dict as { crash?: Record<string, unknown> }).crash;
      expect(crash, `${code} crash section`).toBeDefined();
      for (const key of ['generic', 'wall', 'cone', 'vehicle']) {
        const text = crash?.[key];
        expect(typeof text, `${code} crash.${key}`).toBe('string');
        expect((text as string).length, `${code} crash.${key} non-empty`).toBeGreaterThan(2);
      }
    }
  });

  it('the restart delay is comfortably below the banner lifetime', () => {
    // main.ts: CRASH_WARNING_MS = 900. The queued restart (0.6 s) must fire
    // while the banner is still up so the level:loaded handler clears it.
    expect(CRASH_RESTART_DELAY_SECONDS).toBeLessThan(0.9);
    expect(CRASH_RESTART_DELAY_SECONDS).toBeGreaterThan(0.1);
  });
});
