import React from 'react';
import { GitBranch, ScanText } from 'lucide-react';
import type {
  LicensePlateConfig,
  LicensePlateDetection,
  RoiRegion,
  ToolId,
  TrafficAnalysisConfig,
} from '../types/its';
import { LicensePlateConfigPanel } from './tools/LicensePlateConfigPanel';
import { TrafficAnalysisConfigPanel } from './tools/TrafficAnalysisConfigPanel';

interface ToolsSectionProps {
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  analysisConfig: TrafficAnalysisConfig;
  onChangeAnalysisConfig: (next: TrafficAnalysisConfig) => void;
  plateConfig: LicensePlateConfig;
  onChangePlateConfig: (next: LicensePlateConfig) => void;
  onChangeRois: (next: RoiRegion[]) => void;
  onRunTrafficAnalysis: () => void;
  onRunLicensePlate: () => void;
  onResetAnalysisConfig: () => void;
  onResetPlateConfig: () => void;
  isRunning: boolean;
  progressPct: number;
  hasSource: boolean;
  errorMsg: string | null;
  detectedPlates: LicensePlateDetection[];
}

const TOOL_TABS: {
  id: ToolId;
  label: string;
  badgeText: string;
  icon: React.ReactNode;
}[] = [
  {
    id: 'traffic-analysis',
    label: 'Vehicle Tracking and Traffic Analysis',
    badgeText: 'Active',
    icon: <GitBranch size={16} />,
  },
  {
    id: 'license-plate',
    label: 'License plate detection',
    badgeText: 'Active',
    icon: <ScanText size={16} />,
  },
];

export const ToolsSection: React.FC<ToolsSectionProps> = ({
  activeTool,
  onSelectTool,
  analysisConfig,
  onChangeAnalysisConfig,
  plateConfig,
  onChangePlateConfig,
  onChangeRois,
  onRunTrafficAnalysis,
  onRunLicensePlate,
  onResetAnalysisConfig,
  onResetPlateConfig,
  isRunning,
  progressPct,
  hasSource,
  errorMsg,
  detectedPlates,
}) => {
  return (
    <section className="section-card" aria-labelledby="section-tools-title">
      <div className="section-header">
        <div className="section-title-group">
          <span className="section-index">2</span>
          <div>
            <h2 id="section-tools-title" className="section-title">
              Tools &amp; Configuration
            </h2>
            <p className="section-desc">
              Select a computer vision tool tab, tune YOLOE 2026 parameters, and configure polygon ROIs.
            </p>
          </div>
        </div>
      </div>

      {/* Tool Tabs */}
      <div className="tabs-nav" role="tablist" aria-label="ITS Vision Tools">
        {TOOL_TABS.map((tab) => {
          const isActive = activeTool === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`tab-btn ${isActive ? 'active' : ''}`}
              onClick={() => onSelectTool(tab.id)}
            >
              {tab.icon}
              <span>{tab.label}</span>
              <span className="badge badge-lime" style={{ padding: '2px 8px', fontSize: 11 }}>
                {tab.badgeText}
              </span>
            </button>
          );
        })}
      </div>

      <div className="section-body">
        {activeTool === 'traffic-analysis' && (
          <TrafficAnalysisConfigPanel
            config={analysisConfig}
            onChange={onChangeAnalysisConfig}
            onChangeRois={onChangeRois}
            onRun={onRunTrafficAnalysis}
            onReset={onResetAnalysisConfig}
            isRunning={isRunning}
            progressPct={progressPct}
            hasSource={hasSource}
            errorMsg={errorMsg}
          />
        )}

        {activeTool === 'license-plate' && (
          <LicensePlateConfigPanel
            config={plateConfig}
            onChange={onChangePlateConfig}
            onChangeRois={onChangeRois}
            onRun={onRunLicensePlate}
            onReset={onResetPlateConfig}
            isRunning={isRunning}
            progressPct={progressPct}
            hasSource={hasSource}
            errorMsg={errorMsg}
            detectedPlates={detectedPlates}
          />
        )}
      </div>
    </section>
  );
};
