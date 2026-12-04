# Audio licences

Every sound effect and its provenance. If a file is added or replaced, update
this table **before** committing it (see `assets/LICENSES.md` for the policy).

## Shipped

| Sound | File | Source | Licence |
| --- | --- | --- | --- |
| Car horn | `public/assets/audio/dragon-studio-car-honk-386166.mp3` | [Car Honk — DRAGON-STUDIO, Pixabay](https://pixabay.com/sound-effects/film-special-effects-car-honk-386166/) | Pixabay Content License — free for commercial use, attribution optional. Added 2026-12-04. |

The horn is fetched once, decoded into an `AudioBuffer` and replayed per press
(`AudioSystem.playHornSample`). If the file is missing or undecodable, the
procedural synth horn below takes over, so the game never falls silent.

## Synthesised at runtime (no licence needed)

| Sound | How it is produced | Where |
| --- | --- | --- |
| Horn fallback | two oscillators (400 Hz square + 500 Hz sawtooth) → waveshaper (soft clip) → lowpass 1.8 kHz → gain envelope | `src/audio/AudioSystem.ts` (`buildHorn`) |
| Brake squeal | looping white noise → bandpass ≈ 3 kHz (Q 6) + 2.1–3.2 kHz sine, level follows speed | `AudioSystem.ensureBrakeVoice` / `updateBrake` |
| Crash thud | white-noise burst → lowpass 520 Hz + 95→52 Hz sine, ~200 ms | `AudioSystem.playCrash` |

White noise is generated in code (`Math.random()` into an `AudioBuffer`), not
sampled from a recording.

## If an audio file is ever added

Only CC0 / royalty-free, no-attribution sources are allowed (e.g. Kenney.nl,
Freesound CC0, OpenGameArt CC0, Pixabay Content License). Add a row here first,
with the file path, source URL, licence, date added and the credit line if the
licence asks for one.
