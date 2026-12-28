import React from 'react';
import { Play, RotateCcw, ScanText } from 'lucide-react';
import type {
  LicensePlateConfig,
  LicensePlateDetection,
  RoiRegion,
  VehicleClass,
} from '../../types/its';
import { RoiListPanel } from './RoiListPanel';
import { STRIDE_OPTIONS } from './TrafficCountConfigPanel';

interface LicensePlateConfigPanelProps {
  config: LicensePlateConfig;
  onChange: (next: LicensePlateConfig) => void;
  onChangeRois: (next: RoiRegion[]) => void;
  onRun: () => void;
  onReset: () => void;
  isRunning: boolean;
  progressPct: number;
  hasSource: boolean;
  errorMsg: string | null;
  detectedPlates: LicensePlateDetection[];
}

const PLATE_VEHICLE_OPTIONS: { id: VehicleClass; label: string }[] = [
  { id: 'car', label: 'Car' },
  { id: 'truck', label: 'Truck' },
  { id: 'bus', label: 'Bus' },
];

export const LicensePlateConfigPanel: React.FC<LicensePlateConfigPanelProps> = ({
  config,
  onChange,
  onChangeRois,
  onRun,
  onReset,
  isRunning,
  progressPct,
  hasSource,
  errorMsg,
  detectedPlates,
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
      {/* Left: Classical Plate Search Parameters */}
      <div className="subpanel col-span-6">
        <h3 className="subpanel-title">
          <span>Classical Plate Localization Parameters</span>
          <span className="badge badge-lime">Non-ML CV</span>
        </h3>

        <p
          style={{
            margin: '0 0 14px',
            fontSize: 12.5,
            fontWeight: 400,
            color: 'var(--text-muted)',
          }}
        >
          Searches inside each ROI-tracked vehicle&apos;s semantic segmentation mask for
          high-contrast rectangular plate regions without additional ML/DL models.
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <label className="field-label" htmlFor="lp-conf-slider">
                Vehicle Mask Confidence: <strong>{config.confidenceThreshold.toFixed(2)}</strong>
              </label>
              <input
                id="lp-conf-slider"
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
              <label className="field-label" htmlFor="lp-contrast-slider">
                Min Inner Contrast: <strong>{config.minContrast}</strong>
              </label>
              <input
                id="lp-contrast-slider"
                type="range"
                min={10}
                max={120}
                step={5}
                value={config.minContrast}
                onChange={(e) =>
                  onChange({ ...config, minContrast: Number(e.target.value) })
                }
                style={{ width: '100%', accentColor: '#84cc16' }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <div>
              <label className="field-label" htmlFor="lp-min-aspect">
                Min Aspect Ratio
              </label>
              <input
                id="lp-min-aspect"
                type="number"
                min={1.0}
                max={4.0}
                step={0.1}
                className="text-input"
                value={config.minAspectRatio}
                onChange={(e) =>
                  onChange({ ...config, minAspectRatio: Math.max(1.0, Number(e.target.value)) })
                }
              />
            </div>

            <div>
              <label className="field-label" htmlFor="lp-max-aspect">
                Max Aspect Ratio
              </label>
              <input
                id="lp-max-aspect"
                type="number"
                min={2.5}
                max={9.0}
                step={0.1}
                className="text-input"
                value={config.maxAspectRatio}
                onChange={(e) =>
                  onChange({ ...config, maxAspectRatio: Math.max(2.0, Number(e.target.value)) })
                }
              />
            </div>

            <div>
              <label className="field-label" htmlFor="lp-min-width">
                Min Plate Width (px)
              </label>
              <input
                id="lp-min-width"
                type="number"
                min={8}
                max={100}
                className="text-input"
                value={config.minPlateWidthPx}
                onChange={(e) =>
                  onChange({ ...config, minPlateWidthPx: Math.max(8, Number(e.target.value)) })
                }
              />
            </div>
          </div>

          <div>
            <span className="field-label" id="lp-stride-label">
              Frame Sampling Stride
            </span>
            <div className="radio-group" role="radiogroup" aria-labelledby="lp-stride-label">
              {STRIDE_OPTIONS.map((opt) => {
                const selected = config.frameStride === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={`radio-option ${selected ? 'selected' : ''}`}
                  >
                    <input
                      type="radio"
                      name="lp-frame-stride"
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
            <span className="field-label">Target Vehicle Classes Inside ROI</span>
            <div className="chip-group">
              {PLATE_VEHICLE_OPTIONS.map((cls) => {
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

      {/* Right: Polygon ROI Configuration */}
      <RoiListPanel
        rois={config.rois}
        onChangeRois={onChangeRois}
        actionHint="before running License plate detection"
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
                <span>Scanning Segmented Vehicles for License Plates...</span>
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
                ? 'Detects rectangular high-contrast plate regions inside segmented vehicles within the ROI.'
                : 'Load a video source in Section 1 to run License plate detection.'}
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
            {isRunning ? 'Scanning...' : 'Run License Plate Detection'}
          </button>
        </div>
      </div>

      {/* Detected Cropped License Plates Table */}
      <div className="col-span-12" style={{ marginTop: 4 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 10,
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <h3
            style={{
              margin: 0,
              fontSize: 14.5,
              fontWeight: 700,
              color: 'var(--text-strong)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <ScanText size={16} color="#ff6b00" />
            Detected License Plates
          </h3>
          <span className="badge badge-lime">{detectedPlates.length} plate(s)</span>
        </div>

        {detectedPlates.length === 0 ? (
          <div
            style={{
              padding: '20px 16px',
              border: '1px dashed var(--border-medium)',
              borderRadius: 'var(--radius-sm)',
              textAlign: 'center',
              fontSize: 13,
              color: 'var(--text-muted)',
              backgroundColor: '#ffffff',
            }}
          >
            No cropped license plates yet. Draw a polygon ROI on the roadway video and click{' '}
            <strong>Run License Plate Detection</strong> to populate the detected plate crops, car
            IDs, and timestamps.
          </div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Cropped Plate Area</th>
                  <th>Car ID</th>
                  <th>Time</th>
                  <th>ROI Zone</th>
                  <th>Contrast</th>
                </tr>
              </thead>
              <tbody>
                {detectedPlates.map((plate) => (
                  <tr key={plate.id}>
                    <td>
                      {plate.plateImageDataUrl ? (
                        <img
                          src={plate.plateImageDataUrl}
                          alt={`License plate crop for Car #${plate.trackId}`}
                          style={{
                            height: 40,
                            maxWidth: 160,
                            objectFit: 'contain',
                            borderRadius: 4,
                            border: '1px solid var(--border-medium)',
                            backgroundColor: '#16181c',
                            display: 'block',
                          }}
                        />
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>No preview</span>
                      )}
                    </td>
                    <td>
                      <strong>#{plate.trackId}</strong>{' '}
                      <span
                        style={{
                          textTransform: 'capitalize',
                          color: 'var(--text-muted)',
                          fontSize: 12.5,
                        }}
                      >
                        ({plate.vehicleClass})
                      </span>
                    </td>
                    <td>
                      <div>{plate.videoTimeSec.toFixed(2)}s (video)</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {new Date(plate.detectedAt).toLocaleTimeString()}
                      </div>
                    </td>
                    <td>{plate.roiName}</td>
                    <td>
                      <span className="badge badge-orange">{plate.contrastScore}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
