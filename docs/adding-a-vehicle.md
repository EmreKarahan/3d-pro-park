# Adding a vehicle to Master Parking

The garage is data-driven: the game, the garage carousel, the traffic pool and
the wheel animation all read from **one** list in `src/garage/VehicleRegistry.ts`.

## TL;DR — 3 steps

1. Copy the GLB to `public/assets/models/cars/<NAME>.glb`.
2. Add `src/garage/vehicles/<name>.ts` (one data object).
3. Import it in `src/garage/VehicleRegistry.ts` and append it to `VEHICLE_LIST`.

No gameplay, physics, UI or camera file needs to change.

---

## 1. Prepare the model

The model must be a **GLB** (binary glTF) with:

| What | Requirement |
| --- | --- |
| Body mesh | named so it contains `body` (e.g. `car body`, `truck_body`) |
| Wheels | nodes named `wheel fl`, `wheel fr`, `wheel bl`, `wheel br` |
| Scale | any (auto-normalised), Y up, origin near the model centre |
| Textures | embedded (the pack's `BASIC COLOR` atlas is recoloured automatically) |

`wheel fl`/`wheel fr` are the **front** wheels: the loader uses them (minus the
rear axle) to work out which way the car faces. If your export uses
`wheel_fl`/`wheel_fr` (underscores) that is fine too — both are accepted.

Wheels you do not name still render; they just do not steer or roll.

Put the file in `public/assets/models/cars/`.

## 2. Create the definition

`src/garage/vehicles/hatch_sport.ts`:

```ts
import type { VehicleDefinition } from './types';

export const hatchSport: VehicleDefinition = {
  id: 'hatch_sport',                 // stable id, [a-z0-9_], used in storage
  name: 'Hatch Sport',               // shown in the garage
  modelUrl: '/assets/models/cars/HATCH_SPORT_01.glb',
  bodyMeshName: 'car_body',          // mesh that receives the paint
  wheelNames: {
    fl: 'wheel_fl',
    fr: 'wheel_fr',
    rl: 'wheel_bl',
    rr: 'wheel_br',
  },
  lengthM: 4.1,                      // real-world size, shown in the garage
  widthM: 2.0,
  feel: 'Kısa · çevik',              // one-line driving character
  defaultColor: '#2563eb',
  colors: ['#2563eb', '#d92b2b', '#2ea44f'],
  order: 7,                          // carousel position
};
```

Optional fields:

```ts
brakeLightOffsets?: { x?: number; y?: number; z?: number }; // nudge the lamps
```

## 3. Register it

`src/garage/VehicleRegistry.ts`:

```ts
import { hatchSport } from './vehicles/hatchSport';

const VEHICLE_LIST: readonly VehicleDefinition[] = [
  sport, compact, suv4, suv2, pickup, truck, hatchSport,
].sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
```

Done. The car appears in the garage carousel, can be selected and painted, and
becomes the player's car on the next level load.

---

## What happens automatically

### Orientation
The loader finds `wheel_fl`/`wheel_fr` (front) and `wheel_bl`/`wheel_br` (rear)
centres, computes `front − rear`, and rotates the model so that vector points
along local **+X**. Physics drives along +X for 2D `angle 0`, and
`rotation.y = −angle` aligns the mesh with the heading. Exports facing +Z, −Z or
+Y are all handled.

### Scaling and pivot
The rotated bounding box is scaled to the shared 2D footprint:
78 × 38 units → **7.8 × 3.8 world units**. Height stays proportional (clamped
1.4 – 2.8) so a low sports car and a tall truck both look right. Afterwards the
box centre moves to the origin and the bottom to `y = 0`.

### Paint
The asset pack stores flat colour swatches in one atlas. The factory samples the
body mesh's UVs to find *which* swatches that model uses and retints only those,
preserving the authored shading. Tires, glass, lamps and decals are untouched.
Palette textures are cached per colour, so switching paint is instant.

### Wheels
For each wheel, a `steerPivot` (yaw, front only) and a `rollPivot` (roll) are
created at the wheel's bounding-box centre:
`body → steerPivot → rollPivot → wheel mesh`. Geometry is re-parented, never
cloned, so shared meshes stay shared.

### Collision
Every car model gets a **chamfered OBB measured from its GLB silhouette**:
`vehicleBodyShape(model)` in `src/gameplay/collisionRules.ts`
(`VEHICLE_BODY_SHAPES`). The shape sits inside the visible body (wheels and
mirror tips excluded), so contacts always match what the player sees. Traffic
cars carry their model in the level data (`parked.model`), so the rendered mesh
and the collider always come from the same model.

When you add a car, run `npx vitest run src/gameplay/vehicleBodyShape.test.ts`:
it measures the new GLB's body hull and verifies the profile. Until you add a
measured entry, the model falls back to `DEFAULT_VEHICLE_BODY_SHAPE`
(70 × 30 + c3) — conservative and inside every measured silhouette.

---

## Testing a new car

```bash
npx vitest run src/garage     # definition completeness, GLB present, wheel names
npm run typecheck
npm test
npm run build
```

Then run the game and open **Menü → Garaj**:

- the car should appear in the carousel (← → arrows, swipe or arrow keys),
- it should spin in 3D and rotate when you drag it,
- changing the colour repaints it immediately,
- **SEÇ** applies it; start a level and confirm you drive that model.

If the model is invisible, check the browser console for
`[road-car] "<id>" failed to load` — a 404 or an unreadable GLB is reported
there and the game falls back to a primitive box so nothing crashes.
