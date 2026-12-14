import type { ToolReport, TrafficCountConfig, VideoSource } from '../types/its';
import { simulateTrafficCountReport } from './demoSimulator';

export interface HealthResponse {
  status: 'ok';
  engine: string;
  version: string;
}

/**
 * Checks whether the Python FastAPI/Flask YOLOE-2026 backend is reachable.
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
  const response = await fetch(`${cleanUrl}/api/v1/pipelines/traffic-count`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: {
        type: source.type,
        label: source.label,
        url: source.type === 'youtube' ? source.url : undefined,
        fileName: source.fileName,
      },
      config,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Backend API error (${response.status}): ${errText || 'Unknown error'}`);
  }

  onProgress?.(100);
  return (await response.json()) as ToolReport;
}
