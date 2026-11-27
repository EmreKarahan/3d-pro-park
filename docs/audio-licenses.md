# Audio licences

**This game ships no audio files at all.** Every sound is synthesised at runtime
with the Web Audio API, so there is nothing to license, attribute or redistribute.

| Sound | How it is produced | Where |
| --- | --- | --- |
| Horn | two oscillators (400 Hz square + 500 Hz sawtooth) → waveshaper (soft clip) → lowpass 1.8 kHz → gain envelope | `src/audio/AudioSystem.ts` (`buildHorn`) |
| Brake squeal | looping white noise → bandpass ≈ 3 kHz (Q 6) + 2.1–3.2 kHz sine, level follows speed | `AudioSystem.ensureBrakeVoice` / `updateBrake` |
| Crash thud | white-noise burst → lowpass 520 Hz + 95→52 Hz sine, ~200 ms | `AudioSystem.playCrash` |

White noise is generated in code (`Math.random()` into an `AudioBuffer`), not
sampled from a recording.

## If an audio file is ever added

Only CC0 / royalty-free, no-attribution sources are allowed (e.g. Kenney.nl,
Freesound CC0, OpenGameArt CC0). Add a row here first, with:

- file name and path,
- source URL,
- licence (must be CC0 or equivalent commercial-use-without-attribution),
- date added,
- the author/credit line if the licence asks for one.

Do not add a file whose licence is unclear.

## Verifying

```bash
npx vitest run src/audio    # lifecycle + settings contract
```

Audible output is verified in the browser: hold the horn (or `H`), brake hard at
speed, crash into a wall, and toggle **Ayarlar → Ses** off (everything must go
silent).
