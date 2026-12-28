import type {
  ToolReport,
  TrafficCountConfig,
  VehicleTrackingConfig,
  LicensePlateConfig,
  VideoSource,
} from '../types/its';
import {
  runBrowserOnnxLicensePlate,
  runBrowserOnnxTrafficCount,
  runBrowserOnnxVehicleTracking,
} from './browserOnnxPipeline';

export interface HealthResponse {
  status: 'ok';
  engine: string;
  version: string;
  pythonVersion?: string;
}

/**
 * Checks whether the Python FastAPI YOLOE-2026 backend is reachable.
 */
export async function checkBackendHealth(baseUrl: string): Promise<HealthResponse> {
  const cleanUrl = baseUrl.replace(/\/+$/, '');
  const response = await fetch(`${cleanUrl}/api/v1/health`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Health check failed with status ${response.status}`);
  }
  return (await response.json()) as HealthResponse;
}

async function parseErrorDetail(response: Response): Promise<string> {
  const errText = await response.text();
  try {
    const parsed = JSON.parse(errText) as { detail?: string; error?: string };
    if (parsed.detail) return parsed.detail;
  } catch {
    // Plain text response fallback
  }
  return errText || `Backend API error (${response.status})`;
}

async function submitPipelineToRestApi<TConfig>(params: {
  endpoint: string;
  baseUrl: string;
  source: VideoSource;
  config: TConfig;
  onProgress?: (pct: number) => void;
}): Promise<ToolReport> {
  const { endpoint, baseUrl, source, config, onProgress } = params;
  onProgress?.(20);
  const cleanUrl = baseUrl.replace(/\/+$/, '');

  let response: Response;
  if (source.type === 'upload' && source.file) {
    const formData = new FormData();
    formData.append('file', source.file);
    formData.append('config_json', JSON.stringify(config));
    formData.append('source_label', source.label);

    response = await fetch(`${cleanUrl}${endpoint}/upload`, {
      method: 'POST',
      body: formData,
    });
  } else {
    response = await fetch(`${cleanUrl}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: {
          type: source.type,
          label: source.label,
          url: source.url,
          fileName: source.repoPath || source.fileName,
        },
        config,
      }),
    });
  }

  if (!response.ok) {
    const detail = await parseErrorDetail(response);
    throw new Error(detail);
  }

  onProgress?.(100);
  return (await response.json()) as ToolReport;
}

/**
 * Executes the Traffic Count pipeline via Browser ONNX or Python REST API.
 */
export async function runTrafficCountPipeline(params: {
  mode: 'browser-onnx' | 'api';
  baseUrl: string;
  source: VideoSource;
  config: TrafficCountConfig;
  onProgress?: (pct: number) => void;
}): Promise<ToolReport> {
  if (params.mode === 'browser-onnx') {
    return runBrowserOnnxTrafficCount(params.source, params.config, params.onProgress);
  }
  return submitPipelineToRestApi({
    endpoint: '/api/v1/pipelines/traffic-count',
    ...params,
  });
}

/**
 * Executes the Vehicle Tracking (segmentation masks + track paths) pipeline
 * via Browser ONNX or Python REST API.
 */
export async function runVehicleTrackingPipeline(params: {
  mode: 'browser-onnx' | 'api';
  baseUrl: string;
  source: VideoSource;
  config: VehicleTrackingConfig;
  onProgress?: (pct: number) => void;
}): Promise<ToolReport> {
  if (params.mode === 'browser-onnx') {
    return runBrowserOnnxVehicleTracking(params.source, params.config, params.onProgress);
  }
  return submitPipelineToRestApi({
    endpoint: '/api/v1/pipelines/vehicle-tracking',
    ...params,
  });
}

/**
 * Executes the License Plate Detection pipeline (classical contrast/rectangle
 * localization inside ROI-tracked vehicle segmentation masks).
 */
export async function runLicensePlatePipeline(params: {
  mode: 'browser-onnx' | 'api';
  baseUrl: string;
  source: VideoSource;
  config: LicensePlateConfig;
  onProgress?: (pct: number) => void;
}): Promise<ToolReport> {
  if (params.mode === 'browser-onnx') {
    return runBrowserOnnxLicensePlate(params.source, params.config, params.onProgress);
  }
  return submitPipelineToRestApi({
    endpoint: '/api/v1/pipelines/license-plate',
    ...params,
  });
}
