import type { StorageProvider } from '../storage/StorageProvider';
import { STORAGE_KEYS } from '../storage/STORAGE_KEYS';
import { LocalAccountProvider } from '../account/LocalAccountProvider';
import { ProgressRepository, type ProfileProgress } from './ProgressRepository';
import {
  isLevelUnlocked,
  levelIdFor,
  TOTAL_LEVELS,
  totalStarsEarned,
} from './UnlockManager';
import { roadLevelName } from '../content/roads/levels';

/**
 * Bridges storage + account + progress into the small surface the menu needs:
 * stars per level, unlock state, and the selected vehicle.
 *
 * All state is local/offline. Storage failures degrade to "no progress" rather
 * than crashing the UI.
 */
export interface LevelRecord {
  levelId: string;
  index: number;
  stars: number;
  unlocked: boolean;
  bestTime: number | null;
  /** Visible level name (road levels carry Turkish names). */
  name?: string;
}

export class LocalProgressService {
  private readonly account: LocalAccountProvider;
  private readonly progress: ProgressRepository;
  private readonly storage: StorageProvider;

  private profileId: string | null = null;
  private snapshot: ProfileProgress | null = null;
  private selectedVehicle: string | null = null;
  private selectedColor: string | null = null;

  constructor(
    storage: StorageProvider,
    _options: { starConfigFor?: (levelId: string) => unknown } = {},
  ) {
    this.storage = storage;
    this.account = new LocalAccountProvider(storage);
    this.progress = new ProgressRepository(storage);
  }

  /** Loads (or creates) the guest profile and its progress. */
  async init(): Promise<void> {
    try {
      const profile =
        (await this.account.getCurrentProfile()) ?? (await this.account.createGuestProfile('Driver'));
      this.profileId = profile.profileId;
      this.snapshot = await this.progress.get(profile.profileId);
      this.selectedVehicle = await this.storage.getItem(STORAGE_KEYS.SELECTED_VEHICLE);
      this.selectedColor = await this.storage.getItem(STORAGE_KEYS.VEHICLE_COLOR);
    } catch (error) {
      console.warn('[progress] init failed, starting with empty progress', error);
      this.profileId = null;
      this.snapshot = null;
    }
  }

  get starsByLevel(): Record<string, number> {
    const result: Record<string, number> = {};
    for (const [levelId, level] of Object.entries(this.snapshot?.levels ?? {})) {
      result[levelId] = level.stars;
    }
    return result;
  }

  get totalStars(): number {
    return totalStarsEarned(this.starsByLevel);
  }

  /** Stars for one level (`level_007`). */
  starsFor(levelId: string): number {
    return this.snapshot?.levels[levelId]?.stars ?? 0;
  }

  /** True when `level_001..level_050` index is unlocked. */
  isUnlocked(index: number): boolean {
    return isLevelUnlocked(index, this.starsByLevel);
  }

  /** Full level table for the level-select screen. */
  levels(): LevelRecord[] {
    const stars = this.starsByLevel;
    return Array.from({ length: TOTAL_LEVELS }, (_value, offset) => {
      const index = offset + 1;
      const levelId = levelIdFor(index);
      const record = this.snapshot?.levels[levelId];
      return {
        levelId,
        index,
        stars: record?.stars ?? 0,
        unlocked: isLevelUnlocked(index, stars),
        bestTime: record?.bestTime ?? null,
        name: roadLevelName(index),
      };
    });
  }

  /** Highest unlocked level index (1..50). */
  highestUnlocked(): number {
    let highest = 1;
    for (let index = 2; index <= TOTAL_LEVELS; index += 1) {
      if (!this.isUnlocked(index)) break;
      highest = index;
    }
    return highest;
  }

  /** Persists a completed run and refreshes the snapshot. */
  async recordCompletion(
    levelId: string,
    result: { timeSeconds: number; collisions: number },
  ): Promise<void> {
    if (!this.profileId) return;
    try {
      this.snapshot = await this.progress.completeLevel(this.profileId, levelId, result);
    } catch (error) {
      console.warn('[progress] could not save completion', error);
    }
  }

  /** Selected vehicle id (null = engine default). */
  get vehicleId(): string | null {
    return this.selectedVehicle;
  }

  async setVehicleId(vehicleId: string): Promise<void> {
    this.selectedVehicle = vehicleId;
    try {
      await this.storage.setItem(STORAGE_KEYS.SELECTED_VEHICLE, vehicleId);
    } catch (error) {
      console.warn('[progress] could not persist vehicle selection', error);
    }
  }

  /** Custom paint for the selected car (`#rrggbb`), or null for the default. */
  get vehicleColor(): string | null {
    return this.selectedColor;
  }

  async setVehicleColor(color: string | null): Promise<void> {
    this.selectedColor = color;
    try {
      await this.storage.setItem(STORAGE_KEYS.VEHICLE_COLOR, color ?? '');
    } catch (error) {
      console.warn('[progress] could not persist vehicle colour', error);
    }
  }
}
