import React, { useEffect, useState } from 'react';
import { Header } from './components/Header';
import { ReportSection } from './components/ReportSection';
import { ToolsSection } from './components/ToolsSection';
import { VideoPlayerSection } from './components/VideoPlayerSection';
import {
  checkBackendHealth,
  runLicensePlatePipeline,
  runTrafficCountPipeline,
  runVehicleTrackingPipeline,
} from './services/apiClient';
import type {
  BackendConnectionConfig,
  LicensePlateConfig,
  LicensePlateDetection,
  Point2D,
  RoiRegion,
  ToolId,
  ToolReport,
  TrafficCountConfig,
  VehicleTrackingConfig,
  VideoSource,
} from './types/its';
import { getPresetPlayableUrl, VIDEO_PRESETS } from './utils/videoPresets';

const DEFAULT_TRAFFIC_CONFIG: TrafficCountConfig = {
  modelVariant: 'yoloe-2026-n',
  confidenceThreshold: 0.25,
  iouThreshold: 0.5,
  frameStride: 1,
  targetClasses: ['car', 'truck', 'bus', 'pedestrian'],
  rois: [],
};

const DEFAULT_TRACKING_CONFIG: VehicleTrackingConfig = {
  modelVariant: 'yoloe-2026-n',
  confidenceThreshold: 0.25,
  iouThreshold: 0.5,
  frameStride: 1,
  targetClasses: ['car', 'truck', 'bus', 'pedestrian'],
  rois: [],
  maxAgeFrames: 15,
  trailLength: 30,
  drawTrajectories: true,
  maskAlpha: 0.45,
};

const DEFAULT_PLATE_CONFIG: LicensePlateConfig = {
  modelVariant: 'yoloe-2026-n',
  confidenceThreshold: 0.25,
  iouThreshold: 0.5,
  frameStride: 1,
  targetClasses: ['car', 'truck', 'bus'],
  rois: [],
  minAspectRatio: 1.6,
  maxAspectRatio: 5.5,
  minContrast: 35,
  minPlateWidthPx: 16,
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

  const [sharedRois, setSharedRois] = useState<RoiRegion[]>([]);
  const [trafficConfig, setTrafficConfig] =
    useState<TrafficCountConfig>(DEFAULT_TRAFFIC_CONFIG);
  const [trackingConfig, setTrackingConfig] =
    useState<VehicleTrackingConfig>(DEFAULT_TRACKING_CONFIG);
  const [plateConfig, setPlateConfig] =
    useState<LicensePlateConfig>(DEFAULT_PLATE_CONFIG);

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
        // Keep browser-onnx mode when local Python REST API is not running
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleRoisChange = (nextRois: RoiRegion[]) => {
    setSharedRois(nextRois);
    setTrafficConfig((prev) => ({ ...prev, rois: nextRois }));
    setTrackingConfig((prev) => ({ ...prev, rois: nextRois }));
    setPlateConfig((prev) => ({ ...prev, rois: nextRois }));
    setRunError(null);
  };

  const handleCreateRoi = (points: Point2D[]) => {
    const idx = sharedRois.length + 1;
    const newRoi: RoiRegion = {
      id: `roi-${Date.now()}`,
      name: `ROI Zone ${idx}`,
      kind: 'polygon',
      points,
      direction: 'bidirectional',
      color: '#65a30d',
      enabled: true,
    };
    handleRoisChange([...sharedRois, newRoi]);
  };

  const executePipeline = async (runFn: () => Promise<ToolReport>, fallbackErr: string) => {
    if (!source) return;
    setIsRunning(true);
    setProgressPct(0);
    setRunError(null);
    try {
      const report = await runFn();
      setReports((prev) => [report, ...prev]);
      setSelectedReportId(report.id);
    } catch (err) {
      setRunError(err instanceof Error ? err.message : fallbackErr);
    } finally {
      setIsRunning(false);
    }
  };

  const handleRunTrafficCount = () =>
    executePipeline(
      () =>
        runTrafficCountPipeline({
          mode: backend.mode,
          baseUrl: backend.baseUrl,
          source: source!,
          config: { ...trafficConfig, rois: sharedRois },
          onProgress: setProgressPct,
        }),
      'Failed to run Traffic Count pipeline.'
    );

  const handleRunVehicleTracking = () =>
    executePipeline(
      () =>
        runVehicleTrackingPipeline({
          mode: backend.mode,
          baseUrl: backend.baseUrl,
          source: source!,
          config: { ...trackingConfig, rois: sharedRois },
          onProgress: setProgressPct,
        }),
      'Failed to run Vehicle Tracking pipeline.'
    );

  const handleRunLicensePlate = () =>
    executePipeline(
      () =>
        runLicensePlatePipeline({
          mode: backend.mode,
          baseUrl: backend.baseUrl,
          source: source!,
          config: { ...plateConfig, rois: sharedRois },
          onProgress: setProgressPct,
        }),
      'Failed to run License plate detection pipeline.'
    );

  const handleSelectTool = (tool: ToolId) => {
    setActiveTool(tool);
    setRunError(null);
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

  const latestPlateReport = reports.find((r) => r.toolId === 'license-plate');
  const detectedPlates: LicensePlateDetection[] = latestPlateReport?.licensePlates ?? [];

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
              rois={sharedRois}
              onCreateRoi={handleCreateRoi}
            />
          </div>

          {/* Section 2: Tabbed Tools & Configuration */}
          <div className="section-frame">
            <ToolsSection
              activeTool={activeTool}
              onSelectTool={handleSelectTool}
              trafficConfig={{ ...trafficConfig, rois: sharedRois }}
              onChangeTrafficConfig={setTrafficConfig}
              trackingConfig={{ ...trackingConfig, rois: sharedRois }}
              onChangeTrackingConfig={setTrackingConfig}
              plateConfig={{ ...plateConfig, rois: sharedRois }}
              onChangePlateConfig={setPlateConfig}
              onChangeRois={handleRoisChange}
              onRunTrafficCount={handleRunTrafficCount}
              onRunVehicleTracking={handleRunVehicleTracking}
              onRunLicensePlate={handleRunLicensePlate}
              onResetTrafficConfig={() =>
                setTrafficConfig({ ...DEFAULT_TRAFFIC_CONFIG, rois: sharedRois })
              }
              onResetTrackingConfig={() =>
                setTrackingConfig({ ...DEFAULT_TRACKING_CONFIG, rois: sharedRois })
              }
              onResetPlateConfig={() =>
                setPlateConfig({ ...DEFAULT_PLATE_CONFIG, rois: sharedRois })
              }
              isRunning={isRunning}
              progressPct={progressPct}
              hasSource={Boolean(source)}
              errorMsg={runError}
              detectedPlates={detectedPlates}
            />
          </div>

          {/* Section 3: Pipeline Output */}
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
        <div className="app-container app-footer-inner">
          <span>© {new Date().getFullYear()} Ali Tourani · its-package</span>
          <a
            href="https://github.com/alitourani/its-package"
            target="_blank"
            rel="noopener noreferrer"
            className="app-footer-link"
          >
            GitHub Repository
          </a>
        </div>
      </footer>
    </div>
  );
};

export default App;
