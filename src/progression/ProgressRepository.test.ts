import { describe, expect, it } from 'vitest';
import { ProgressRepository } from './ProgressRepository';
import { InMemoryStorageProvider } from '../test/InMemoryStorageProvider';
import { progressKeyFor } from '../storage/STORAGE_KEYS';

const PROFILE_ID = 'p-progress-1';

function repository(storage = new InMemoryStorageProvider()): ProgressRepository {
  return new ProgressRepository(storage, {
    now: () => new Date('2026-11-24T10:00:00.000Z'),
  });
}

describe('ProgressRepository.completeLevel', () => {
  it('adds a new level with the calculated stars', async () => {
    const progress = repository();

    const result = await progress.completeLevel(PROFILE_ID, 'city-01', {
      timeSeconds: 55,
      collisions: 0,
    });

    const level = result.levels['city-01'];
    expect(level).toBeDefined();
    expect(level?.stars).toBe(2); // 55s -> 2 time-stars, no collisions
    expect(level?.bestTime).toBe(55);
    expect(level?.attempts).toBe(1);
    expect(result.totalStars).toBe(2);
  });

  it('keeps the maximum star count when a repeat run is worse', async () => {
    const progress = repository();

    await progress.completeLevel(PROFILE_ID, 'city-01', { timeSeconds: 40, collisions: 0 });
    const result = await progress.completeLevel(PROFILE_ID, 'city-01', {
      timeSeconds: 120,
      collisions: 3,
    });

    expect(result.levels['city-01']?.stars).toBe(3);
    expect(result.levels['city-01']?.attempts).toBe(2);
    expect(result.totalStars).toBe(3);
  });

  it('keeps the minimum best time when a repeat run is better on time but worse on stars', async () => {
    const progress = repository();

    await progress.completeLevel(PROFILE_ID, 'city-01', { timeSeconds: 55, collisions: 0 });
    const result = await progress.completeLevel(PROFILE_ID, 'city-01', {
      timeSeconds: 30,
      collisions: 4,
    });

    expect(result.levels['city-01']?.bestTime).toBe(30);
    expect(result.levels['city-01']?.stars).toBe(2); // max(2, 1) -> 2
  });

  it('recalculates totalStars as the sum across every level', async () => {
    const progress = repository();

    await progress.completeLevel(PROFILE_ID, 'city-01', { timeSeconds: 40, collisions: 0 }); // 3
    await progress.completeLevel(PROFILE_ID, 'city-02', { timeSeconds: 55, collisions: 0 }); // 2
    const result = await progress.completeLevel(PROFILE_ID, 'city-03', {
      timeSeconds: 200,
      collisions: 0,
    }); // floor 1

    expect(result.levels['city-01']?.stars).toBe(3);
    expect(result.levels['city-02']?.stars).toBe(2);
    expect(result.levels['city-03']?.stars).toBe(1);
    expect(result.totalStars).toBe(6);
  });

  it('persists progress and ignores a stored totalStars that disagrees with the levels', async () => {
    const storage = new InMemoryStorageProvider();
    const progress = repository(storage);

    await progress.completeLevel(PROFILE_ID, 'city-01', { timeSeconds: 40, collisions: 0 });
    await progress.completeLevel(PROFILE_ID, 'city-02', { timeSeconds: 55, collisions: 0 });

    const reread = await repository(storage).get(PROFILE_ID);
    expect(reread.totalStars).toBe(5);

    // Corrupt the stored total: reads must recompute from the levels.
    const key = progressKeyFor(PROFILE_ID);
    const raw = storage.peek(key)!;
    const tampered = { ...(JSON.parse(raw) as object), totalStars: 999 };
    await storage.setItem(key, JSON.stringify(tampered));

    const recomputed = await repository(storage).get(PROFILE_ID);
    expect(recomputed.totalStars).toBe(5);
  });

  it('returns empty progress for an unknown or corrupt record', async () => {
    const storage = new InMemoryStorageProvider({
      [progressKeyFor(PROFILE_ID)]: '{not json',
    });

    const result = await repository(storage).get(PROFILE_ID);

    expect(result.profileId).toBe(PROFILE_ID);
    expect(result.levels).toEqual({});
    expect(result.totalStars).toBe(0);
  });
});
