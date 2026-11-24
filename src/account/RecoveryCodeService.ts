import type { PlayerProfile } from './types';
import { isPlayerProfile } from './types';
import type { ProfileProgress } from '../progression/ProgressRepository';
import { sanitizeProfileProgress } from '../progression/ProgressRepository';

/** Portable snapshot stored inside a recovery code. */
export interface RecoverySnapshot {
  version: 1;
  exportedAt: string;
  profile: PlayerProfile;
  progress: ProfileProgress | null;
}

const CODE_PREFIX = 'PARK1';
const CURRENT_VERSION = 1;

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): string {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padding = '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(normalized + padding);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** FNV-1a 32-bit checksum, returned as 8 hex chars. */
export function checksum(payload: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Encodes a profile (+ optional progress) into a self-contained recovery code:
 *
 *   `PARK1.<base64url(JSON)>.<fnv1a-hex>`
 *
 * The code is copy/paste friendly: whitespace is ignored on decode.
 */
export class RecoveryCodeService {
  /** Builds a snapshot object without encoding it. */
  createSnapshot(profile: PlayerProfile, progress: ProfileProgress | null = null): RecoverySnapshot {
    return {
      version: CURRENT_VERSION,
      exportedAt: new Date().toISOString(),
      profile,
      progress,
    };
  }

  /** Serializes a snapshot into a recovery code. */
  encode(snapshot: RecoverySnapshot): string {
    const payload = toBase64Url(JSON.stringify(snapshot));
    return `${CODE_PREFIX}.${payload}.${checksum(payload)}`;
  }

  /** Convenience: snapshot + encode in one step. */
  encodeProfile(profile: PlayerProfile, progress: ProfileProgress | null = null): string {
    return this.encode(this.createSnapshot(profile, progress));
  }

  /**
   * Decodes a recovery code. Returns `null` for anything malformed:
   * wrong prefix/version, bad base64, broken JSON, checksum mismatch or an
   * invalid profile shape.
   */
  decode(code: string): RecoverySnapshot | null {
    if (typeof code !== 'string') return null;

    const compact = code.replace(/\s+/g, '');
    const parts = compact.split('.');
    if (parts.length !== 3) return null;

    const [prefix, payload, expected] = parts;
    if (prefix !== CODE_PREFIX || !payload || !expected) return null;
    if (checksum(payload) !== expected.toLowerCase()) return null;

    let parsed: unknown;
    try {
      parsed = JSON.parse(fromBase64Url(payload));
    } catch (error) {
      console.warn('[recovery] payload could not be decoded', error);
      return null;
    }

    if (typeof parsed !== 'object' || parsed === null) return null;
    const raw = parsed as Record<string, unknown>;
    if (raw['version'] !== CURRENT_VERSION) return null;
    if (!isPlayerProfile(raw['profile'])) return null;
    if (typeof raw['exportedAt'] !== 'string') return null;

    const profile = raw['profile'];
    const progress = raw['progress'] === null || raw['progress'] === undefined
      ? null
      : sanitizeProfileProgress(profile.profileId, raw['progress']);

    return {
      version: CURRENT_VERSION,
      exportedAt: raw['exportedAt'],
      profile,
      progress,
    };
  }
}
