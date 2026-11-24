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

## Table

| ID | File / path | Type | Author | License | Source / link | Notes |
| -- | ----------- | ---- | ------ | ------- | ------------- | ----- |
| —  | —           | —    | —      | —       | —             | No assets shipped yet (Phase 0 placeholder) |
