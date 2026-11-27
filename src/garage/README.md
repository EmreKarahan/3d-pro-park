# Garage (3D preview + vehicle registry)

Everything garage-related lives in this folder so the game shell only talks to a
small API. Adding a car never touches gameplay code.

```
src/garage/
  GarageScreen.ts        UI: 3D stage, arrows, swipe, paint, SEÇ button
  GaragePreview.ts       own renderer + RAF loop (start/stop/dispose)
  VehicleRegistry.ts     the list of cars + selection/colour persistence
  vehicles/
    types.ts             the VehicleDefinition contract
    sport.ts             one file per car
    compact.ts  suv4.ts  suv2.ts  pickup.ts  truck.ts
  README.md
```

## Public API (used by the game)

```ts
import { vehicleRegistry } from './garage/VehicleRegistry';

vehicleRegistry.getVehicles()   // readonly VehicleDefinition[]
vehicleRegistry.getSelected()   // current car
vehicleRegistry.select(id)      // persist + notify
vehicleRegistry.getColor(id?)   // custom paint or the car's default
vehicleRegistry.setColor(c, id?)// persist + notify
vehicleRegistry.onChange(fn)    // (change) => void, returns unsubscribe
vehicleRegistry.step(±1)        // carousel navigation
```

The registry persists to `localStorage`:
- `3d-pro-park:selected-vehicle`
- `3d-pro-park:vehicle-color`

Every access is wrapped in `try/catch`, so private mode / disabled storage just
means the session forgets the choice instead of crashing.

## Adding a car (3 steps)

1. **Drop the GLB** into `public/assets/models/cars/<NAME>.glb`.
2. **Create a definition** in `src/garage/vehicles/<name>.ts`:

```ts
import type { VehicleDefinition } from './types';

export const hatchSport: VehicleDefinition = {
  id: 'hatch_sport',                 // stable, [a-z0-9_]
  name: 'Hatch Sport',
  modelUrl: '/assets/models/cars/HATCH_SPORT_01.glb',
  bodyMeshName: 'car_body',          // body mesh that receives paint
  wheelNames: { fl: 'wheel_fl', fr: 'wheel_fr', rl: 'wheel_bl', rr: 'wheel_br' },
  lengthM: 4.1,
  widthM: 2.0,
  feel: 'Kısa · çevik',
  defaultColor: '#2563eb',
  colors: ['#2563eb', '#d92b2b', '#2ea44f'],
  order: 7,                          // garage order
};
```

3. **Register it** in `src/garage/VehicleRegistry.ts`:

```ts
import { hatchSport } from './vehicles/hatchSport';
const VEHICLE_LIST = [sport, compact, suv4, suv2, pickup, truck, hatchSport];
```

That is all: the garage carousel, the in-game player car, the traffic pool and
the wheel animation pick it up from the same definitions.

## Required mesh names

| Purpose | Name in the GLB | Notes |
| --- | --- | --- |
| Body (paint) | `car body` / `truck body` | anything matching `/body/` works |
| Wheels | `wheel fl`, `wheel fr`, `wheel bl`, `wheel br` | GLTFLoader turns spaces into `_`; both spellings are accepted |

If a wheel name is missing, the wheel simply gets no steer/roll pivot (the car
still drives). Nothing crashes.

## How orientation / scale / paint are automatic

`src/rendering/RoadCarFactory.ts` is the single loader used by both gameplay and
the garage preview:

1. **Orientation** — the front axle (centre of `wheel_fl`+`wheel_fr`) minus the
   rear axle gives the model's own forward vector; the model is rotated so that
   vector points along local **+X** (the 2D `angle 0` axis). `rotation.y = -angle`
   then aligns it with the physics heading.
2. **Scale** — the rotated bounding box is scaled to the shared 2D footprint
   (78 × 38 units → 7.8 × 3.8 world units). Height stays proportional and is
   clamped to 1.4–2.8 so no model looks stretched.
3. **Pivot** — bounding-box centre → origin, bottom → y = 0, so the car sits on
   the ground and rotates around its middle.
4. **Paint** — the pack's atlas uses flat swatch colours; the factory samples the
   body mesh's UVs to find *that model's* paint swatches and retints only them.
   Tires, glass, lamps and decals keep their authored colours.
5. **Wheels** — a `steerPivot` (yaw) is created on each front wheel and a
   `rollPivot` on every wheel, both at the wheel's bounding-box centre. Geometry
   is re-parented, never cloned.
6. **Collision** — always the fixed 74 × 34 body from `content/roads/levels.ts`,
   independent of the model, so every level stays solvable with every car.

## Tests

```bash
npx vitest run src/garage        # registry contract + GLB presence + wheel names
npx vitest run src/rendering     # wheel rig (steer/roll) unit tests
npm run typecheck && npm test && npm run build
```

The registry test fails if a definition is incomplete, if the GLB is missing
from `public/`, if the wheel names drift from the asset convention, or if the
collision body stops being 74 × 34.
