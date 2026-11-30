import type { VehicleDefinition } from './types';

export const truck: VehicleDefinition = {
  id: 'truck',
  nameKey: 'vehicle.truck.name',
  modelUrl: '/assets/models/cars/FREE_TRUCK_01.glb',
  bodyMeshName: 'truck_body',
  wheelNames: { fl: 'wheel_fl', fr: 'wheel_fr', rl: 'wheel_bl', rr: 'wheel_br' },
  lengthM: 7.58,
  widthM: 3.23,
  feelKey: 'vehicle.truck.feel',
  defaultColor: '#c2803a',
  colors: ['#c2803a', '#d92b2b', '#2563eb', '#e5e7eb', '#4b5563'],
  order: 6,
};

export default truck;
