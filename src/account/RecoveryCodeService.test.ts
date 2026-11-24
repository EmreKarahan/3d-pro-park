import { describe, expect, it } from 'vitest';
import { RecoveryCodeService } from './RecoveryCodeService';
import type { PlayerProfile } from './types';
import type { ProfileProgress } from '../progression/ProgressRepository';

const PROFILE: PlayerProfile = {
  profileId: 'p-recovery-1',
  displayName: 'Emre',
  createdAt: '2026-11-24T10:00:00.000Z',
  updatedAt: '2026-11-24T10:00:00.000Z',
  accountType: 'guest',
  cloudLinked: false,
  avatar: { presetId: 'default', color: '#ff6b35' },
};

const PROGRESS: ProfileProgress = {
  profileId: 'p-recovery-1',
  levels: {
    'city-01': {
      levelId: 'city-01',
      stars: 3,
      bestTime: 40,
      bestCollisions: 0,
      attempts: 2,
      completedAt: '2026-11-24T10:05:00.000Z',
      updatedAt: '2026-11-24T10:05:00.000Z',
    },
    'city-02': {
      levelId: 'city-02',
      stars: 1,
      bestTime: 100,
      bestCollisions: 4,
      attempts: 1,
      completedAt: '2026-11-24T10:10:00.000Z',
      updatedAt: '2026-11-24T10:10:00.000Z',
    },
  },
  totalStars: 4,
  updatedAt: '2026-11-24T10:10:00.000Z',
};

describe('RecoveryCodeService', () => {
  const service = new RecoveryCodeService();

  it('round-trips profile and progress through encode -> decode', () => {
    const code = service.encodeProfile(PROFILE, PROGRESS);
    expect(typeof code).toBe('string');
    expect(code.startsWith('PARK1.')).toBe(true);

    const snapshot = service.decode(code);

    expect(snapshot).not.toBeNull();
    expect(snapshot?.version).toBe(1);
    expect(snapshot?.profile).toEqual(PROFILE);
    expect(snapshot?.progress).toEqual(PROGRESS);
    expect(snapshot?.progress?.totalStars).toBe(4);
  });

  it('keeps working without progress attached', () => {
    const code = service.encodeProfile(PROFILE, null);
    const snapshot = service.decode(code);

    expect(snapshot?.profile).toEqual(PROFILE);
    expect(snapshot?.progress).toBeNull();
  });

  it('returns null (and never throws) for broken or incomplete codes', () => {
    const valid = service.encodeProfile(PROFILE, PROGRESS);
    const parts = valid.split('.');

    const brokenCodes = [
      '',
      'garbage',
      'PARK1',
      'PARK1.only-two-parts',
      'PARK1..deadbeef',
      `PARK9.${parts[1]}.${parts[2]}`,
      'PARK1.not-base64!!.deadbeef',
      'PARK1.e30.deadbeef', // payload "{}" with a wrong checksum
    ];

    for (const broken of brokenCodes) {
      expect(() => service.decode(broken)).not.toThrow();
      expect(service.decode(broken)).toBeNull();
    }
  });

  it('rejects a code whose checksum does not match the payload', () => {
    const code = service.encodeProfile(PROFILE, PROGRESS);
    const lastChar = code.slice(-1);
    const tampered = code.slice(0, -1) + (lastChar === '0' ? '1' : '0');

    expect(tampered).not.toBe(code);
    expect(service.decode(tampered)).toBeNull();
  });

  it('exposes a decodable payload whose JSON contains the profile', () => {
    const code = service.encodeProfile(PROFILE, PROGRESS);
    const parts = code.split('.');

    expect(parts).toHaveLength(3);
    const payload = parts[1]!;
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
    const parsed = JSON.parse(json) as { profile: { displayName: string } };

    expect(parsed.profile.displayName).toBe('Emre');
  });
});
