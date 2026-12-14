import React from 'react';
import { BarChart3 } from 'lucide-react';
import type { ToolId, TrafficCountConfig } from '../types/its';
import { TrafficCountConfigPanel } from './tools/TrafficCountConfigPanel';

interface ToolsSectionProps {
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  trafficConfig: TrafficCountConfig;
  onChangeTrafficConfig: (next: TrafficCountConfig) => void;
  onRunTrafficCount: () => void;
  onResetTrafficConfig: () => void;
  isRunning: boolean;
  progressPct: number;
  hasSource: boolean;
  errorMsg: string | null;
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
];

export const ToolsSection: React.FC<ToolsSectionProps> = ({
  activeTool,
  onSelectTool,
  trafficConfig,
  onChangeTrafficConfig,
  onRunTrafficCount,
  onResetTrafficConfig,
  isRunning,
  progressPct,
  hasSource,
  errorMsg,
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
            onRun={onRunTrafficCount}
            onReset={onResetTrafficConfig}
            isRunning={isRunning}
            progressPct={progressPct}
            hasSource={hasSource}
            errorMsg={errorMsg}
          />
        )}
      </div>
    </section>
  );
};
