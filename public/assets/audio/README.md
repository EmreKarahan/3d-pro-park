# audio

Mono sound effects live here. Target: <= 150 KB per file, mono, 44.1 kHz or lower.

- Referenced only via `src/content/manifest/assets.ts`.
- Missing file => silent fallback + single `console.warn`.
- Playback is unlocked by a user gesture on iOS (see platform/audio layer).
- Add a row to `/assets/LICENSES.md` before shipping.

## Shipped

| Id | File | Used by |
| -- | ---- | ------- |
| `snd_horn` | `dragon-studio-car-honk-386166.mp3` | The steering-wheel horn pad (`[data-input="horn"]`) and the `H`/Shift keys, for every car. Loaded once, decoded into an `AudioBuffer`, re-triggered per press. |

`snd_engine_hero` is still a placeholder (`placeholder: true` in the manifest), so
the engine loop stays silent until a real file lands.

## Adding a sound

1. Drop the file in this folder (any browser-decodable format: mp3, ogg, m4a).
2. Point the matching manifest entry at it and set `placeholder: false`.
3. Add the licence row in `/assets/LICENSES.md`.
4. `npm run verify:horn` checks the horn path end-to-end in Chrome.
