import type { VehicleDefinition } from './types';

export const suv4: VehicleDefinition = {
  id: 'suv4',
  name: '4 Kapı SUV',
  modelUrl: '/assets/models/cars/SUV_4DOOR_01.glb',
  bodyMeshName: 'car_body',
  wheelNames: { fl: 'wheel_fl', fr: 'wheel_fr', rl: 'wheel_bl', rr: 'wheel_br' },
  lengthM: 4.85,
  widthM: 2.26,
  feel: 'Geniş · orta çeviklik',
  defaultColor: '#4f6fa8',
  colors: ['#4f6fa8', '#d92b2b', '#2ea44f', '#2563eb', '#e5e7eb', '#4b5563', '#c2803a'],
  order: 3,
};

export default suv4;
