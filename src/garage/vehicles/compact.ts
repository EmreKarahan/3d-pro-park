import type { VehicleDefinition } from './types';

export const compact: VehicleDefinition = {
  id: 'compact',
  nameKey: 'vehicle.compact.name',
  modelUrl: '/assets/models/cars/FREE_CAR_01.glb',
  bodyMeshName: 'car_body',
  wheelNames: { fl: 'wheel_fl', fr: 'wheel_fr', rl: 'wheel_bl', rr: 'wheel_br' },
  lengthM: 3.46,
  widthM: 2.18,
  feelKey: 'vehicle.compact.feel',
  defaultColor: '#2ea44f',
  colors: [
    '#2ea44f',
    '#d92b2b',
    '#2563eb',
    '#f59e0b',
    '#a855f7',
    '#12a4b8',
    '#ec4899',
    '#e5e7eb',
    '#4b5563',
  ],
  order: 2,
};

export default compact;
