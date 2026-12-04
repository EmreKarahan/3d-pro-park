/**
 * Procedural game audio (no audio files → no licensing questions).
 *
 * Everything is synthesised with the Web Audio API:
 * - horn: two detuned square/saw oscillators through a lowpass + soft clip
 * - brake squeal: band-passed noise + a high sine, level follows speed
 * - crash thud: low-passed noise burst + 80 Hz sine
 *
 * The horn prefers the recorded sample from `public/assets/audio/`; the synth
 * voice below stays as an instant fallback while the sample loads (or when the
 * file is missing), so a press never waits on the network.
 *
 * The context is created lazily and resumed from a user gesture (mobile policy).
 * Master gain follows the player's settings; muting silences everything.
 */

import { getAudioAsset } from '../content/manifest/assets';

export interface AudioSettings {
  muted: boolean;
  /** 0..1 */
  masterVolume: number;
  /** 0..1 */
  sfxVolume: number;
}

const DEFAULT_AUDIO: AudioSettings = { muted: false, masterVolume: 0.8, sfxVolume: 0.8 };

/** Minimum audible horn length for a very quick tap. */
const HORN_MIN_MS = 120;
/** Horn fade-out time (requirement: ~40 ms). */
const HORN_RELEASE = 0.04;
/** Manifest id shared by every car's horn. */
const HORN_SAMPLE_ID = 'snd_horn';
/** Gain of the recorded sample (the file is normalised, don't clip). */
const HORN_SAMPLE_GAIN = 0.9;
/** Tiny fade-in that removes the sample's first-click pop without adding lag. */
const HORN_SAMPLE_ATTACK = 0.008;

type AudioContextCtor = typeof AudioContext;

function getContextCtor(): AudioContextCtor | null {
  const scope = globalThis as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

/** Simple tanh-ish soft clipper for the horn's slight distortion. */
function makeSoftClipCurve(samples = 1024): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i += 1) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * 1.8);
  }
  return curve;
}

export class AudioSystem {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private settings: AudioSettings = { ...DEFAULT_AUDIO };
  private suspendedByApp = false;

  // horn voices
  private hornGain: GainNode | null = null;
  private hornNodes: AudioScheduledSourceNode[] = [];
  private hornStartedAt = 0;
  private hornStopTimer: number | null = null;

  // recorded horn sample (preferred over the synth when available)
  private hornBuffer: AudioBuffer | null = null;
  private hornLoadPromise: Promise<AudioBuffer | null> | null = null;
  private hornLoadFailed = false;
  private hornSampleSource: AudioBufferSourceNode | null = null;
  private hornSampleGain: GainNode | null = null;
  private hornSampleStartedAt = 0;
  private hornSampleStopTimer: number | null = null;
  private hornSamplePlayCount = 0;

  // brake loop
  private brakeSource: AudioBufferSourceNode | null = null;
  private brakeGain: GainNode | null = null;
  private brakeTone: OscillatorNode | null = null;
  private brakeToneGain: GainNode | null = null;
  /** Last time the squeal was above threshold (for the natural release). */
  private brakeLastAudible = 0;
  private brakeTeardown: number | null = null;

  /** True once an AudioContext exists. */
  get isInitialised(): boolean {
    return this.context !== null;
  }

  /** True when the context is running (audio can be heard). */
  get isRunning(): boolean {
    return this.context?.state === 'running' && !this.suspendedByApp;
  }

  /**
   * Read-only playback diagnostics (used by the browser verification tool).
   * `kind` reports which voice is currently sounding.
   */
  get hornDiagnostics(): {
    sampleLoaded: boolean;
    sampleLoadFailed: boolean;
    samplePlaying: boolean;
    synthPlaying: boolean;
    samplePlayCount: number;
    kind: 'sample' | 'synth' | null;
  } {
    return {
      sampleLoaded: this.hornBuffer !== null,
      sampleLoadFailed: this.hornLoadFailed,
      samplePlaying: this.hornSampleSource !== null,
      synthPlaying: this.hornGain !== null && this.hornNodes.length > 0,
      samplePlayCount: this.hornSamplePlayCount,
      kind: this.hornSampleSource
        ? 'sample'
        : this.hornGain !== null && this.hornNodes.length > 0
          ? 'synth'
          : null,
    };
  }

  /** Current settings snapshot (read-only). */
  get currentSettings(): Readonly<AudioSettings> {
    return this.settings;
  }

