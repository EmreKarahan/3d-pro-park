import { sport } from './vehicles/sport';
import { compact } from './vehicles/compact';
import { suv4 } from './vehicles/suv4';
import { suv2 } from './vehicles/suv2';
import { pickup } from './vehicles/pickup';
import { truck } from './vehicles/truck';
import type { VehicleDefinition } from './vehicles/types';

/**
 * Vehicle registry — the single list of cars the game and garage know about.
 *
 * **Adding a car:** create `vehicles/<name>.ts`, import it here and add it to
 * `VEHICLE_LIST`. Nothing else needs to change (see
 * `docs/adding-a-vehicle.md`).
 */

/** Every registered car, in garage order. */
const VEHICLE_LIST: readonly VehicleDefinition[] = [
  sport,
  compact,
  suv4,
  suv2,
  pickup,
  truck,
].sort((a, b) => (a.order ?? 99) - (b.order ?? 99));

const STORAGE_SELECTED = '3d-pro-park:selected-vehicle';
const STORAGE_COLOR = '3d-pro-park:vehicle-color';

/**
 * Legacy garage ids (from the JSON vehicle definitions) mapped to registry ids,
 * so players who selected a car before the garage module keep their choice.
 */
const LEGACY_IDS: Readonly<Record<string, string>> = {
  compact_green_sedan: 'compact',
  sport_red: 'sport',
  pickup_tarp: 'pickup',
  truck_cargo: 'truck',
  suv_4door: 'suv4',
  suv_twodoor: 'suv2',
};

export type GarageChangeReason = 'select' | 'color';

export interface GarageChange {
  vehicle: VehicleDefinition;
  color: string;
  reason: GarageChangeReason;
}

type Listener = (change: GarageChange) => void;

function safeGet(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch (error) {
    console.warn('[garage] could not persist', key, error);
  }
}

export class VehicleRegistry {
  private readonly vehicles: readonly VehicleDefinition[];
  private selectedId: string;
  /** Custom paint per vehicle id (persisted as one map). */
  private readonly colors = new Map<string, string>();
  private readonly listeners = new Set<Listener>();

  constructor(vehicles: readonly VehicleDefinition[] = VEHICLE_LIST) {
    this.vehicles = [...vehicles];
    if (this.vehicles.length === 0) {
      throw new Error('[garage] vehicle registry is empty');
    }
    const storedSelectionRaw = safeGet(STORAGE_SELECTED);
    const storedSelection = storedSelectionRaw ? LEGACY_IDS[storedSelectionRaw] ?? storedSelectionRaw : null;
    this.selectedId =
      storedSelection && this.vehicles.some((vehicle) => vehicle.id === storedSelection)
        ? storedSelection
        : this.vehicles[0]!.id;
    if (storedSelectionRaw && storedSelection && storedSelection !== storedSelectionRaw) {
      // Persist the migrated id so the legacy key stops being read.
      safeSet(STORAGE_SELECTED, storedSelection);
    }
    const storedColor = safeGet(STORAGE_COLOR);
    if (storedColor) this.colors.set(this.selectedId, storedColor);
  }

  /** All cars, garage order. */
  getVehicles(): readonly VehicleDefinition[] {
    return this.vehicles;
  }

  getVehicle(id: string): VehicleDefinition | null {
    return this.vehicles.find((vehicle) => vehicle.id === id) ?? null;
  }

  /** Currently selected car. */
  getSelected(): VehicleDefinition {
    return this.getVehicle(this.selectedId) ?? this.vehicles[0]!;
  }

  /** Selected car's paint (custom colour or its default). */
  getColor(id: string = this.selectedId): string {
    return this.colors.get(id) ?? this.getVehicle(id)?.defaultColor ?? '#ffffff';
  }

  /** Index of a car in garage order (-1 when unknown). */
  indexOf(id: string): number {
    return this.vehicles.findIndex((vehicle) => vehicle.id === id);
  }

  /** Cycles the carousel; returns the new selection. */
  step(delta: number): VehicleDefinition {
    const index = this.indexOf(this.selectedId);
    const next = (index + delta + this.vehicles.length) % this.vehicles.length;
    return this.select(this.vehicles[next]!.id);
  }

  /** Selects a car (persisted + listeners fired). */
  select(id: string): VehicleDefinition {
    const vehicle = this.getVehicle(id);
    if (!vehicle) return this.getSelected();
    if (vehicle.id === this.selectedId) return vehicle;
    this.selectedId = vehicle.id;
    safeSet(STORAGE_SELECTED, vehicle.id);
    this.emit({ vehicle, color: this.getColor(vehicle.id), reason: 'select' });
    return vehicle;
  }

  /** Paints a car (defaults to the selected one). */
  setColor(color: string, id: string = this.selectedId): void {
    const vehicle = this.getVehicle(id);
    if (!vehicle) return;
    this.colors.set(id, color);
    if (id === this.selectedId) safeSet(STORAGE_COLOR, color);
    this.emit({ vehicle, color, reason: 'color' });
  }

  /** Subscribes to selection/paint changes; returns an unsubscribe function. */
  onChange(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(change: GarageChange): void {
    for (const listener of this.listeners) {
      try {
        listener(change);
      } catch (error) {
        console.warn('[garage] change listener failed', error);
      }
    }
  }
}

/** Shared registry instance used by the game and the garage screen. */
export const vehicleRegistry = new VehicleRegistry();
