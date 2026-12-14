import type { ToolReport, TrafficCountConfig, VideoSource } from '../types/its';
import { simulateTrafficCountReport } from './demoSimulator';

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

/**
 * Executes the Traffic Count pipeline via REST API when connected,
 * or via the local Demo Simulator when in demo mode.
 */
export async function runTrafficCountPipeline(params: {
  mode: 'demo' | 'api';
  baseUrl: string;
  source: VideoSource;
  config: TrafficCountConfig;
  onProgress?: (pct: number) => void;
}): Promise<ToolReport> {
  const { mode, baseUrl, source, config, onProgress } = params;

  if (mode === 'demo') {
    return simulateTrafficCountReport(source, config, onProgress);
  }

  onProgress?.(20);
  const cleanUrl = baseUrl.replace(/\/+$/, '');

  let response: Response;
  if (source.type === 'upload' && source.file) {
    const formData = new FormData();
    formData.append('file', source.file);
    formData.append('config_json', JSON.stringify(config));
    formData.append('source_label', source.label);

    response = await fetch(`${cleanUrl}/api/v1/pipelines/traffic-count/upload`, {
      method: 'POST',
      body: formData,
    });
  } else {
    response = await fetch(`${cleanUrl}/api/v1/pipelines/traffic-count`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: {
          type: source.type,
          label: source.label,
          url: source.url,
          youtubeId: source.youtubeId,
          fileName: source.fileName,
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
