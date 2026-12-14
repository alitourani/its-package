import React, { useState } from 'react';
import { Header } from './components/Header';
import { ReportSection } from './components/ReportSection';
import { ToolsSection } from './components/ToolsSection';
import { VideoPlayerSection } from './components/VideoPlayerSection';
import { runTrafficCountPipeline } from './services/apiClient';
import { YOUTUBE_PRESETS } from './utils/youtube';
import type {
  BackendConnectionConfig,
  LicensePlateConfig,
  Point2D,
  RoiRegion,
  ToolId,
  ToolReport,
  TrafficCountConfig,
  VehicleTrackingConfig,
  VideoSource,
} from './types/its';

const DEFAULT_TRAFFIC_CONFIG: TrafficCountConfig = {
  modelVariant: 'yoloe-2026-s',
  confidenceThreshold: 0.45,
  iouThreshold: 0.5,
  frameStride: 1,
  targetClasses: ['car', 'truck', 'bus', 'motorcycle'],
  rois: [
    {
      id: 'roi-default-line',
      name: 'Main Highway Gate',
      kind: 'line',
      points: [
        { x: 0.48, y: 0.16 },
        { x: 0.48, y: 0.84 },
      ],
      direction: 'bidirectional',
      color: '#ff6b00',
      enabled: true,
    },
  ],
};

const DEFAULT_TRACKING_CONFIG: VehicleTrackingConfig = {
  trackerAlgorithm: 'bytetrack',
  maxAgeFrames: 30,
  minHits: 3,
  drawTrajectories: true,
  estimateSpeedKmh: false,
};

const DEFAULT_PLATE_CONFIG: LicensePlateConfig = {
  detectorModel: 'yoloe-2026-lp-s',
  ocrEngine: 'paddleocr',
  regionFormat: 'international',
  minPlateConfidence: 0.55,
  blurPlatesInOutput: false,
};

export const App: React.FC = () => {
  const [backend, setBackend] = useState<BackendConnectionConfig>({
    mode: 'demo',
    baseUrl: 'http://localhost:8000',
    apiStatus: 'idle',
  });

  const [source, setSource] = useState<VideoSource | null>({
    type: 'youtube',
    label: YOUTUBE_PRESETS[0].label,
    url: YOUTUBE_PRESETS[0].url,
    youtubeId: YOUTUBE_PRESETS[0].id,
  });
  const [activeTool, setActiveTool] = useState<ToolId>('traffic-count');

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

  const handleCreateRoi = (kind: 'line' | 'polygon', points: Point2D[]) => {
    const idx = trafficConfig.rois.length + 1;
    const newRoi: RoiRegion = {
      id: `roi-${Date.now()}`,
      name: kind === 'line' ? `Counting Line ${idx}` : `ROI Zone ${idx}`,
      kind,
      points,
      direction: 'bidirectional',
      color: kind === 'line' ? '#ff6b00' : '#65a30d',
      enabled: true,
    };
    setTrafficConfig((prev) => ({
      ...prev,
      rois: [...prev.rois, newRoi],
    }));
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

          {/* Section 2: Tabbed Processing Tools & Configurations */}
          <div className="section-frame">
            <ToolsSection
              activeTool={activeTool}
              onSelectTool={setActiveTool}
              trafficConfig={trafficConfig}
              onChangeTrafficConfig={setTrafficConfig}
              trackingConfig={trackingConfig}
              onChangeTrackingConfig={setTrackingConfig}
              plateConfig={plateConfig}
              onChangePlateConfig={setPlateConfig}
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
            Frontend: React + TypeScript · Planned Backend: Modular Python + YOLOE 2026 + REST API
          </span>
        </div>
      </footer>
    </div>
  );
};

export default App;
