import type { VehicleDefinition } from './types';

/** Shared palette; each car may point at its own subset. */
const PALETTE = [
  '#d92b2b',
  '#2ea44f',
  '#2563eb',
  '#f59e0b',
  '#a855f7',
  '#12a4b8',
  '#ec4899',
  '#e5e7eb',
  '#4b5563',
  '#c2803a',
] as const;

export const sport: VehicleDefinition = {
  id: 'sport',
  nameKey: 'vehicle.sport.name',
  modelUrl: '/assets/models/cars/SPORT_CAR_01.glb',
  bodyMeshName: 'car_body',
  wheelNames: { fl: 'wheel_fl', fr: 'wheel_fr', rl: 'wheel_bl', rr: 'wheel_br' },
  lengthM: 4.42,
  widthM: 2.24,
  feelKey: 'vehicle.sport.feel',
  defaultColor: '#d92b2b',
  colors: PALETTE,
  order: 1,
};

export default sport;