  /** Applies persisted settings; safe to call often. */
  setSettings(next: Partial<AudioSettings>): void {
    this.settings = { ...this.settings, ...next };
    const context = this.context;
    const master = this.master;
    if (!context || !master) return;
    const volume = this.settings.muted ? 0 : this.settings.masterVolume;
    master.gain.setTargetAtTime(volume, context.currentTime, 0.02);
    const sfx = this.sfxBus;
    if (sfx) sfx.gain.setTargetAtTime(this.settings.sfxVolume, context.currentTime, 0.02);
    if (this.settings.muted) {
      // Muting must silence loops immediately, not just lower the gain.
      this.stopBrakeSqueal(true);
      this.stopHorn(true);
    }
  }

  /**
   * Creates the context on a user gesture (mobile browsers require this).
   * Safe to call repeatedly.
   */
  async resume(): Promise<boolean> {
    const context = this.ensureContext();
    if (!context) return false;
    this.suspendedByApp = false;
    // Warm the horn sample in the background while the gesture is processed,
    // so the first honk usually has the real recording ready.
    void this.loadHornSample(context);
    if (context.state === 'running') return true;
    try {
      await context.resume();
      return (context.state as AudioContextState) === 'running';
    } catch (error) {
      console.warn('[audio] could not resume the context', error);
      return false;
    }
  }

  /** Suspends all audio (tab hidden, menu opened). */
  async suspend(): Promise<void> {
    this.suspendedByApp = true;
    this.stopHorn(true);
    this.stopBrakeSqueal(true);
    const context = this.context;
    if (context && context.state === 'running') {
      try {
        await context.suspend();
      } catch (error) {
        console.debug('[audio] suspend failed', error);
      }
    }
  }

  /** Starts (or restarts) the horn; call on press. */
  startHorn(): void {
    const context = this.ensureContext();
    if (!context || this.settings.muted) return;

    if (this.hornStopTimer !== null) {
      window.clearTimeout(this.hornStopTimer);
      this.hornStopTimer = null;
    }
    if (this.hornSampleStopTimer !== null) {
      window.clearTimeout(this.hornSampleStopTimer);
      this.hornSampleStopTimer = null;
    }

    // Never wait on the network to make a sound: use the decoded sample when
    // it is ready, otherwise start the synth voice immediately and keep loading.
    if (this.hornBuffer) {
      this.playHornSample(context, this.hornBuffer);
      return;
    }
    void this.loadHornSample(context);

    if (this.hornGain && this.hornNodes.length > 0) {
      // Synth already sounding: just restore the envelope.
      this.hornGain.gain.cancelScheduledValues(context.currentTime);
      this.hornGain.gain.setTargetAtTime(0.55, context.currentTime, 0.01);
      return;
    }
    this.buildHorn(context);
  }

  /** Releases the horn (short fade; very quick taps still beep). */
  stopHorn(immediate = false): void {
    this.stopHornSample(immediate);
    const context = this.context;
    if (!context) return;
    const elapsed = performance.now() - this.hornStartedAt;
    const wait = immediate ? 0 : Math.max(0, HORN_MIN_MS - elapsed);
    if (wait === 0) {
      this.releaseHornVoice(context, immediate ? 0.01 : HORN_RELEASE);
      return;
    }
    // Guarantee the minimum beep for a fast tap.
    if (this.hornStopTimer !== null) window.clearTimeout(this.hornStopTimer);
    this.hornStopTimer = window.setTimeout(() => {
      this.hornStopTimer = null;
      const ctx = this.context;
      if (ctx) this.releaseHornVoice(ctx, HORN_RELEASE);
    }, wait);
  }

  /** True while any horn voice (sample or synth) is alive. */
  get isHornSounding(): boolean {
    return this.hornSampleSource !== null || (this.hornGain !== null && this.hornNodes.length > 0);
  }

