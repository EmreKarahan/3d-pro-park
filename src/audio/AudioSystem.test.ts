import { describe, expect, it } from 'vitest';
import { AudioSystem } from './AudioSystem';

/**
 * Audio system lifecycle (tasks 4 & 5).
 *
 * There is no WebAudio implementation in Node, so these tests pin the
 * *behavioural* contract that does not need sound: safe no-ops without a
 * context, setting propagation, and mute handling. The actual audible output
 * (horn tone, squeal, thud) is verified in a real browser.
 */

describe('AudioSystem', () => {
  it('is inert and safe when WebAudio is unavailable', async () => {
    const audio = new AudioSystem();
    // No AudioContext in this runtime: everything must be a no-op, no throws.
    expect(audio.isInitialised).toBe(false);
    expect(() => {
      audio.startHorn();
      audio.stopHorn();
      audio.updateBrake(1, true);
      audio.playCrash();
      audio.setSettings({ muted: true });
    }).not.toThrow();
    expect(audio.isHornSounding).toBe(false);
    await audio.dispose();
  });

  it('remembers settings and defaults to unmuted', () => {
    const audio = new AudioSystem();
    expect(audio.currentSettings.muted).toBe(false);
    expect(audio.currentSettings.masterVolume).toBeGreaterThan(0);

    audio.setSettings({ muted: true, masterVolume: 0.25 });
    expect(audio.currentSettings.muted).toBe(true);
    expect(audio.currentSettings.masterVolume).toBe(0.25);

    audio.setSettings({ sfxVolume: 0.5 });
    expect(audio.currentSettings).toMatchObject({
      muted: true,
      masterVolume: 0.25,
      sfxVolume: 0.5,
    });
  });

  it('reports a not-running state without a context', () => {
    const audio = new AudioSystem();
    expect(audio.isRunning).toBe(false);
  });

  it('keeps the sample inert without WebAudio and reports diagnostics', async () => {
    const audio = new AudioSystem();
    await expect(audio.preloadHorn()).resolves.toBe(false);
    expect(audio.hornDiagnostics).toMatchObject({
      sampleLoaded: false,
      samplePlaying: false,
      synthPlaying: false,
      samplePlayCount: 0,
      kind: null,
    });
    await audio.dispose();
  });
});
