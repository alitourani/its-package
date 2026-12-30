import React, { useState } from 'react';
import {
  Check,
  ClipboardCopy,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Film,
  Gauge,
  Trash2,
} from 'lucide-react';
import {
  downloadProcessedVideo,
  exportReportAsCsv,
  exportReportAsJson,
  exportReportAsMarkdown,
  formatReportAsMarkdown,
} from '../services/exportReport';
import type { ToolReport } from '../types/its';

interface ReportSectionProps {
  reports: ToolReport[];
  selectedReportId: string | null;
  onSelectReport: (id: string) => void;
  onDeleteReport: (id: string) => void;
  onClearAll: () => void;
}

export const ReportSection: React.FC<ReportSectionProps> = ({
  reports,
  selectedReportId,
  onSelectReport,
  onDeleteReport,
  onClearAll,
}) => {
  const [copied, setCopied] = useState(false);

  const activeReport =
    reports.find((r) => r.id === selectedReportId) ?? reports[0] ?? null;

  const handleCopyMarkdown = async () => {
    if (!activeReport) return;
    try {
      await navigator.clipboard.writeText(formatReportAsMarkdown(activeReport));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const maxClassTotal = activeReport
    ? Math.max(1, ...activeReport.classBreakdown.map((c) => c.total))
    : 1;

  return (
    <section className="section-card" aria-labelledby="section-report-title">
      <div className="section-header">
        <div className="section-title-group">
          <span className="section-index">3</span>
          <div>
            <h2 id="section-report-title" className="section-title">
              Pipeline Output
            </h2>
            <p className="section-desc">
              Inspect the processed YOLO output video, directional class distributions, and ROI counts.
            </p>
          </div>
        </div>
      </div>

      <div className="section-body">
        {!activeReport ? (
          <div
            style={{
              padding: '38px 24px',
              textAlign: 'center',
              border: '1px dashed var(--border-medium)',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--bg-subtle)',
            }}
          >
            <Download size={32} color="#65a30d" strokeWidth={1.6} />
            <div
              style={{
                marginTop: 10,
                fontSize: 15.5,
                fontWeight: 700,
                color: 'var(--text-strong)',
              }}
            >
              No Pipeline Output Yet
            </div>
            <p
              style={{
                margin: '6px auto 0',
                maxWidth: 460,
                fontSize: 13.5,
                fontWeight: 400,
                color: 'var(--text-muted)',
              }}
            >
              Load a roadway video in Section 1, draw a polygon ROI, and click{' '}
              <strong>Run Traffic Count</strong> in Section 2 to inspect the processed video and
              output report.
            </p>
          </div>
        ) : (
          <div>
            {/* Run History Selector Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                marginBottom: 20,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-secondary)' }}>
                  Saved Runs ({reports.length}):
                </span>
                {reports.map((rpt) => {
                  const selected = rpt.id === activeReport.id;
                  return (
                    <button
                      key={rpt.id}
                      type="button"
                      className={`chip ${selected ? 'selected' : ''}`}
                      onClick={() => onSelectReport(rpt.id)}
                    >
                      <span>{rpt.toolName}</span>
                      <span style={{ fontWeight: 400 }}>
                        · {new Date(rpt.createdAt).toLocaleTimeString()}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onDeleteReport(activeReport.id)}
                >
                  <Trash2 size={14} />
                  Delete Run
                </button>
                {reports.length > 1 && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={onClearAll}>
                    Clear All
                  </button>
                )}
              </div>
            </div>

            {/* Metadata Banner */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '10px 14px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--bg-subtle)',
                border: '1px solid var(--border-light)',
                marginBottom: 18,
                fontSize: 12.5,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <strong>Source:</strong> {activeReport.sourceLabel} &nbsp;|&nbsp;{' '}
                <strong>Model:</strong> {activeReport.modelName} &nbsp;|&nbsp;{' '}
                <strong>Mode:</strong>{' '}
                {activeReport.executionMode === 'rest-api'
                  ? 'Python REST API'
                  : 'Browser ONNX (YOLOE-26n)'}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {typeof activeReport.avgFrameTimeMs === 'number' && (() => {
                  const ms = activeReport.avgFrameTimeMs;
                  const fps = ms > 0 ? 1000 / ms : 0;
                  const isRealtime = fps >= 30;
                  const msLabel = ms > 0 && ms < 1 ? ms.toFixed(2) : ms.toFixed(1);
                  return (
                    <span className={`badge ${isRealtime ? 'badge-lime' : 'badge-orange'}`}>
                      <Gauge size={13} />
                      <span>
                        Avg Frame: {msLabel} ms
                        {fps > 0 ? ` (${fps.toFixed(1)} FPS${isRealtime ? ' · Real-time' : ''})` : ''}
                      </span>
                    </span>
                  );
                })()}
                <span className="badge badge-lime">
                  {new Date(activeReport.createdAt).toLocaleString()}
                </span>
              </div>
            </div>

            {/* Smaller Processed Video Player (Proof of YOLO Output) */}
            <div className="processed-video-card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  marginBottom: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 14,
                    fontWeight: 700,
                    color: 'var(--text-strong)',
                  }}
                >
                  <Film size={16} color="#ff6b00" />
                  <span>
                    {activeReport.toolId === 'license-plate'
                      ? 'Processed Output Video (Segmented Vehicles & Detected License Plates)'
                      : activeReport.toolId === 'traffic-analysis'
                      ? 'Processed Output Video (Green In-ROI / Orange Out-of-ROI Segmentation, Track IDs & Paths)'
                      : activeReport.toolId === 'vehicle-tracking'
                      ? 'Processed Output Video (Segmentation Masks, Track IDs & Paths)'
                      : 'Processed Output Video (YOLO Labels & Bounding Boxes)'}
                  </span>
                </div>

                {activeReport.processedVideoUrl ? (
                  <span className="badge badge-lime">
                    {activeReport.executionMode === 'rest-api'
                      ? 'Annotated YOLO MP4 Ready'
                      : 'Annotated YOLO WebM Ready (ONNX)'}
                  </span>
                ) : (
                  <span className="badge badge-orange">Annotated Video Unavailable</span>
                )}
              </div>

              <div className="processed-video-stage">
                {activeReport.processedVideoUrl ? (
                  <video
                    key={activeReport.processedVideoUrl}
                    src={activeReport.processedVideoUrl}
                    controls
                    playsInline
                    className="video-element"
                  />
                ) : (
                  <div className="video-empty-state">
                    <Film size={32} color="#ff6b00" strokeWidth={1.6} />
                    <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-strong)' }}>
                      Annotated Video Recording Unavailable
                    </span>
                    <span
                      style={{
                        maxWidth: 440,
                        fontSize: 13,
                        fontWeight: 400,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      Your browser did not support MediaRecorder canvas recording for this run, or
                      the backend video was unavailable.
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Visual Distribution + Tables */}
            <div className="config-grid">
              {/* Bar Distribution Chart */}
              <div className="subpanel col-span-6" style={{ backgroundColor: '#ffffff' }}>
                <h3 className="subpanel-title">
                  <span>Directional Distribution by Class</span>
                  <span style={{ fontSize: 11.5, fontWeight: 400, color: 'var(--text-muted)' }}>
                    <span style={{ color: 'var(--color-primary)', fontWeight: 700 }}>■</span>{' '}
                    Inbound &nbsp;
                    <span style={{ color: 'var(--color-secondary-strong)', fontWeight: 700 }}>
                      ■
                    </span>{' '}
                    Outbound
                  </span>
                </h3>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {activeReport.classBreakdown.map((row) => {
                    const inPct = (row.inbound / maxClassTotal) * 100;
                    const outPct = (row.outbound / maxClassTotal) * 100;
                    return (
                      <div key={row.vehicleClass}>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: 12.5,
                            marginBottom: 4,
                          }}
                        >
                          <span style={{ fontWeight: 700, textTransform: 'capitalize' }}>
                            {row.vehicleClass}
                          </span>
                          <span style={{ color: 'var(--text-muted)' }}>
                            {row.inbound} in / {row.outbound} out ({row.total} total)
                          </span>
                        </div>
                        <div
                          style={{
                            height: 12,
                            borderRadius: 99,
                            backgroundColor: 'var(--bg-muted)',
                            overflow: 'hidden',
                            display: 'flex',
                          }}
                        >
                          <div
                            style={{
                              width: `${inPct}%`,
                              backgroundColor: 'var(--color-primary)',
                            }}
                          />
                          <div
                            style={{
                              width: `${outPct}%`,
                              backgroundColor: 'var(--color-secondary)',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* ROI Breakdown Table */}
              <div className="subpanel col-span-6" style={{ backgroundColor: '#ffffff' }}>
                <h3 className="subpanel-title">Counts per Region of Interest (ROI)</h3>
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>ROI Name</th>
                        <th>Type</th>
                        <th>Inbound</th>
                        <th>Outbound</th>
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeReport.roiBreakdown.map((roi) => (
                        <tr key={roi.roiId}>
                          <td style={{ fontWeight: 500 }}>{roi.roiName}</td>
                          <td style={{ textTransform: 'capitalize', color: 'var(--text-muted)' }}>
                            {roi.kind}
                          </td>
                          <td>{roi.inbound}</td>
                          <td>{roi.outbound}</td>
                          <td style={{ fontWeight: 700 }}>{roi.total}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Full Class Breakdown Table */}
              <div className="col-span-12">
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Vehicle Class</th>
                        <th>Inbound</th>
                        <th>Outbound</th>
                        <th>Total Count</th>
                        <th>Avg YOLOE Confidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeReport.classBreakdown.map((row) => (
                        <tr key={row.vehicleClass}>
                          <td style={{ fontWeight: 700, textTransform: 'capitalize' }}>
                            {row.vehicleClass}
                          </td>
                          <td>{row.inbound}</td>
                          <td>{row.outbound}</td>
                          <td style={{ fontWeight: 700 }}>{row.total}</td>
                          <td>
                            <span className="badge badge-lime">
                              {(row.avgConfidence * 100).toFixed(0)}%
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Tracked Vehicles Log (Vehicle Tracking tool) */}
              {activeReport.trackSummaries && activeReport.trackSummaries.length > 0 && (
                <div className="col-span-12">
                  <h3 className="subpanel-title" style={{ marginBottom: 10 }}>
                    Tracked Vehicles Inside ROI ({activeReport.trackSummaries.length} unique IDs)
                  </h3>
                  <div className="data-table-wrap data-table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Track ID</th>
                          <th>Class</th>
                          <th>ROI Zone</th>
                          <th>Frames Tracked</th>
                          <th>Avg Confidence</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeReport.trackSummaries.map((trk) => (
                          <tr key={trk.trackId}>
                            <td style={{ fontWeight: 700 }}>#{trk.trackId}</td>
                            <td style={{ textTransform: 'capitalize', fontWeight: 500 }}>
                              {trk.vehicleClass}
                            </td>
                            <td>{trk.roiName}</td>
                            <td>{trk.framesTracked}</td>
                            <td>
                              <span className="badge badge-lime">
                                {(trk.avgConfidence * 100).toFixed(0)}%
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Detected License Plates Log (License Plate Detection tool) */}
              {activeReport.licensePlates && activeReport.licensePlates.length > 0 && (
                <div className="col-span-12">
                  <h3 className="subpanel-title" style={{ marginBottom: 10 }}>
                    Detected License Plates Inside ROI ({activeReport.licensePlates.length})
                  </h3>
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
                        {activeReport.licensePlates.map((plate) => (
                          <tr key={plate.id}>
                            <td>
                              {plate.plateImageDataUrl ? (
                                <img
                                  src={plate.plateImageDataUrl}
                                  alt={`Plate crop for Car #${plate.trackId}`}
                                  style={{
                                    height: 36,
                                    maxWidth: 150,
                                    objectFit: 'contain',
                                    borderRadius: 4,
                                    border: '1px solid var(--border-medium)',
                                    backgroundColor: '#16181c',
                                    display: 'block',
                                  }}
                                />
                              ) : (
                                '—'
                              )}
                            </td>
                            <td>
                              <strong>#{plate.trackId}</strong> ({plate.vehicleClass})
                            </td>
                            <td>{plate.videoTimeSec.toFixed(2)}s</td>
                            <td>{plate.roiName}</td>
                            <td>
                              <span className="badge badge-orange">{plate.contrastScore}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            {activeReport.notes && (
              <p
                style={{
                  margin: '16px 0 0',
                  fontSize: 12.5,
                  fontWeight: 400,
                  color: 'var(--text-muted)',
                }}
              >
                {activeReport.notes}
              </p>
            )}

            {/* Bottom Actions: Download Processed Video + Export & Copy */}
            <div className="report-actions-bar">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!activeReport.processedVideoUrl}
                title={
                  activeReport.processedVideoUrl
                    ? 'Download annotated YOLO output video'
                    : 'Annotated video unavailable for this run'
                }
                onClick={() => downloadProcessedVideo(activeReport)}
              >
                <Download size={14} />
                Download Processed Video
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => exportReportAsJson(activeReport)}
              >
                <FileJson size={14} />
                Export JSON
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => exportReportAsCsv(activeReport)}
              >
                <FileSpreadsheet size={14} />
                Export CSV
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => exportReportAsMarkdown(activeReport)}
              >
                <FileText size={14} />
                Export MD
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleCopyMarkdown}
              >
                {copied ? <Check size={14} /> : <ClipboardCopy size={14} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
