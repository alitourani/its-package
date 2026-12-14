import React from 'react';
import { ScanText } from 'lucide-react';
import type { LicensePlateConfig } from '../../types/its';

interface LicensePlateConfigPanelProps {
  config: LicensePlateConfig;
  onChange: (next: LicensePlateConfig) => void;
}

export const LicensePlateConfigPanel: React.FC<LicensePlateConfigPanelProps> = ({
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
            backgroundColor: 'var(--color-secondary-soft)',
            border: '1px solid var(--color-secondary-border)',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <ScanText size={18} color="#4d7c0f" />
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-strong)' }}>
                Modular Pipeline Slot — License Plate Detection &amp; ALPR (v2 Roadmap)
              </div>
              <div style={{ fontSize: 12.5, fontWeight: 300, color: 'var(--text-secondary)' }}>
                Ready to bind to standalone Python <code>its_package.alpr</code> and REST endpoint{' '}
                <code>/api/v1/pipelines/license-plate</code>.
              </div>
            </div>
          </div>
          <span className="badge badge-lime">Planned Integration</span>
        </div>
      </div>

      <div className="subpanel col-span-6">
        <h3 className="subpanel-title">Plate Localization &amp; OCR</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label className="field-label" htmlFor="lp-detector">
              Plate Detector Model
            </label>
            <select
              id="lp-detector"
              className="select-input"
              value={config.detectorModel}
              onChange={(e) =>
                onChange({
                  ...config,
                  detectorModel: e.target.value as LicensePlateConfig['detectorModel'],
                })
              }
            >
              <option value="yoloe-2026-lp-s">YOLOE 2026 LP-Small (Real-time)</option>
              <option value="yoloe-2026-lp-m">YOLOE 2026 LP-Medium (Distant Plates)</option>
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="ocr-engine">
              Character Recognition (OCR) Engine
            </label>
            <select
              id="ocr-engine"
              className="select-input"
              value={config.ocrEngine}
              onChange={(e) =>
                onChange({
                  ...config,
                  ocrEngine: e.target.value as LicensePlateConfig['ocrEngine'],
                })
              }
            >
              <option value="paddleocr">PaddleOCR (Multilingual)</option>
              <option value="easyocr">EasyOCR</option>
              <option value="trocr">TrOCR (Transformer OCR)</option>
            </select>
          </div>
        </div>
      </div>

      <div className="subpanel col-span-6">
        <h3 className="subpanel-title">Format &amp; Privacy Controls</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label className="field-label" htmlFor="region-format">
              Plate Grammar / Region Preset
            </label>
            <select
              id="region-format"
              className="select-input"
              value={config.regionFormat}
              onChange={(e) =>
                onChange({
                  ...config,
                  regionFormat: e.target.value as LicensePlateConfig['regionFormat'],
                })
              }
            >
              <option value="international">International / Generic</option>
              <option value="eu">European Union Standard</option>
              <option value="us">North America Standard</option>
            </select>
          </div>

          <div>
            <label className="field-label" htmlFor="lp-conf">
              Min Plate Confidence: <strong>{config.minPlateConfidence.toFixed(2)}</strong>
            </label>
            <input
              id="lp-conf"
              type="range"
              min={0.2}
              max={0.95}
              step={0.05}
              value={config.minPlateConfidence}
              onChange={(e) =>
                onChange({ ...config, minPlateConfidence: Number(e.target.value) })
              }
              style={{ width: '100%', accentColor: '#84cc16' }}
            />
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={config.blurPlatesInOutput}
              onChange={(e) => onChange({ ...config, blurPlatesInOutput: e.target.checked })}
              style={{ accentColor: '#ff6b00' }}
            />
            <span>Anonymize / blur license plates in exported visual frames</span>
          </label>
        </div>
      </div>
    </div>
  );
};
