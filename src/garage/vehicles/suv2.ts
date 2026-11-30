import type { VehicleDefinition } from './types';

export const suv2: VehicleDefinition = {
  id: 'suv2',
  nameKey: 'vehicle.suv2.name',
  modelUrl: '/assets/models/props/SUV_CAR_01.glb',
  bodyMeshName: 'car_body',
  wheelNames: { fl: 'wheel_fl', fr: 'wheel_fr', rl: 'wheel_bl', rr: 'wheel_br' },
  lengthM: 4.45,
  widthM: 2.33,
  feelKey: 'vehicle.suv2.feel',
  defaultColor: '#94852b',
  colors: ['#94852b', '#2ea44f', '#d92b2b', '#2563eb', '#4b5563', '#e5e7eb'],
  order: 4,
};

export default suv2;
