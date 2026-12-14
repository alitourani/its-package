import React from 'react';
import { GitBranch } from 'lucide-react';
import type { VehicleTrackingConfig } from '../../types/its';

interface VehicleTrackingConfigPanelProps {
  config: VehicleTrackingConfig;
  onChange: (next: VehicleTrackingConfig) => void;
}

export const VehicleTrackingConfigPanel: React.FC<VehicleTrackingConfigPanelProps> = ({
  config,
  onChange,
}) => {
  return (
    <div className="config-grid">
      <div className="col-span-12">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-primary-soft)',
            border: '1px solid var(--color-primary-border)',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <GitBranch size={18} color="#ff6b00" />
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-strong)' }}>
                Modular Pipeline Slot — Vehicle Multi-Object Tracking (v2 Roadmap)
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 300, color: 'var(--text-secondary)' }}>
                Configuration schema is ready to bind to the standalone Python{' '}
                <code>its_package.tracking</code> module and REST endpoint{' '}
                <code>/api/v1/pipelines/vehicle-tracking</code>.
              </div>
            </div>
          </div>
          <span className="badge badge-orange">Planned Integration</span>
        </div>
      </div>

      <div className="subpanel col-span-6">
        <h3 className="subpanel-title">Tracker Association Settings</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label className="field-label" htmlFor="tracker-algo">
              Multi-Object Tracker Algorithm
            </label>
            <select
              id="tracker-algo"
              className="select-input"
              value={config.trackerAlgorithm}
              onChange={(e) =>
                onChange({
                  ...config,
                  trackerAlgorithm: e.target.value as VehicleTrackingConfig['trackerAlgorithm'],
                })
              }
            >
              <option value="bytetrack">ByteTrack (High FPS / Occlusion Robust)</option>
              <option value="botsort">BoT-SORT (Camera Motion + Re-ID)</option>
              <option value="deepocsort">DeepOC-SORT (Appearance + Velocity)</option>
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <label className="field-label" htmlFor="max-age">
                Max Lost Track Age (Frames)
              </label>
              <input
                id="max-age"
                type="number"
                min={1}
                max={180}
                className="text-input"
                value={config.maxAgeFrames}
                onChange={(e) =>
                  onChange({ ...config, maxAgeFrames: Math.max(1, Number(e.target.value)) })
                }
              />
            </div>

            <div>
              <label className="field-label" htmlFor="min-hits">
                Min Confirmation Hits
              </label>
              <input
                id="min-hits"
                type="number"
                min={1}
                max={15}
                className="text-input"
                value={config.minHits}
                onChange={(e) =>
                  onChange({ ...config, minHits: Math.max(1, Number(e.target.value)) })
                }
              />
            </div>
          </div>
        </div>
      </div>

      <div className="subpanel col-span-6">
        <h3 className="subpanel-title">Trajectory &amp; Kinematic Options</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={config.drawTrajectories}
              onChange={(e) => onChange({ ...config, drawTrajectories: e.target.checked })}
              style={{ accentColor: '#ff6b00' }}
            />
            <span>Render vehicle motion trajectory tails on output frames</span>
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={config.estimateSpeedKmh}
              onChange={(e) => onChange({ ...config, estimateSpeedKmh: e.target.checked })}
              style={{ accentColor: '#65a30d' }}
            />
            <span>Estimate vehicle speed (km/h) using homography ROI calibration</span>
          </label>
        </div>
      </div>
    </div>
  );
};
