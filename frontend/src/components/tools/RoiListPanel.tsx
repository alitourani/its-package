import React from 'react';
import { Trash2 } from 'lucide-react';
import type { RoiDirection, RoiRegion } from '../../types/its';

interface RoiListPanelProps {
  rois: RoiRegion[];
  onChangeRois: (next: RoiRegion[]) => void;
  actionHint: string;
}

export const RoiListPanel: React.FC<RoiListPanelProps> = ({
  rois,
  onChangeRois,
  actionHint,
}) => {
  const updateRoi = (id: string, patch: Partial<RoiRegion>) => {
    onChangeRois(rois.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRoi = (id: string) => {
    onChangeRois(rois.filter((r) => r.id !== id));
  };

  return (
    <div className="subpanel col-span-6">
      <h3 className="subpanel-title">
        <span>Polygon Regions of Interest (ROI)</span>
        <span className="badge badge-grey">{rois.length} zone(s)</span>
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

      {rois.length === 0 ? (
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
          <strong>+ Draw Polygon ROI</strong> under the video player {actionHint}.
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            maxHeight: 320,
            overflowY: 'auto',
          }}
        >
          {rois.map((roi) => (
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
              <div
                style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 160 }}
              >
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
  );
};
