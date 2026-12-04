import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { vehicleRegistry } from '../../garage/VehicleRegistry';
import { ASSET_MANIFEST, getAudioAsset } from './assets';

/**
 * The horn is UI audio shared by every car, so the manifest is the contract:
 * a car's `audio.horn` id must resolve to a real, shipped file.
 */
describe('audio asset manifest', () => {
  it('gives every car the same shipped horn sample', () => {
    const horn = getAudioAsset('snd_horn');
    expect(horn).not.toBeNull();
    expect(horn).toMatchObject({
      path: 'assets/audio/dragon-studio-car-honk-386166.mp3',
      format: 'mp3',
      placeholder: false,
    });

    for (const car of Object.values(ASSET_MANIFEST.cars)) {
      const resolved = getAudioAsset(car.audio.horn);
      expect(resolved, `${car.path} has no resolvable horn`).not.toBeNull();
      expect(resolved?.placeholder, `${car.path} horn is a placeholder`).toBe(false);
    }
  });

  it('covers every playable garage car, not just the manifest entries', () => {
    const normalize = (path: string): string => path.replace(/^\//, '');
    const manifestCars = Object.values(ASSET_MANIFEST.cars);

    expect(vehicleRegistry.getVehicles().length).toBeGreaterThan(0);
    for (const vehicle of vehicleRegistry.getVehicles()) {
      const entry = manifestCars.find(
        (car) => normalize(car.path) === normalize(vehicle.modelUrl),
      );
      expect(entry, `${vehicle.id} has no manifest model entry`).toBeDefined();
      const horn = entry ? getAudioAsset(entry.audio.horn) : null;
      expect(horn, `${vehicle.id} has no horn`).not.toBeNull();
      expect(horn?.placeholder, `${vehicle.id} uses a placeholder horn`).toBe(false);
    }
  });

  it('ships a real MP3 file at the manifest path', () => {
    const file = fileURLToPath(
      new URL('../../../public/assets/audio/dragon-studio-car-honk-386166.mp3', import.meta.url),
    );
    const bytes = readFileSync(file);
    expect(bytes.byteLength).toBeGreaterThan(1024);
    // MPEG audio frame sync (0xFFEx/0xFFFx), not an HTML error page.
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1]! & 0xe0).toBe(0xe0);
  });
});
