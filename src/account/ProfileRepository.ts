import type { StorageProvider } from '../storage/StorageProvider';
import {
  STORAGE_KEYS,
  profileKeyFor,
} from '../storage/STORAGE_KEYS';
import type { PlayerProfile } from './types';
import { isPlayerProfile } from './types';

/**
 * Persists player profiles as individual records plus an id index.
 *
 * Layout:
 * - `profile-index`        -> JSON string[] of profile ids
 * - `profile:<profileId>`  -> PlayerProfile JSON
 * - `active-profile`       -> active profile id
 *
 * Every read tolerates missing keys, corrupt JSON and stale ids: the
 * repository degrades to "no profile" instead of crashing. Writes propagate
 * storage errors to the caller.
 */
export class ProfileRepository {
  private readonly provider: StorageProvider;

  constructor(provider: StorageProvider) {
    this.provider = provider;
  }

  /** Loads every valid, indexed profile. Invalid or missing records are skipped. */
  async list(): Promise<PlayerProfile[]> {
    const ids = await this.readIndex();
    const profiles: PlayerProfile[] = [];
    for (const id of ids) {
      const profile = await this.getById(id);
      if (profile) profiles.push(profile);
    }
    return profiles;
  }

  /** Loads a single profile by id, or `null` when absent/corrupt. */
  async getById(profileId: string): Promise<PlayerProfile | null> {
    if (!profileId) return null;
    try {
      const raw = await this.provider.getItem(profileKeyFor(profileId));
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      return isPlayerProfile(parsed) ? parsed : null;
    } catch (error) {
      console.warn('[profile] getById failed', { profileId, error });
      return null;
    }
  }

  /** Inserts or updates a profile and keeps the index in sync. */
  async save(profile: PlayerProfile): Promise<PlayerProfile> {
    await this.provider.setItem(profileKeyFor(profile.profileId), JSON.stringify(profile));

    const ids = await this.readIndex();
    if (!ids.includes(profile.profileId)) {
      ids.push(profile.profileId);
      await this.writeIndex(ids);
    }
    return profile;
  }

  /** Returns the active profile, or `null` when none is active (e.g. logged out). */
  async getActive(): Promise<PlayerProfile | null> {
    try {
      const activeId = await this.provider.getItem(STORAGE_KEYS.ACTIVE_PROFILE_ID);
      if (!activeId) return null;
      return await this.getById(activeId);
    } catch (error) {
      console.warn('[profile] getActive failed', error);
      return null;
    }
  }

  /** Marks `profileId` active. Returns false when the profile does not exist. */
  async setActive(profileId: string): Promise<boolean> {
    const profile = await this.getById(profileId);
    if (!profile) return false;
    await this.provider.setItem(STORAGE_KEYS.ACTIVE_PROFILE_ID, profileId);
    return true;
  }

  /** Removes the active-profile pointer only (profile data is preserved). */
  async clearActive(): Promise<void> {
    try {
      await this.provider.removeItem(STORAGE_KEYS.ACTIVE_PROFILE_ID);
    } catch (error) {
      console.warn('[profile] clearActive failed', error);
    }
  }

  private async readIndex(): Promise<string[]> {
    try {
      const raw = await this.provider.getItem(STORAGE_KEYS.PROFILE_INDEX);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
        }
        return [];
      }
    } catch (error) {
      console.warn('[profile] index unreadable, rebuilding', error);
    }
    return this.migrateLegacyProfile();
  }

  /**
   * Phase-1 storage had a single `PROFILE` key. Adopt it once so early
   * builds do not lose their profile.
   */
  private async migrateLegacyProfile(): Promise<string[]> {
    try {
      const raw = await this.provider.getItem(STORAGE_KEYS.PROFILE);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!isPlayerProfile(parsed)) return [];
      await this.provider.setItem(profileKeyFor(parsed.profileId), JSON.stringify(parsed));
      await this.writeIndex([parsed.profileId]);
      await this.provider.setItem(STORAGE_KEYS.ACTIVE_PROFILE_ID, parsed.profileId);
      return [parsed.profileId];
    } catch (error) {
      console.warn('[profile] legacy migration failed', error);
      return [];
    }
  }

  private async writeIndex(ids: string[]): Promise<void> {
    await this.provider.setItem(STORAGE_KEYS.PROFILE_INDEX, JSON.stringify(ids));
  }
}
