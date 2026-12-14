export type VideoSourceType = 'upload' | 'youtube' | 'demo';

export interface VideoSource {
  type: VideoSourceType;
  label: string;
  /** Object URL for uploaded videos, or YouTube watch URL */
  url: string;
  /** Extracted 11-char YouTube video ID when type === 'youtube' */
  youtubeId?: string;
  /** File metadata when type === 'upload' */
  fileName?: string;
  fileSizeBytes?: number;
}

export interface Point2D {
  /** Normalized coordinate in [0, 1] relative to video width */
  x: number;
  /** Normalized coordinate in [0, 1] relative to video height */
  y: number;
}

export type RoiKind = 'line' | 'polygon';
export type RoiDirection = 'inbound' | 'outbound' | 'bidirectional';

export interface RoiRegion {
  id: string;
  name: string;
  kind: RoiKind;
  points: Point2D[];
  direction: RoiDirection;
  color: string;
  enabled: boolean;
}

export type VehicleClass =
  | 'car'
  | 'truck'
  | 'bus'
  | 'motorcycle'
  | 'bicycle'
  | 'pedestrian';

export type YoloeModelVariant =
  | 'yoloe-2026-n'
  | 'yoloe-2026-s'
  | 'yoloe-2026-m'
  | 'yoloe-2026-l';

export type ToolId = 'traffic-count' | 'vehicle-tracking' | 'license-plate';

export interface TrafficCountConfig {
  modelVariant: YoloeModelVariant;
  confidenceThreshold: number;
  iouThreshold: number;
  frameStride: 1 | 2 | 5;
  targetClasses: VehicleClass[];
  rois: RoiRegion[];
}

export interface VehicleTrackingConfig {
  trackerAlgorithm: 'bytetrack' | 'botsort' | 'deepocsort';
  maxAgeFrames: number;
  minHits: number;
  drawTrajectories: boolean;
  estimateSpeedKmh: boolean;
}

export interface LicensePlateConfig {
  detectorModel: 'yoloe-2026-lp-s' | 'yoloe-2026-lp-m';
  ocrEngine: 'paddleocr' | 'easyocr' | 'trocr';
  regionFormat: 'international' | 'eu' | 'us';
  minPlateConfidence: number;
  blurPlatesInOutput: boolean;
}

export interface ClassCountBreakdown {
  vehicleClass: VehicleClass;
  inbound: number;
  outbound: number;
  total: number;
  avgConfidence: number;
}

export interface RoiCountBreakdown {
  roiId: string;
  roiName: string;
  kind: RoiKind;
  inbound: number;
  outbound: number;
  total: number;
}

export interface ToolReport {
  id: string;
  toolId: ToolId;
  toolName: string;
  createdAt: string;
  sourceLabel: string;
  sourceType: VideoSourceType;
  executionMode: 'rest-api' | 'demo-simulator';
  modelName: string;
  processingDurationSec: number;
  avgFps: number;
  totalVehicles: number;
  peakFlowPerMin: number;
  classBreakdown: ClassCountBreakdown[];
  roiBreakdown: RoiCountBreakdown[];
  notes?: string;
}

export interface BackendConnectionConfig {
  mode: 'demo' | 'api';
  baseUrl: string;
  apiStatus: 'idle' | 'connected' | 'unreachable';
}
