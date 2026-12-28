import React from 'react';
import { BarChart3, GitBranch, ScanText } from 'lucide-react';
import type {
  LicensePlateConfig,
  LicensePlateDetection,
  RoiRegion,
  ToolId,
  TrafficCountConfig,
  VehicleTrackingConfig,
} from '../types/its';
import { LicensePlateConfigPanel } from './tools/LicensePlateConfigPanel';
import { TrafficCountConfigPanel } from './tools/TrafficCountConfigPanel';
import { VehicleTrackingConfigPanel } from './tools/VehicleTrackingConfigPanel';

interface ToolsSectionProps {
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  trafficConfig: TrafficCountConfig;
  onChangeTrafficConfig: (next: TrafficCountConfig) => void;
  trackingConfig: VehicleTrackingConfig;
  onChangeTrackingConfig: (next: VehicleTrackingConfig) => void;
  plateConfig: LicensePlateConfig;
  onChangePlateConfig: (next: LicensePlateConfig) => void;
  onChangeRois: (next: RoiRegion[]) => void;
  onRunTrafficCount: () => void;
  onRunVehicleTracking: () => void;
  onRunLicensePlate: () => void;
  onResetTrafficConfig: () => void;
  onResetTrackingConfig: () => void;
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
    id: 'traffic-count',
    label: 'Traffic Count',
    badgeText: 'Active v1',
    icon: <BarChart3 size={16} />,
  },
  {
    id: 'vehicle-tracking',
    label: 'Vehicle Tracking',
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
  trafficConfig,
  onChangeTrafficConfig,
  trackingConfig,
  onChangeTrackingConfig,
  plateConfig,
  onChangePlateConfig,
  onChangeRois,
  onRunTrafficCount,
  onRunVehicleTracking,
  onRunLicensePlate,
  onResetTrafficConfig,
  onResetTrackingConfig,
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
        {activeTool === 'traffic-count' && (
          <TrafficCountConfigPanel
            config={trafficConfig}
            onChange={onChangeTrafficConfig}
            onChangeRois={onChangeRois}
            onRun={onRunTrafficCount}
            onReset={onResetTrafficConfig}
            isRunning={isRunning}
            progressPct={progressPct}
            hasSource={hasSource}
            errorMsg={errorMsg}
          />
        )}

        {activeTool === 'vehicle-tracking' && (
          <VehicleTrackingConfigPanel
            config={trackingConfig}
            onChange={onChangeTrackingConfig}
            onChangeRois={onChangeRois}
            onRun={onRunVehicleTracking}
            onReset={onResetTrackingConfig}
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
