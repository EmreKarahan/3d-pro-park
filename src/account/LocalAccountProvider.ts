import type { StorageProvider } from '../storage/StorageProvider';
import type {
  AccountProvider,
  RecoveryExport,
  RecoveryImportResult,
} from './AccountProvider';
import type { PlayerProfile } from './types';
import {
  DEFAULT_AVATAR,
  DISPLAY_NAME_MAX_LENGTH,
  DISPLAY_NAME_MIN_LENGTH,
} from './types';
import { ProfileRepository } from './ProfileRepository';
import { ProgressRepository } from '../progression/ProgressRepository';
import { RecoveryCodeService } from './RecoveryCodeService';

export interface LocalAccountProviderOptions {
  /** Injectable clock for deterministic tests. */
  now?: () => Date;
  /** Injectable id factory for deterministic tests. */
  createId?: () => string;
}

function defaultCreateId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `p-${uuid}`;
  // Fallback for older webviews without crypto.randomUUID.
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeDisplayName(input: string, fallback: string): string {
  const trimmed = input.trim().replace(/\s+/g, ' ');
  if (trimmed.length < DISPLAY_NAME_MIN_LENGTH) return fallback;
  return trimmed.slice(0, DISPLAY_NAME_MAX_LENGTH);
}

/**
 * Offline, guest-only account implementation.
 *
 * Profiles and progress live entirely in the injected `StorageProvider`
 * (localStorage on web, Capacitor Preferences on native). No network path
 * exists: `canSyncToCloud` is always false.
 */
export class LocalAccountProvider implements AccountProvider {
  readonly canSyncToCloud = false;

  private readonly profiles: ProfileRepository;
  private readonly progress: ProgressRepository;
  private readonly recovery: RecoveryCodeService;
  private readonly now: () => Date;
  private readonly createId: () => string;

  constructor(provider: StorageProvider, options: LocalAccountProviderOptions = {}) {
    this.profiles = new ProfileRepository(provider);
    this.progress = new ProgressRepository(provider);
    this.recovery = new RecoveryCodeService();
    this.now = options.now ?? (() => new Date());
    this.createId = options.createId ?? defaultCreateId;
  }

  /**
   * Creates and activates a new guest profile.
   * Safe to call on first launch; existing profiles are never overwritten.
   */
  async createGuestProfile(displayName?: string): Promise<PlayerProfile> {
    const timestamp = this.now().toISOString();
    const profile: PlayerProfile = {
      profileId: this.createId(),
      displayName: sanitizeDisplayName(displayName ?? '', 'Guest'),
      createdAt: timestamp,
      updatedAt: timestamp,
      accountType: 'guest',
      cloudLinked: false,
      avatar: { ...DEFAULT_AVATAR },
    };

    await this.profiles.save(profile);
    await this.profiles.setActive(profile.profileId);
    return profile;
  }

  async getCurrentProfile(): Promise<PlayerProfile | null> {
    return this.profiles.getActive();
  }

  /**
   * Renames the active profile. Returns `null` when there is no active
   * profile or the name is too short/long after trimming.
   */
  async setDisplayName(displayName: string): Promise<PlayerProfile | null> {
    const current = await this.profiles.getActive();
    if (!current) return null;

    const trimmed = displayName.trim().replace(/\s+/g, ' ');
    if (trimmed.length < DISPLAY_NAME_MIN_LENGTH) return null;

    const updated: PlayerProfile = {
      ...current,
      displayName: trimmed.slice(0, DISPLAY_NAME_MAX_LENGTH),
      updatedAt: this.now().toISOString(),
    };
    await this.profiles.save(updated);
    return updated;
  }

  /** Exports the active profile + its progress as a recovery code. */
  async exportRecoveryCode(): Promise<RecoveryExport | null> {
    const profile = await this.profiles.getActive();
    if (!profile) return null;

    const progress = await this.progress.get(profile.profileId);
    const code = this.recovery.encodeProfile(profile, progress);
    return { code, createdAt: this.now().toISOString() };
  }

  /**
   * Restores a profile + progress from a recovery code and activates it.
   * A duplicate profile id (same device) is overwritten with the snapshot.
   */
  async importRecoveryCode(code: string): Promise<RecoveryImportResult> {
    const snapshot = this.recovery.decode(code);
    if (!snapshot) return { ok: false, reason: 'invalid-code' };

    try {
      const { profile, progress } = snapshot;
      await this.profiles.save({ ...profile, updatedAt: this.now().toISOString() });
      if (progress) {
        await this.progress.replace(profile.profileId, progress);
      }
      await this.profiles.setActive(profile.profileId);
      return { ok: true, profile };
    } catch (error) {
      console.warn('[account] recovery import failed', error);
      return { ok: false, reason: 'storage-error' };
    }
  }

  /** Deactivates the current profile; local data stays on disk. */
  async logout(): Promise<void> {
    await this.profiles.clearActive();
  }
}