  /**
   * Brake squeal.
   * @param speed01 Normalised speed 0..1 (0 = stopped).
   * @param braking Whether the brake pedal is held.
   */
  updateBrake(speed01: number, braking: boolean): void {
    const context = this.context;
    const audible = !this.settings.muted && !this.suspendedByApp;
    // Threshold: audible only above ~35% speed while braking.
    const level = braking && speed01 > 0.3 ? Math.min(1, (speed01 - 0.3) / 0.45) * 0.5 : 0;
    if (!context || !audible) {
      this.stopBrakeSqueal(true);
      return;
    }

    const now = context.currentTime;
    if (level <= 0.001) {
      // Below threshold: keep the voice for a short, natural decay. A full-speed
      // stop lasts only ~0.15 s in physics, so a hard brake must still produce
      // the characteristic screech instead of being cut off instantly.
      const since = performance.now() - this.brakeLastAudible;
      if (this.brakeGain && since < 450) {
        this.brakeGain.gain.setTargetAtTime(0.0001, now, 0.09);
        this.brakeToneGain?.gain.setTargetAtTime(0.0001, now, 0.09);
        this.scheduleBrakeTeardown(now);
        return;
      }
      this.stopBrakeSqueal(false);
      return;
    }

    this.brakeLastAudible = performance.now();
    if (this.brakeTeardown !== null) {
      window.clearTimeout(this.brakeTeardown);
      this.brakeTeardown = null;
    }
    this.ensureBrakeVoice(context);
    // Fast attack so the squeal is heard immediately on a hard stop.
    const gain = this.brakeGain;
    if (gain) gain.gain.setTargetAtTime(level, now, 0.012);
    const tone = this.brakeToneGain;
    if (tone) tone.gain.setTargetAtTime(level * 0.22, now, 0.012);
    // Squeal pitch rises a little with speed.
    if (this.brakeTone) {
      this.brakeTone.frequency.setTargetAtTime(2100 + speed01 * 1100, now, 0.1);
    }
  }

  /**
   * Short impact thud on a crash.
   *
   * Envelopes are LINEAR here on purpose: an exponential ramp from 1.6 to
   * 0.0001 in 250 ms is already inaudible after ~40 ms, which made the thud
   * feel like a click. A linear body + a fast attack reads as a solid impact.
   */
  playCrash(): void {
    const context = this.ensureContext();
    if (!context || this.settings.muted || this.suspendedByApp) return;
    const now = context.currentTime;
    const bus = this.sfxBus ?? context.destination;

    // Metallic body noise: short, band-limited crack.
    const burst = context.createBufferSource();
    burst.buffer = this.ensureNoise(context);
    const band = context.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 900;
    band.Q.value = 0.8;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(1.5, now + 0.01);
    gain.gain.linearRampToValueAtTime(0.5, now + 0.09);
    gain.gain.linearRampToValueAtTime(0.0001, now + 0.26);
    burst.connect(band).connect(gain).connect(bus);
    burst.start(now);
    burst.stop(now + 0.28);

    // Low thump: the mass of the impact.
    const thump = context.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(110, now);
    thump.frequency.exponentialRampToValueAtTime(45, now + 0.22);
    const thumpGain = context.createGain();
    thumpGain.gain.setValueAtTime(0.0001, now);
    thumpGain.gain.linearRampToValueAtTime(0.9, now + 0.012);
    thumpGain.gain.linearRampToValueAtTime(0.28, now + 0.11);
    thumpGain.gain.linearRampToValueAtTime(0.0001, now + 0.24);
    thump.connect(thumpGain).connect(bus);
    thump.start(now);
    thump.stop(now + 0.26);
  }

  /** Releases the context. */
  async dispose(): Promise<void> {
    this.stopHorn(true);
    this.stopBrakeSqueal(true);
    if (this.hornStopTimer !== null) {
      window.clearTimeout(this.hornStopTimer);
      this.hornStopTimer = null;
    }
    if (this.hornSampleStopTimer !== null) {
      window.clearTimeout(this.hornSampleStopTimer);
      this.hornSampleStopTimer = null;
    }
    const context = this.context;
    this.context = null;
    this.master = null;
    this.sfxBus = null;
    this.noiseBuffer = null;
    this.hornBuffer = null;
    this.hornLoadPromise = null;
    this.hornLoadFailed = false;
    if (context && context.state !== 'closed') {
      try {
        await context.close();
      } catch (error) {
        console.debug('[audio] close failed', error);
      }
    }
  }

  // --- internals -----------------------------------------------------------

  /**
   * Fetches + decodes the recorded horn once. A missing/undecodable file is
   * remembered so the synth fallback keeps working without repeated requests.
   */
  preloadHorn(): Promise<boolean> {
    const context = this.ensureContext();
    if (!context) return Promise.resolve(false);
    return this.loadHornSample(context).then((buffer) => buffer !== null);
  }

