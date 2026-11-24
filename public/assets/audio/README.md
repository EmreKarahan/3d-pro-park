# audio — placeholder

Mono OGG sound effects live here (engine loop, tire screech, horn, UI blips).
Target: <= 150 KB per file, mono, 44.1 kHz or lower.

- Referenced only via `src/content/manifest/assets.ts`.
- Missing file => silent fallback + single `console.warn`.
- Playback is unlocked by a user gesture on iOS (see platform/audio layer).
- Add a row to `/assets/LICENSES.md` before shipping.

This README is a placeholder and will be replaced by the real asset set.
