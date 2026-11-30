import type { VehicleDefinition } from './types';

export const pickup: VehicleDefinition = {
  id: 'pickup',
  nameKey: 'vehicle.pickup.name',
  modelUrl: '/assets/models/cars/FREE_PICKUP_TARP_01.glb',
  bodyMeshName: 'truck_body',
  wheelNames: { fl: 'wheel_fl', fr: 'wheel_fr', rl: 'wheel_bl', rr: 'wheel_br' },
  lengthM: 4.3,
  widthM: 2.18,
  feelKey: 'vehicle.pickup.feel',
  defaultColor: '#12a4b8',
  colors: ['#12a4b8', '#c2803a', '#2ea44f', '#d92b2b', '#e5e7eb', '#4b5563'],
  order: 5,
};

export default pickup;
