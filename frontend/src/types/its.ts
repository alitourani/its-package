export type VideoSourceType = 'upload' | 'mp4-link' | 'preset';

export interface VideoSource {
  type: VideoSourceType;
  label: string;
  /** Playable browser URL (Object URL, HTTP(S) MP4 URL, or bundled preset URL) */
  url: string;
  /** Repo-relative path such as "videos/vid01.mp4" for preset clips */
  repoPath?: string;
  /** File metadata when type === 'upload' */
  fileName?: string;
  fileSizeBytes?: number;
  file?: File;
}

export interface Point2D {
  /** Normalized coordinate in [0, 1] relative to video width */
  x: number;
  /** Normalized coordinate in [0, 1] relative to video height */
  y: number;
}

export type RoiKind = 'polygon';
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

export type VehicleClass = 'car' | 'truck' | 'bus' | 'pedestrian';

export type YoloeModelVariant = 'yoloe-2026-n';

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
  modelVariant: YoloeModelVariant;
  confidenceThreshold: number;
  iouThreshold: number;
  frameStride: 1 | 2 | 5;
  targetClasses: VehicleClass[];
  rois: RoiRegion[];
  maxAgeFrames: number;
  trailLength: number;
  drawTrajectories: boolean;
  maskAlpha: number;
}

export interface LicensePlateConfig {
  modelVariant: YoloeModelVariant;
  confidenceThreshold: number;
  iouThreshold: number;
  frameStride: 1 | 2 | 5;
  targetClasses: VehicleClass[];
  rois: RoiRegion[];
  minAspectRatio: number;
  maxAspectRatio: number;
  minContrast: number;
  minPlateWidthPx: number;
}

export interface LicensePlateDetection {
  id: string;
  trackId: number;
  vehicleClass: VehicleClass;
  roiName: string;
  videoTimeSec: number;
  detectedAt: string;
  contrastScore: number;
  plateImageDataUrl: string;
}

export interface TrackSummary {
  trackId: number;
  vehicleClass: VehicleClass;
  roiName: string;
  framesTracked: number;
  avgConfidence: number;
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
  sourceUrl?: string;
  processedVideoUrl?: string;
  executionMode: 'rest-api' | 'browser-onnx';
  modelName: string;
  rois?: RoiRegion[];
  classBreakdown: ClassCountBreakdown[];
  roiBreakdown: RoiCountBreakdown[];
  trackSummaries?: TrackSummary[];
  licensePlates?: LicensePlateDetection[];
  notes?: string;
}

export interface BackendConnectionConfig {
  mode: 'browser-onnx' | 'api';
  baseUrl: string;
  apiStatus: 'idle' | 'connected' | 'unreachable';
}
