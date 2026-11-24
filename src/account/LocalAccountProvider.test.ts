import { describe, expect, it } from 'vitest';
import { LocalAccountProvider } from './LocalAccountProvider';
import { InMemoryStorageProvider } from '../test/InMemoryStorageProvider';

const NOW = () => new Date('2026-11-24T10:00:00.000Z');

function createProvider(storage: InMemoryStorageProvider, id = 'p-test-1'): LocalAccountProvider {
  return new LocalAccountProvider(storage, { now: NOW, createId: () => id });
}

describe('LocalAccountProvider', () => {
  it('creates a guest profile that survives a provider re-init', async () => {
    const storage = new InMemoryStorageProvider();
    const account = createProvider(storage);

    const created = await account.createGuestProfile('  Emre  ');
    expect(created.profileId).toBe('p-test-1');
    expect(created.displayName).toBe('Emre'); // trimmed
    expect(created.accountType).toBe('guest');
    expect(created.cloudLinked).toBe(false);
    expect(created.avatar.presetId).toBe('default');

    const reopened = createProvider(storage, 'p-other');
    const restored = await reopened.getCurrentProfile();

    expect(restored).toEqual(created);
    expect(restored?.displayName).toBe('Emre');
  });

  it('returns null when no profile has ever been created', async () => {
    const account = createProvider(new InMemoryStorageProvider());

    await expect(account.getCurrentProfile()).resolves.toBeNull();
  });

  it('renames the active profile and persists it', async () => {
    const storage = new InMemoryStorageProvider();
    const account = createProvider(storage);
    await account.createGuestProfile('Emre');

    const updated = await account.setDisplayName('  Pro   Driver ');
    expect(updated?.displayName).toBe('Pro Driver');

    const reopened = await createProvider(storage, 'p-unused').getCurrentProfile();
    expect(reopened?.displayName).toBe('Pro Driver');
    expect(reopened?.updatedAt).toBe('2026-11-24T10:00:00.000Z');
  });

  it('rejects a too-short display name without crashing', async () => {
    const account = createProvider(new InMemoryStorageProvider());
    await account.createGuestProfile('Emre');

    await expect(account.setDisplayName(' ')).resolves.toBeNull();
    expect((await account.getCurrentProfile())?.displayName).toBe('Emre');
  });

  it('never reports cloud sync capability', () => {
    const account = createProvider(new InMemoryStorageProvider());

    expect(account.canSyncToCloud).toBe(false);
  });

  it('clears the active profile on logout but keeps local data', async () => {
    const storage = new InMemoryStorageProvider();
    const account = createProvider(storage);
    const created = await account.createGuestProfile('Emre');
    const exported = await account.exportRecoveryCode();

    await account.logout();

    await expect(account.getCurrentProfile()).resolves.toBeNull();

    // Profile records are still on disk: importing the old code restores them.
    expect(exported).not.toBeNull();
    const restored = await account.importRecoveryCode(exported!.code);
    expect(restored.ok).toBe(true);
    expect((await account.getCurrentProfile())?.profileId).toBe(created.profileId);
  });

  it('cannot export a recovery code while logged out', async () => {
    const account = createProvider(new InMemoryStorageProvider());
    await account.createGuestProfile('Emre');
    await account.logout();

    await expect(account.exportRecoveryCode()).resolves.toBeNull();
  });

  it('exports a recovery code and re-imports it on a fresh device', async () => {
    const storage = new InMemoryStorageProvider();
    const account = createProvider(storage);
    const created = await account.createGuestProfile('Emre');
    await account.setDisplayName('Emre Pro');

    const exported = await account.exportRecoveryCode();
    expect(exported).not.toBeNull();
    expect(exported!.code.startsWith('PARK1.')).toBe(true);

    const otherStorage = new InMemoryStorageProvider();
    const otherDevice = createProvider(otherStorage, 'p-unused');
    const imported = await otherDevice.importRecoveryCode(exported!.code);

    expect(imported.ok).toBe(true);
    expect(imported.profile?.profileId).toBe(created.profileId);

    const restored = await otherDevice.getCurrentProfile();
    expect(restored?.displayName).toBe('Emre Pro');
  });

  it('reports invalid recovery codes without throwing', async () => {
    const account = createProvider(new InMemoryStorageProvider());

    const result = await account.importRecoveryCode('not-a-real-code');

    expect(result.ok).toBe(false);
    expect(result.reason).toBe('invalid-code');
  });
});
