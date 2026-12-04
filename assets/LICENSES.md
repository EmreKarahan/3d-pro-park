# Asset licenses

Every shipped runtime asset (model, texture, audio, UI, font) must have exactly
one row here **before** it is committed. Builds containing an asset without a
row are considered failing builds.

## Policy

- Allowed licenses: CC0, CC-BY, CC-BY-SA (with attribution note), OFL, MIT, or
  a written commercial license. No NC / ND / "unknown" assets for shipping.
- `Source` must be a resolvable URL or a purchase/vendor reference.
- `Author` is the creator, not the uploader (if they differ, note both).
- Keep the row even if the asset is later replaced (mark `removed`).
- Licenses are stored in the app (`licenses` screen, later phase) by parsing
  this table, so keep the format stable.

## Shipped vehicles / props (MVP)

All rows below: source = **"FREE car asset pack (Sport/Free/SUV), converted to
GLB in Blender"**.

| ID | File / path | Type | Author | License | Source / link | Notes |
| -- | ----------- | ---- | ------ | ------- | ------------- | ----- |
| `car_hero` | `public/assets/models/cars/SPORT_CAR_01.glb` | model (vehicle) | FREE car asset pack | **REDISTRIBUTION CONDITION: VERIFY BEFORE SHIPPING.** Pack obtained from the Unity Asset Store / free pack. If the pack forbids redistribution (or its terms are unclear), replace with a CC0 model (Kenney / Quaternius) before store submission. | FREE car asset pack (Sport), converted to GLB in Blender | Used as the hero car (`sport_red.json` → `car_hero`). 372 KB. |
| `car_compact` | `public/assets/models/cars/FREE_CAR_01.glb` | model (vehicle) | FREE car asset pack | **REDISTRIBUTION CONDITION: VERIFY BEFORE SHIPPING.** Same condition as above: confirm the pack allows redistribution in a shipped app; otherwise swap to a CC0 model (Kenney / Quaternius). | FREE car asset pack (Free), converted to GLB in Blender | Second car (`compact_green_sedan.json` → `car_compact`). 274 KB. |
| `prop_parked_sedan` | `public/assets/models/props/SUV_CAR_01.glb` | model (prop) | FREE car asset pack | **REDISTRIBUTION CONDITION: VERIFY BEFORE SHIPPING.** Same condition as above; swap to CC0 if redistribution is not allowed. | FREE car asset pack (SUV), converted to GLB in Blender | Parked-car prop in map data. 443 KB. |

### Present on disk but NOT used in the MVP build

Kept in the repo for the future garage phase; not referenced by any manifest
entry or map, so they are not loaded at runtime.

| ID | File / path | Type | Author | License | Source / link | Notes |
| -- | ----------- | ---- | ------ | ------- | ------------- | ----- |
| — | `public/assets/models/cars/FREE_PICKUP_TARP_01.glb` | model (vehicle) | FREE car asset pack | **REDISTRIBUTION CONDITION: VERIFY BEFORE SHIPPING.** | FREE car asset pack, converted to GLB in Blender | Garage phase only. 377 KB. |
| — | `public/assets/models/cars/FREE_TRUCK_01.glb` | model (vehicle) | FREE car asset pack | **REDISTRIBUTION CONDITION: VERIFY BEFORE SHIPPING.** | FREE car asset pack, converted to GLB in Blender | Garage phase only. 321 KB. |
| — | `public/assets/models/cars/SUV_4DOOR_01.glb` | model (vehicle) | FREE car asset pack | **REDISTRIBUTION CONDITION: VERIFY BEFORE SHIPPING.** | FREE car asset pack, converted to GLB in Blender | Garage phase only. 458 KB. |

## Shipped audio (MVP)

| ID | File / path | Type | Author | License | Source / link | Notes |
| -- | ----------- | ---- | ------ | ------- | ------------- | ----- |
| `snd_horn` | `public/assets/audio/dragon-studio-car-honk-386166.mp3` | audio (horn) | DRAGON-STUDIO | **Pixabay Content License** (free for commercial/personal use; attribution optional) | <https://pixabay.com/sound-effects/film-special-effects-car-honk-386166/> | Shared by every vehicle, ~1 s, MP3 35 KB. |

### Not shipped yet (placeholders stay `true` in the manifest)

| ID | Expected path | Type | Status |
| -- | ------------- | ---- | ------ |
| `tex_ground_asphalt` | `public/assets/textures/ground/asphalt_512.jpg` | texture | Missing — solid color + grid fallback. |
| `snd_engine_hero` | `public/assets/audio/snd_engine_hero.ogg` | audio (loop) | audio pending — game runs silently. |

---

## ⚠️ DISTRIBUTION WARNING (read before shipping)

> **REDISTRIBUTION CONDITION: VERIFY BEFORE SHIPPING.**
>
> The three GLBs used by the MVP come from a "FREE car asset pack" acquired via
> the Unity Asset Store / a free pack. **Store licences frequently forbid
> redistribution of raw asset files**, which is what shipping a web build does.
> Before any store submission:
>
> 1. Read the pack's licence text and confirm commercial use **and**
>    redistribution inside a game build are allowed.
> 2. If redistribution is not allowed (or the terms are unclear), **swap the
>    models for CC0 assets** (e.g. Kenney or Quaternius) and update the paths
>    above — no code changes are needed (manifest only).
> 3. Record the licence text / receipt next to this file.
>
> This note must stay in this file until every row is verified.
