import type { PlayerProfile } from './types';

/** Result of exporting a portable, offline recovery code. */
export interface RecoveryExport {
  /** Human-shareable recovery code (text snapshot + checksum). */
  code: string;
  createdAt: string;
}

/** Result of importing a recovery code. */
export interface RecoveryImportResult {
  ok: boolean;
  /** Imported profile when `ok` is true. */
  profile?: PlayerProfile;
  /** Machine-readable failure reason when `ok` is false. */
  reason?: 'invalid-code' | 'unsupported-version' | 'storage-error';
}

/**
 * Account operations the rest of the game depends on.
 *
 * Implementations must be async-friendly (native storage is async) and must
 * never throw for expected "no profile yet" states.
 */
export interface AccountProvider {
  /** Creates a fresh local guest profile and marks it active. */
  createGuestProfile(displayName?: string): Promise<PlayerProfile>;
  /** Returns the active profile, or `null` when none exists yet. */
  getCurrentProfile(): Promise<PlayerProfile | null>;
  /** Renames the active profile. Returns the updated profile (or null). */
  setDisplayName(displayName: string): Promise<PlayerProfile | null>;
  /** Produces a portable recovery code for the active profile + progress. */
  exportRecoveryCode(): Promise<RecoveryExport | null>;
  /** Restores a profile + progress from a recovery code. */
  importRecoveryCode(code: string): Promise<RecoveryImportResult>;
  /** Cloud sync capability of this provider (always false in MVP). */
  readonly canSyncToCloud: boolean;
  /** Deactivates the current profile without deleting local data. */
  logout(): Promise<void>;
}
