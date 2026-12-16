import React from 'react';
import { Play, RotateCcw, Trash2 } from 'lucide-react';
import type {
  RoiDirection,
  RoiRegion,
  TrafficCountConfig,
  VehicleClass,
  YoloeModelVariant,
} from '../../types/its';

interface TrafficCountConfigPanelProps {
  config: TrafficCountConfig;
  onChange: (next: TrafficCountConfig) => void;
  onRun: () => void;
  onReset: () => void;
  isRunning: boolean;
  progressPct: number;
  hasSource: boolean;
  errorMsg: string | null;
}

const VEHICLE_CLASS_OPTIONS: { id: VehicleClass; label: string }[] = [
  { id: 'car', label: 'Car' },
  { id: 'truck', label: 'Truck' },
  { id: 'bus', label: 'Bus' },
  { id: 'motorcycle', label: 'Motorcycle' },
  { id: 'bicycle', label: 'Bicycle' },
  { id: 'pedestrian', label: 'Pedestrian' },
];

const MODEL_OPTIONS: { id: YoloeModelVariant; label: string }[] = [
  { id: 'yoloe-2026-n', label: 'YOLOE 2026 Nano (Fastest)' },
  { id: 'yoloe-2026-s', label: 'YOLOE 2026 Small (Balanced)' },
];

const STRIDE_OPTIONS: { value: 1 | 2 | 5; label: string }[] = [
  { value: 1, label: '1x (per frame)' },
  { value: 2, label: '2x' },
  { value: 5, label: '5x' },
];

export const TrafficCountConfigPanel: React.FC<TrafficCountConfigPanelProps> = ({
  config,
  onChange,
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

  const updateRoi = (id: string, patch: Partial<RoiRegion>) => {
    onChange({
      ...config,
      rois: config.rois.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    });
  };

  const removeRoi = (id: string) => {
    onChange({
      ...config,
      rois: config.rois.filter((r) => r.id !== id),
    });
  };

  return (
    <div className="config-grid">
      {/* Left: YOLOE 2026 Detection Settings */}
      <div className="subpanel col-span-6">
        <h3 className="subpanel-title">
          <span>YOLOE 2026 Detection &amp; Inference</span>
          <span className="badge badge-lime">v1 Core</span>
        </h3>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <label className="field-label" htmlFor="yoloe-variant">
              Model Architecture
            </label>
            <select
              id="yoloe-variant"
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
              <label className="field-label" htmlFor="conf-slider">
                Confidence Threshold: <strong>{config.confidenceThreshold.toFixed(2)}</strong>
              </label>
              <input
                id="conf-slider"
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
              <label className="field-label" htmlFor="iou-slider">
                NMS IoU Threshold: <strong>{config.iouThreshold.toFixed(2)}</strong>
              </label>
              <input
                id="iou-slider"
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

          <div>
            <span className="field-label" id="frame-stride-label">
              Frame Sampling Stride
            </span>
            <div className="radio-group" role="radiogroup" aria-labelledby="frame-stride-label">
              {STRIDE_OPTIONS.map((opt) => {
                const selected = config.frameStride === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={`radio-option ${selected ? 'selected' : ''}`}
                  >
                    <input
                      type="radio"
                      name="frame-stride"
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
        </div>
      </div>

      {/* Right: Polygon Region of Interest (ROI) Configuration */}
      <div className="subpanel col-span-6">
        <h3 className="subpanel-title">
          <span>Polygon Regions of Interest (ROI)</span>
          <span className="badge badge-grey">{config.rois.length} zone(s)</span>
        </h3>

        <p
          style={{
            margin: '0 0 12px',
            fontSize: 12.5,
            fontWeight: 400,
            color: 'var(--text-muted)',
          }}
        >
          Click <strong>+ Draw Polygon ROI</strong> below the video player to mark roadway zones,
          then manage names and flow directions here.
        </p>

        {config.rois.length === 0 ? (
          <div
            style={{
              padding: '22px 16px',
              border: '1px dashed var(--border-medium)',
              borderRadius: 'var(--radius-sm)',
              textAlign: 'center',
              fontSize: 13,
              color: 'var(--text-muted)',
              backgroundColor: '#ffffff',
            }}
          >
            No polygon ROIs configured yet. Define at least one polygon ROI by clicking{' '}
            <strong>+ Draw Polygon ROI</strong> under the video player before running Traffic Count.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 280, overflowY: 'auto' }}>
            {config.rois.map((roi) => (
              <div
                key={roi.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '10px 12px',
                  backgroundColor: '#ffffff',
                  border: '1px solid var(--border-light)',
                  borderRadius: 'var(--radius-sm)',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 160 }}>
                  <input
                    type="checkbox"
                    checked={roi.enabled}
                    onChange={(e) => updateRoi(roi.id, { enabled: e.target.checked })}
                    aria-label={`Enable ${roi.name}`}
                    style={{ accentColor: '#65a30d' }}
                  />
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 99,
                      backgroundColor: roi.color,
                      flexShrink: 0,
                    }}
                  />
                  <input
                    type="text"
                    className="text-input"
                    value={roi.name}
                    onChange={(e) => updateRoi(roi.id, { name: e.target.value })}
                    aria-label="ROI Name"
                    style={{ padding: '5px 8px', fontSize: 13 }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="badge badge-grey" style={{ textTransform: 'capitalize' }}>
                    {roi.kind} ({roi.points.length} pts)
                  </span>
                  <select
                    className="select-input"
                    value={roi.direction}
                    onChange={(e) =>
                      updateRoi(roi.id, { direction: e.target.value as RoiDirection })
                    }
                    aria-label="Counting Direction"
                    style={{ width: 'auto', padding: '5px 8px', fontSize: 12.5 }}
                  >
                    <option value="bidirectional">Bidirectional</option>
                    <option value="inbound">Inbound Only</option>
                    <option value="outbound">Outbound Only</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => removeRoi(roi.id)}
                    aria-label={`Delete ${roi.name}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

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
                <span>Running YOLOE-2026 Traffic Count Pipeline...</span>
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
                ? 'Ready to analyze loaded video source and push results to the Report section.'
                : 'Load a video source in Section 1 to run Traffic Count analysis.'}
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
            {isRunning ? 'Processing...' : 'Run Traffic Count'}
          </button>
        </div>
      </div>
    </div>
  );
};
