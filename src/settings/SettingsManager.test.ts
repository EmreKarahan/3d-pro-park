import { describe, expect, it } from 'vitest';
import { SettingsManager } from './SettingsManager';
import { DEFAULT_SETTINGS } from './defaults';
import { STORAGE_KEYS } from '../storage/STORAGE_KEYS';
import { InMemoryStorageProvider } from '../test/InMemoryStorageProvider';

describe('SettingsManager', () => {
  it('returns a full defaults object for empty storage without throwing', async () => {
    const storage = new InMemoryStorageProvider();
    const manager = new SettingsManager(storage);

    const loaded = await manager.load();

    expect(loaded).toEqual(DEFAULT_SETTINGS);
    expect(manager.isLoaded).toBe(true);
    expect(loaded.graphics.quality).toBe('medium');
    expect(loaded.graphics.shadows).toBe(false);
    expect(loaded.graphics.fog).toBe(true);
    expect(loaded.graphics.fpsTarget).toBe(60);
    expect(loaded.localization.language).toBe('tr');
  });

  it('fills a missing nested group from defaults', async () => {
    const storage = new InMemoryStorageProvider({
      [STORAGE_KEYS.SETTINGS]: JSON.stringify({ graphics: { quality: 'high' } }),
    });
    const manager = new SettingsManager(storage);

    const loaded = await manager.load();

    // Provided value survives...
    expect(loaded.graphics.quality).toBe('high');
    // ...the rest of the group falls back to defaults...
    expect(loaded.graphics.shadows).toBe(DEFAULT_SETTINGS.graphics.shadows);
    expect(loaded.graphics.fpsTarget).toBe(DEFAULT_SETTINGS.graphics.fpsTarget);
    // ...and a fully missing group is restored whole.
    expect(loaded.sound).toEqual(DEFAULT_SETTINGS.sound);
    expect(loaded.gameplay).toEqual(DEFAULT_SETTINGS.gameplay);
  });

  it('persists setPath("sound.masterVolume", 0.3) across a reload', async () => {
    const storage = new InMemoryStorageProvider();
    const manager = new SettingsManager(storage);
    await manager.load();

    const saved = await manager.setPath('sound.masterVolume', 0.3);
    expect(saved).toBe(true);
    expect(manager.value.sound.masterVolume).toBe(0.3);

    const reloaded = await new SettingsManager(storage).load();
    expect(reloaded.sound.masterVolume).toBe(0.3);
    // Untouched neighbours keep their values.
    expect(reloaded.sound.musicVolume).toBe(DEFAULT_SETTINGS.sound.musicVolume);
  });

  it('supports nested paths and rejects unknown ones safely', async () => {
    const storage = new InMemoryStorageProvider();
    const manager = new SettingsManager(storage);
    await manager.load();

    expect(await manager.setPath('camera.fov', 80)).toBe(true);
    expect(await manager.setPath('graphics.quality', 'high')).toBe(true);
    expect(await manager.setPath('accessibility.reducedMotion', true)).toBe(true);

    const reloaded = await new SettingsManager(storage).load();
    expect(reloaded.camera.fov).toBe(80);
    expect(reloaded.graphics.quality).toBe('high');
    expect(reloaded.accessibility.reducedMotion).toBe(true);

    // Unresolvable deep path: rejected, no throw, state unchanged.
    await expect(manager.setPath('a.b.c' as never, 1 as never)).resolves.toBe(false);
    // Wrong value type for an existing leaf: rejected too.
    await expect(
      manager.setPath('sound.masterVolume', 'loud' as never),
    ).resolves.toBe(false);
    expect(manager.value.sound.masterVolume).toBe(DEFAULT_SETTINGS.sound.masterVolume);
  });

  it('falls back to defaults on corrupted JSON', async () => {
    const storage = new InMemoryStorageProvider({
      [STORAGE_KEYS.SETTINGS]: '{ definitely-not-json',
    });

    const loaded = await new SettingsManager(storage).load();

    expect(loaded).toEqual(DEFAULT_SETTINGS);
  });
});