  private loadHornSample(context: AudioContext): Promise<AudioBuffer | null> {
    if (this.hornBuffer) return Promise.resolve(this.hornBuffer);
    if (this.hornLoadPromise) return this.hornLoadPromise;
    if (this.hornLoadFailed) return Promise.resolve(null);

    const entry = getAudioAsset(HORN_SAMPLE_ID);
    if (!entry || entry.placeholder) {
      this.hornLoadFailed = true;
      console.warn('[audio] horn sample is not available; keeping the synth horn');
      return Promise.resolve(null);
    }

    const load = async (): Promise<AudioBuffer | null> => {
      try {
        const url =
          typeof document !== 'undefined' ? new URL(entry.path, document.baseURI).href : entry.path;
        const response = await fetch(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const bytes = await response.arrayBuffer();
        const buffer = await context.decodeAudioData(bytes);
        this.hornBuffer = buffer;
        return buffer;
      } catch (error) {
        this.hornLoadFailed = true;
        console.warn('[audio] horn sample could not be loaded; keeping the synth horn', error);
        return null;
      } finally {
        this.hornLoadPromise = null;
      }
    };

    this.hornLoadPromise = load();
    return this.hornLoadPromise;
  }

  /** One-shot/looped sample voice; a re-press restarts from the attack. */
  private playHornSample(context: AudioContext, buffer: AudioBuffer): void {
    // Exactly one sample voice: a rapid second press replaces the first instead
    // of stacking copies (no clipping, no sticky "still sounding" state).
    this.releaseHornSample(context, 0.01);
    // The synth may still be ringing from before the sample finished loading.
    this.releaseHornVoice(context, 0.01);

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = getAudioAsset(HORN_SAMPLE_ID)?.loop ?? true;

    const gain = context.createGain();
    const now = context.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(HORN_SAMPLE_GAIN, now + HORN_SAMPLE_ATTACK);
    source.connect(gain).connect(this.sfxBus ?? context.destination);
    source.onended = () => {
      try {
        source.disconnect();
        gain.disconnect();
      } catch {
        /* already disconnected */
      }
    };

    try {
      source.start(now);
    } catch (error) {
      console.warn('[audio] horn sample could not start', error);
      return;
    }

    this.hornSampleSource = source;
    this.hornSampleGain = gain;
    this.hornSampleStartedAt = performance.now();
    this.hornSamplePlayCount += 1;
  }

  private stopHornSample(immediate: boolean): void {
    const context = this.context;
    if (!context || !this.hornSampleSource) return;
    if (this.hornSampleStopTimer !== null) {
      window.clearTimeout(this.hornSampleStopTimer);
      this.hornSampleStopTimer = null;
    }
    const elapsed = performance.now() - this.hornSampleStartedAt;
    const wait = immediate ? 0 : Math.max(0, HORN_MIN_MS - elapsed);
    if (wait === 0) {
      this.releaseHornSample(context, immediate ? 0.01 : HORN_RELEASE);
      return;
    }
    // A very quick tap still produces a recognisable honk.
    this.hornSampleStopTimer = window.setTimeout(() => {
      this.hornSampleStopTimer = null;
      const ctx = this.context;
      if (ctx) this.releaseHornSample(ctx, HORN_RELEASE);
    }, wait);
  }

  private releaseHornSample(context: AudioContext, release: number): void {
    const source = this.hornSampleSource;
    const gain = this.hornSampleGain;
    this.hornSampleSource = null;
    this.hornSampleGain = null;
    if (!source || !gain) return;
    const now = context.currentTime;
    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0.0001, now, Math.max(0.005, release / 3));
      source.stop(now + release + 0.05);
    } catch (error) {
      console.debug('[audio] horn sample release failed', error);
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.context) return this.context;
    const Ctor = getContextCtor();
    if (!Ctor) return null;
    try {
      const context = new Ctor({ latencyHint: 'interactive' });
      const master = context.createGain();
      const sfxBus = context.createGain();
      const volume = this.settings.muted ? 0 : this.settings.masterVolume;
      master.gain.value = volume;
      sfxBus.gain.value = this.settings.sfxVolume;
      sfxBus.connect(master).connect(context.destination);
      this.context = context;
      this.master = master;
      this.sfxBus = sfxBus;
      return context;
    } catch (error) {
      console.warn('[audio] AudioContext could not be created', error);
      return null;
    }
  }

  private ensureNoise(context: AudioContext): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const length = Math.floor(context.sampleRate * 1.2);
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
    return buffer;
  }

  private buildHorn(context: AudioContext): void {
    const now = context.currentTime;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.55, now + 0.015);

    const lowpass = context.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 1800;
    lowpass.Q.value = 0.7;

    const shaper = context.createWaveShaper();
    shaper.curve = makeSoftClipCurve();
    shaper.oversample = '2x';

    // Two slightly detuned voices: the classic "dual trumpet" horn.
    const oscA = context.createOscillator();
    oscA.type = 'square';
    oscA.frequency.value = 400;
    const oscB = context.createOscillator();
    oscB.type = 'sawtooth';
    oscB.frequency.value = 500;
    const voiceGainA = context.createGain();
    voiceGainA.gain.value = 0.5;
    const voiceGainB = context.createGain();
    voiceGainB.gain.value = 0.35;

    oscA.connect(voiceGainA).connect(shaper);
    oscB.connect(voiceGainB).connect(shaper);
    shaper.connect(lowpass).connect(gain).connect(this.sfxBus ?? context.destination);

    oscA.start(now);
    oscB.start(now);

    this.hornGain = gain;
    this.hornNodes = [oscA, oscB];
    this.hornStartedAt = performance.now();
  }

  private releaseHornVoice(context: AudioContext, release: number): void {
    const gain = this.hornGain;
    const nodes = this.hornNodes;
    this.hornGain = null;
    this.hornNodes = [];
    if (!gain || nodes.length === 0) return;
    const now = context.currentTime;
    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0.0001, now, Math.max(0.005, release / 3));
      for (const node of nodes) node.stop(now + release + 0.05);
    } catch (error) {
      console.debug('[audio] horn release failed', error);
    }
  }

  private ensureBrakeVoice(context: AudioContext): void {
    if (this.brakeSource) return;
    const source = context.createBufferSource();
    source.buffer = this.ensureNoise(context);
    source.loop = true;

    const bandpass = context.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 3000;
    bandpass.Q.value = 6;

    const gain = context.createGain();
    gain.gain.value = 0.0001;

    source.connect(bandpass).connect(gain).connect(this.sfxBus ?? context.destination);
    source.start();

    const tone = context.createOscillator();
    tone.type = 'sine';
    tone.frequency.value = 2400;
    const toneGain = context.createGain();
    toneGain.gain.value = 0.0001;
    tone.connect(toneGain).connect(this.sfxBus ?? context.destination);
    tone.start();

    this.brakeSource = source;
    this.brakeGain = gain;
    this.brakeTone = tone;
    this.brakeToneGain = toneGain;
  }

  /** Tears the brake voice down once the natural decay has finished. */
  private scheduleBrakeTeardown(now: number): void {
    if (this.brakeTeardown !== null) return;
    const source = this.brakeSource;
    const tone = this.brakeTone;
    this.brakeSource = null;
    this.brakeGain = null;
    this.brakeTone = null;
    this.brakeToneGain = null;
    this.brakeTeardown = window.setTimeout(() => {
      this.brakeTeardown = null;
    }, 500);
    if (source) {
      try {
        source.stop(now + 0.45);
      } catch {
        /* already stopped */
      }
    }
    if (tone) {
      try {
        tone.stop(now + 0.45);
      } catch {
        /* already stopped */
      }
    }
  }

  private stopBrakeSqueal(immediate: boolean): void {
    if (this.brakeTeardown !== null) {
      window.clearTimeout(this.brakeTeardown);
      this.brakeTeardown = null;
    }
    const context = this.context;
    if (!context) return;
    const gain = this.brakeGain;
    const toneGain = this.brakeToneGain;
    if (!gain) return;
    const now = context.currentTime;
    const fade = immediate ? 0.01 : 0.06;
    try {
      gain.gain.setTargetAtTime(0.0001, now, fade / 3);
      toneGain?.gain.setTargetAtTime(0.0001, now, fade / 3);
    } catch (error) {
      console.debug('[audio] brake fade failed', error);
    }
    // Tear the voice down once silent so a stopped car costs nothing.
    const source = this.brakeSource;
    const tone = this.brakeTone;
    this.brakeSource = null;
    this.brakeGain = null;
    this.brakeTone = null;
    this.brakeToneGain = null;
    if (source) {
      try {
        source.stop(now + fade + 0.05);
      } catch {
        /* already stopped */
      }
    }
    if (tone) {
      try {
        tone.stop(now + fade + 0.05);
      } catch {
        /* already stopped */
      }
    }
  }
}

/** Shared audio system used by the game shell. */
export const audioSystem = new AudioSystem();
