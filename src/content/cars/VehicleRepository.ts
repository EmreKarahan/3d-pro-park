import type { VehicleDef } from './types';

/** Source of vehicle definitions (bundled JSON today, remote later). */
export interface VehicleRepository {
  /** All available vehicles. */
  listVehicles(): Promise<VehicleDef[]>;
  /** A single vehicle, or `null` when the id is unknown. */
  getVehicle(vehicleId: string): Promise<VehicleDef | null>;
}
