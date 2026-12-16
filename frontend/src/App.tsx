import React, { useEffect, useState } from 'react';
import { Header } from './components/Header';
import { ReportSection } from './components/ReportSection';
import { ToolsSection } from './components/ToolsSection';
import { VideoPlayerSection } from './components/VideoPlayerSection';
import { checkBackendHealth, runTrafficCountPipeline } from './services/apiClient';
import type {
  BackendConnectionConfig,
  Point2D,
  RoiRegion,
  ToolId,
  ToolReport,
  TrafficCountConfig,
  VideoSource,
} from './types/its';
import { getPresetPlayableUrl, VIDEO_PRESETS } from './utils/videoPresets';

const DEFAULT_TRAFFIC_CONFIG: TrafficCountConfig = {
  modelVariant: 'yoloe-2026-n',
  confidenceThreshold: 0.25,
  iouThreshold: 0.5,
  frameStride: 1,
  targetClasses: ['car', 'truck', 'bus', 'motorcycle'],
  rois: [],
};

export const App: React.FC = () => {
  const [backend, setBackend] = useState<BackendConnectionConfig>({
    mode: 'browser-onnx',
    baseUrl: 'http://localhost:8000',
    apiStatus: 'idle',
  });

  const [source, setSource] = useState<VideoSource | null>({
    type: 'preset',
    label: `${VIDEO_PRESETS[0].label} (${VIDEO_PRESETS[0].repoPath})`,
    url: getPresetPlayableUrl(VIDEO_PRESETS[0].repoPath),
    repoPath: VIDEO_PRESETS[0].repoPath,
    fileName: VIDEO_PRESETS[0].repoPath,
  });
  const [activeTool, setActiveTool] = useState<ToolId>('traffic-count');

  const [trafficConfig, setTrafficConfig] =
    useState<TrafficCountConfig>(DEFAULT_TRAFFIC_CONFIG);

  const [isRunning, setIsRunning] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [runError, setRunError] = useState<string | null>(null);

  const [reports, setReports] = useState<ToolReport[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    checkBackendHealth(backend.baseUrl)
      .then(() => {
        if (!cancelled) {
          setBackend((prev) => ({ ...prev, mode: 'api', apiStatus: 'connected' }));
        }
      })
      .catch(() => {
        // Keep demo mode when local Python REST API is not running
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCreateRoi = (points: Point2D[]) => {
    const idx = trafficConfig.rois.length + 1;
    const newRoi: RoiRegion = {
      id: `roi-${Date.now()}`,
      name: `ROI Zone ${idx}`,
      kind: 'polygon',
      points,
      direction: 'bidirectional',
      color: '#65a30d',
      enabled: true,
    };
    setTrafficConfig((prev) => ({
      ...prev,
      rois: [...prev.rois, newRoi],
    }));
    setRunError(null);
    setActiveTool('traffic-count');
  };

  const handleRunTrafficCount = async () => {
    if (!source) return;
    setIsRunning(true);
    setProgressPct(0);
    setRunError(null);

    try {
      const report = await runTrafficCountPipeline({
        mode: backend.mode,
        baseUrl: backend.baseUrl,
        source,
        config: trafficConfig,
        onProgress: setProgressPct,
      });
      setReports((prev) => [report, ...prev]);
      setSelectedReportId(report.id);
    } catch (err) {
      setRunError(
        err instanceof Error ? err.message : 'Failed to run Traffic Count pipeline.'
      );
    } finally {
      setIsRunning(false);
    }
  };

  const handleDeleteReport = (id: string) => {
    setReports((prev) => {
      const next = prev.filter((r) => r.id !== id);
      if (selectedReportId === id) {
        setSelectedReportId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const handleClearReports = () => {
    setReports([]);
    setSelectedReportId(null);
  };

  return (
    <div className="app-shell">
      <Header backend={backend} onChangeBackend={setBackend} />

      <main className="main-content">
        <div className="app-container" style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          {/* Section 1: Big Video Player on Top */}
          <div className="section-frame">
            <VideoPlayerSection
              source={source}
              onSelectSource={setSource}
              rois={trafficConfig.rois}
              onCreateRoi={handleCreateRoi}
            />
          </div>

          {/* Section 2: Tabbed Tools & Configuration */}
          <div className="section-frame">
            <ToolsSection
              activeTool={activeTool}
              onSelectTool={setActiveTool}
              trafficConfig={trafficConfig}
              onChangeTrafficConfig={setTrafficConfig}
              onRunTrafficCount={handleRunTrafficCount}
              onResetTrafficConfig={() => setTrafficConfig(DEFAULT_TRAFFIC_CONFIG)}
              isRunning={isRunning}
              progressPct={progressPct}
              hasSource={Boolean(source)}
              errorMsg={runError}
            />
          </div>

          {/* Section 3: Reports & Export */}
          <div className="section-frame">
            <ReportSection
              reports={reports}
              selectedReportId={selectedReportId}
              onSelectReport={setSelectedReportId}
              onDeleteReport={handleDeleteReport}
              onClearAll={handleClearReports}
            />
          </div>
        </div>
      </main>

      <footer className="app-footer">
        <div
          className="app-container"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <span>
            <strong>its-package</strong> · Vision-Based Intelligent Transportation System
          </span>
          <span>
            Frontend: React + TypeScript + ONNX Web (YOLOE-26n) · Local Backend: Python 3.14 + FastAPI
          </span>
        </div>
      </footer>
    </div>
  );
};

export default App;
