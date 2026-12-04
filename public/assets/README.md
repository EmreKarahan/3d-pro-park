# Master Parking — runtime assets

This folder is served as-is by Vite (`public/`), and copied into the Capacitor
web bundle (`dist/`).

## Layout

| Path                         | Purpose                                      |
| ---------------------------- | -------------------------------------------- |
| `models/cars/`               | Player / traffic vehicle GLB files (<= 1.5 MB each) |
| `models/props/`              | Environment props (cones, barriers, signs)   |
| `textures/ground/`           | Ground / asphalt textures (<= 2048 px)       |
| `audio/`                     | Mono sound effects, MP3/OGG (<= 150 KB each) |
| `ui/`                        | UI sprites, icons, atlas pages               |

## Rules

- No hardcoded asset paths in code: everything is resolved through
  `src/content/manifest/assets.ts`.
- Every shipped asset needs a row in `/assets/LICENSES.md` (source + license + link).
- A build with an unlicensed asset is considered failing.
- These README files are placeholders until the first real assets land.

Placeholder binaries are intentionally **not** committed. The loader must treat a
missing file as `placeholder = true`, warn once, and use a generated fallback.
