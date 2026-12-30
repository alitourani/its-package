import type { VehicleClass, YoloeModelVariant } from '../../types/its';

export const VEHICLE_CLASS_OPTIONS: { id: VehicleClass; label: string }[] = [
  { id: 'car', label: 'Car' },
  { id: 'truck', label: 'Truck' },
  { id: 'bus', label: 'Bus' },
  { id: 'pedestrian', label: 'Pedestrian' },
];

export const MODEL_OPTIONS: { id: YoloeModelVariant; label: string }[] = [
  { id: 'yoloe-2026-n', label: 'YOLOE 2026 Nano (Web ONNX & Python)' },
];

export const STRIDE_OPTIONS: { value: 1 | 2 | 5; label: string }[] = [
  { value: 1, label: '1x (per frame)' },
  { value: 2, label: '2x' },
  { value: 5, label: '5x' },
];
