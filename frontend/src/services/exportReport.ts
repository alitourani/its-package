import type { ToolReport } from '../types/its';

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function exportReportAsJson(report: ToolReport): void {
  const filename = `its-report-${report.toolId}-${report.id}.json`;
  triggerDownload(filename, JSON.stringify(report, null, 2), 'application/json');
}

export function exportReportAsCsv(report: ToolReport): void {
  const lines: string[] = [
    'Section,Name,Inbound,Outbound,Total,AvgConfidence',
    ...report.classBreakdown.map(
      (row) =>
        `VehicleClass,${row.vehicleClass},${row.inbound},${row.outbound},${row.total},${row.avgConfidence}`
    ),
    ...report.roiBreakdown.map(
      (row) => `ROI,${row.roiName.replace(/,/g, ';')},${row.inbound},${row.outbound},${row.total},`
    ),
  ];
  const filename = `its-report-${report.toolId}-${report.id}.csv`;
  triggerDownload(filename, lines.join('\n'), 'text/csv;charset=utf-8');
}

export function formatReportAsMarkdown(report: ToolReport): string {
  const classRows = report.classBreakdown
    .map(
      (r) =>
        `| ${r.vehicleClass} | ${r.inbound} | ${r.outbound} | ${r.total} | ${(r.avgConfidence * 100).toFixed(0)}% |`
    )
    .join('\n');

  const roiRows = report.roiBreakdown
    .map((r) => `| ${r.roiName} (${r.kind}) | ${r.inbound} | ${r.outbound} | ${r.total} |`)
    .join('\n');

  const trackSection =
    report.trackSummaries && report.trackSummaries.length > 0
      ? [
          '',
          '## Tracked Vehicles Inside ROI',
          '| Track ID | Class | ROI Zone | Frames Tracked | Avg Confidence |',
          '| --- | --- | --- | ---: | ---: |',
          ...report.trackSummaries.map(
            (t) =>
              `| #${t.trackId} | ${t.vehicleClass} | ${t.roiName} | ${t.framesTracked} | ${(t.avgConfidence * 100).toFixed(0)}% |`
          ),
        ]
      : [];

  const plateSection =
    report.licensePlates && report.licensePlates.length > 0
      ? [
          '',
          '## Detected License Plates Inside ROI',
          '| Car ID | Class | ROI Zone | Video Time | Contrast Score |',
          '| --- | --- | --- | ---: | ---: |',
          ...report.licensePlates.map(
            (p) =>
              `| #${p.trackId} | ${p.vehicleClass} | ${p.roiName} | ${p.videoTimeSec.toFixed(2)}s | ${p.contrastScore} |`
          ),
        ]
      : [];

  return [
    `# ITS Vision Report — ${report.toolName}`,
    '',
    `- **Report ID:** ${report.id}`,
    `- **Generated:** ${new Date(report.createdAt).toLocaleString()}`,
    `- **Video Source:** ${report.sourceLabel} (${report.sourceType})`,
    `- **Model:** ${report.modelName}`,
    `- **Execution Mode:** ${report.executionMode}`,
    ...(typeof report.avgFrameTimeMs === 'number'
      ? [
          `- **Avg Frame Time:** ${
            report.avgFrameTimeMs > 0 && report.avgFrameTimeMs < 1
              ? report.avgFrameTimeMs.toFixed(2)
              : report.avgFrameTimeMs.toFixed(1)
          } ms/frame${
            report.avgFrameTimeMs > 0 ? ` (${(1000 / report.avgFrameTimeMs).toFixed(1)} FPS)` : ''
          }`,
        ]
      : []),
    '',
    '## Vehicle Class Breakdown',
    '| Class | Inbound | Outbound | Total | Avg Confidence |',
    '| --- | ---: | ---: | ---: | ---: |',
    classRows,
    '',
    '## Region of Interest (ROI) Breakdown',
    '| ROI | Inbound | Outbound | Total |',
    '| --- | ---: | ---: | ---: |',
    roiRows,
    ...trackSection,
    ...plateSection,
    '',
  ].join('\n');
}

export function exportReportAsMarkdown(report: ToolReport): void {
  const filename = `its-report-${report.toolId}-${report.id}.md`;
  triggerDownload(filename, formatReportAsMarkdown(report), 'text/markdown;charset=utf-8');
}

export function downloadProcessedVideo(report: ToolReport): void {
  if (!report.processedVideoUrl) return;
  const ext = report.executionMode === 'browser-onnx' ? 'webm' : 'mp4';
  const anchor = document.createElement('a');
  anchor.href = report.processedVideoUrl;
  anchor.download = `processed-${report.toolId}-${report.id}.${ext}`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}
