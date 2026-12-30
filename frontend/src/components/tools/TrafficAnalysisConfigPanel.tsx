import React from 'react';
import { Play, RotateCcw } from 'lucide-react';
import type {
  RoiRegion,
  TrafficAnalysisConfig,
  VehicleClass,
  YoloeModelVariant,
} from '../../types/its';
import { RoiListPanel } from './RoiListPanel';
import {
  MODEL_OPTIONS,
  STRIDE_OPTIONS,
  VEHICLE_CLASS_OPTIONS,
} from './toolOptions';

interface TrafficAnalysisConfigPanelProps {
  config: TrafficAnalysisConfig;
  onChange: (next: TrafficAnalysisConfig) => void;
  onChangeRois: (next: RoiRegion[]) => void;
  onRun: () => void;
  onReset: () => void;
  isRunning: boolean;
  progressPct: number;
  hasSource: boolean;
  errorMsg: string | null;
}

export const TrafficAnalysisConfigPanel: React.FC<TrafficAnalysisConfigPanelProps> = ({
  config,
  onChange,
  onChangeRois,
  onRun,
  onReset,
  isRunning,
  progressPct,
  hasSource,
  errorMsg,
}) => {
  const toggleClass = (cls: VehicleClass) => {
    const exists = config.targetClasses.includes(cls);
    const nextClasses = exists
      ? config.targetClasses.filter((c) => c !== cls)
      : [...config.targetClasses, cls];
    onChange({ ...config, targetClasses: nextClasses });
  };

  return (
    <div className="config-grid">
      {/* Left: Unified Detection, Segmentation & Tracking Settings */}
      <div className="subpanel col-span-6">
        <h3 className="subpanel-title">
          <span>YOLOE 2026 Segmentation, Tracking &amp; Count</span>
          <span className="badge badge-lime">Merged Tool</span>
        </h3>

        <p
          style={{
            margin: '0 0 14px',
            fontSize: 12.5,
            fontWeight: 400,
            color: 'var(--text-muted)',
          }}
        >
          Vehicles outside the ROI are segmented in <strong style={{ color: '#e55e00' }}>orange</strong>;
          vehicles inside the ROI are segmented in <strong style={{ color: '#16a34a' }}>green</strong>,
          tracked with path lines &amp; IDs, and counted.
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
          <div>
            <label className="field-label" htmlFor="analysis-model-variant">
              Model Architecture
            </label>
            <select
              id="analysis-model-variant"
              className="select-input"
              value={config.modelVariant}
              onChange={(e) =>
                onChange({
                  ...config,
                  modelVariant: e.target.value as YoloeModelVariant,
                })
              }
            >
              {MODEL_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <label className="field-label" htmlFor="analysis-conf-slider">
                Confidence Threshold: <strong>{config.confidenceThreshold.toFixed(2)}</strong>
              </label>
              <input
                id="analysis-conf-slider"
                type="range"
                min={0.05}
                max={0.95}
                step={0.05}
                value={config.confidenceThreshold}
                onChange={(e) =>
                  onChange({ ...config, confidenceThreshold: Number(e.target.value) })
                }
                style={{ width: '100%', accentColor: '#ff6b00' }}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="analysis-iou-slider">
                NMS IoU Threshold: <strong>{config.iouThreshold.toFixed(2)}</strong>
              </label>
              <input
                id="analysis-iou-slider"
                type="range"
                min={0.1}
                max={0.9}
                step={0.05}
                value={config.iouThreshold}
                onChange={(e) =>
                  onChange({ ...config, iouThreshold: Number(e.target.value) })
                }
                style={{ width: '100%', accentColor: '#84cc16' }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <div>
              <label className="field-label" htmlFor="analysis-max-age">
                Max Track Age
              </label>
              <input
                id="analysis-max-age"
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
              <label className="field-label" htmlFor="analysis-trail-len">
                Path Length (pts)
              </label>
              <input
                id="analysis-trail-len"
                type="number"
                min={2}
                max={200}
                className="text-input"
                value={config.trailLength}
                onChange={(e) =>
                  onChange({ ...config, trailLength: Math.max(2, Number(e.target.value)) })
                }
              />
            </div>

            <div>
              <label className="field-label" htmlFor="analysis-mask-alpha">
                Mask Opacity: <strong>{config.maskAlpha.toFixed(2)}</strong>
              </label>
              <input
                id="analysis-mask-alpha"
                type="range"
                min={0.15}
                max={0.85}
                step={0.05}
                value={config.maskAlpha}
                onChange={(e) =>
                  onChange({ ...config, maskAlpha: Number(e.target.value) })
                }
                style={{ width: '100%', accentColor: '#ff6b00', marginTop: 8 }}
              />
            </div>
          </div>

          <div>
            <span className="field-label" id="analysis-stride-label">
              Frame Sampling Stride
            </span>
            <div className="radio-group" role="radiogroup" aria-labelledby="analysis-stride-label">
              {STRIDE_OPTIONS.map((opt) => {
                const selected = config.frameStride === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={`radio-option ${selected ? 'selected' : ''}`}
                  >
                    <input
                      type="radio"
                      name="analysis-frame-stride"
                      value={opt.value}
                      checked={selected}
                      onChange={() => onChange({ ...config, frameStride: opt.value })}
                    />
                    <span>{opt.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <span className="field-label">Target Vehicle &amp; Road Classes</span>
            <div className="chip-group">
              {VEHICLE_CLASS_OPTIONS.map((cls) => {
                const selected = config.targetClasses.includes(cls.id);
                return (
                  <button
                    key={cls.id}
                    type="button"
                    className={`chip ${selected ? 'selected' : ''}`}
                    onClick={() => toggleClass(cls.id)}
                  >
                    {cls.label}
                  </button>
                );
              })}
            </div>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: 13.5,
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={config.drawTrajectories}
              onChange={(e) => onChange({ ...config, drawTrajectories: e.target.checked })}
              style={{ accentColor: '#ff6b00' }}
            />
            <span>Draw trajectory path lines for tracked vehicles inside ROI</span>
          </label>
        </div>
      </div>

      {/* Right: Polygon ROI Configuration */}
      <RoiListPanel
        rois={config.rois}
        onChangeRois={onChangeRois}
        actionHint="before running Vehicle Tracking and Traffic Analysis"
      />

      {/* Run & Progress Footer */}
      <div
        className="col-span-12"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          flexWrap: 'wrap',
          paddingTop: 6,
          borderTop: '1px solid var(--border-light)',
        }}
      >
        <div style={{ flex: 1, minWidth: 240 }}>
          {isRunning ? (
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 12.5,
                  fontWeight: 500,
                  marginBottom: 6,
                }}
              >
                <span>Running Vehicle Tracking &amp; Traffic Analysis...</span>
                <span>{progressPct}%</span>
              </div>
              <div
                style={{
                  height: 8,
                  borderRadius: 99,
                  backgroundColor: 'var(--bg-muted)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${progressPct}%`,
                    height: '100%',
                    background: 'linear-gradient(90deg, #ff6b00 0%, #84cc16 100%)',
                    transition: 'width 0.2s ease',
                  }}
                />
              </div>
            </div>
          ) : errorMsg ? (
            <div
              role="alert"
              style={{
                padding: '9px 12px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--color-primary-soft)',
                border: '1px solid var(--color-primary-border)',
                fontSize: 13,
                color: 'var(--color-primary-hover)',
                fontWeight: 500,
              }}
            >
              {errorMsg}
            </div>
          ) : (
            <span style={{ fontSize: 13, fontWeight: 400, color: 'var(--text-muted)' }}>
              {hasSource
                ? 'Ready to segment, track, and count roadway traffic and push results to Pipeline Output.'
                : 'Load a video source in Section 1 to run Vehicle Tracking and Traffic Analysis.'}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="btn btn-outline"
            onClick={onReset}
            disabled={isRunning}
          >
            <RotateCcw size={15} />
            Reset Config
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onRun}
            disabled={isRunning || !hasSource || config.targetClasses.length === 0}
          >
            <Play size={15} />
            {isRunning ? 'Processing...' : 'Run Tracking & Analysis'}
          </button>
        </div>
      </div>
    </div>
  );
};
