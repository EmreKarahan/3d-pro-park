/**
 * One vehicle definition = one data file.
 *
 * Adding a car never touches game code: drop the GLB into `public/assets/`,
 * add a definition file under `vehicles/`, and register it in
 * `VehicleRegistry.ts`. See `docs/adding-a-vehicle.md`.
 */

/** Wheel node names inside the GLB (any missing one is auto-detected). */
export interface VehicleWheelNames {
  fl: string;
  fr: string;
  rl: string;
  rr: string;
}

export interface VehicleDefinition {
  /** Stable id used by storage, engine and the registry. */
  id: string;
  /** i18n key of the display name (`vehicle.<id>.name`). */
  nameKey: string;
  /** GLB path under `public/` (leading slash). */
  modelUrl: string;
  /**
   * Mesh/material name of the body that receives paint. The palette recolor
   * auto-detects the actual swatches from this mesh's UVs.
   */
  bodyMeshName: string;
  wheelNames: VehicleWheelNames;
  /** Real-world dimensions in metres (shown in the garage + docs). */
  lengthM: number;
  widthM: number;
  /** i18n key of the one-line driving character (`vehicle.<id>.feel`). */
  feelKey: string;
  defaultColor: string;
  /** Paint palette offered for this car. */
  colors: readonly string[];
  /** Extra brake-light offsets in world units (optional per model). */
  brakeLightOffsets?: { x?: number; y?: number; z?: number };
  /** Sort order in the garage carousel (lower = first). */
  order?: number;
}
