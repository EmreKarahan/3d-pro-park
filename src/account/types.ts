/**
 * Offline account model.
 *
 * MVP is guest-only and fully local; cloud account fields exist so a later
 * phase can link an existing profile without reshaping stored data.
 */

/** MVP ships guest profiles; `cloud` is reserved for Phase 8+ linking. */
export type AccountType = 'guest' | 'cloud';

/** Cosmetic identity, no external assets required. */
export interface AvatarConfig {
  /** Predefined avatar style id, e.g. `default`, `racer`. */
  presetId: string;
  /** Hex color used to tint the avatar. */
  color: string;
}

export interface PlayerProfile {
  /** Stable local id (`p-<uuid>`), never reused. */
  profileId: string;
  displayName: string;
  /** ISO-8601 timestamps. */
  createdAt: string;
  updatedAt: string;
  accountType: AccountType;
  /** True only after a successful cloud link (never in MVP). */
  cloudLinked: boolean;
  avatar: AvatarConfig;
}

/** Default avatar assigned to new guest profiles. */
export const DEFAULT_AVATAR: Readonly<AvatarConfig> = Object.freeze({
  presetId: 'default',
  color: '#ff6b35',
});

/** Display-name limits shared by validation and UI (later phase). */
export const DISPLAY_NAME_MIN_LENGTH = 2;
export const DISPLAY_NAME_MAX_LENGTH = 20;

/**
 * True when `value` is a structurally valid profile. Used to reject
 * corrupted storage / recovery payloads without throwing.
 */
export function isPlayerProfile(value: unknown): value is PlayerProfile {
  if (typeof value !== 'object' || value === null) return false;
  const profile = value as Record<string, unknown>;
  const avatar = profile['avatar'];
  return (
    typeof profile['profileId'] === 'string' &&
    profile['profileId'].length > 0 &&
    typeof profile['displayName'] === 'string' &&
    typeof profile['createdAt'] === 'string' &&
    typeof profile['updatedAt'] === 'string' &&
    (profile['accountType'] === 'guest' || profile['accountType'] === 'cloud') &&
    typeof profile['cloudLinked'] === 'boolean' &&
    typeof avatar === 'object' &&
    avatar !== null &&
    typeof (avatar as Record<string, unknown>)['presetId'] === 'string' &&
    typeof (avatar as Record<string, unknown>)['color'] === 'string'
  );
}
