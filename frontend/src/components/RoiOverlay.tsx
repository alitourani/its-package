import React, { useRef } from 'react';
import type { Point2D, RoiRegion } from '../types/its';

export type RoiDrawMode = 'none' | 'line' | 'polygon';

interface RoiOverlayProps {
  rois: RoiRegion[];
  visible: boolean;
  drawMode: RoiDrawMode;
  draftPoints: Point2D[];
  onAddDraftPoint: (pt: Point2D) => void;
}

export const RoiOverlay: React.FC<RoiOverlayProps> = ({
  rois,
  visible,
  drawMode,
  draftPoints,
  onAddDraftPoint,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (drawMode === 'none' || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    onAddDraftPoint({
      x: Number(x.toFixed(4)),
      y: Number(y.toFixed(4)),
    });
  };

  const isDrawing = drawMode !== 'none';

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 1000 562"
      preserveAspectRatio="none"
      className="roi-svg-layer"
      onClick={handleClick}
      style={{
        pointerEvents: isDrawing ? 'auto' : 'none',
        cursor: isDrawing ? 'crosshair' : 'default',
      }}
      aria-label="Region of Interest Overlay"
    >
      {/* Existing ROIs */}
      {visible &&
        rois
          .filter((roi) => roi.enabled && roi.points.length >= 2)
          .map((roi) => {
            const pts = roi.points.map((p) => `${p.x * 1000},${p.y * 562}`).join(' ');
            const anchor = roi.points[0];

            if (roi.kind === 'line') {
              const p1 = roi.points[0];
              const p2 = roi.points[1];
              const midX = ((p1.x + p2.x) / 2) * 1000;
              const midY = ((p1.y + p2.y) / 2) * 562;
              return (
                <g key={roi.id}>
                  <line
                    x1={p1.x * 1000}
                    y1={p1.y * 562}
                    x2={p2.x * 1000}
                    y2={p2.y * 562}
                    stroke={roi.color}
                    strokeWidth={5}
                    strokeLinecap="round"
                  />
                  <circle cx={p1.x * 1000} cy={p1.y * 562} r={7} fill="#ffffff" stroke={roi.color} strokeWidth={3} />
                  <circle cx={p2.x * 1000} cy={p2.y * 562} r={7} fill="#ffffff" stroke={roi.color} strokeWidth={3} />
                  <rect
                    x={midX - 75}
                    y={midY - 30}
                    width={150}
                    height={22}
                    rx={6}
                    fill="rgba(34, 38, 43, 0.84)"
                  />
                  <text
                    x={midX}
                    y={midY - 15}
                    fill="#ffffff"
                    fontSize={12}
                    fontWeight={700}
                    textAnchor="middle"
                  >
                    {roi.name}
                  </text>
                </g>
              );
            }

            return (
              <g key={roi.id}>
                <polygon
                  points={pts}
                  fill={roi.color}
                  fillOpacity={0.2}
                  stroke={roi.color}
                  strokeWidth={3.5}
                />
                {roi.points.map((p, idx) => (
                  <circle
                    key={idx}
                    cx={p.x * 1000}
                    cy={p.y * 562}
                    r={5.5}
                    fill="#ffffff"
                    stroke={roi.color}
                    strokeWidth={2.5}
                  />
                ))}
                <rect
                  x={anchor.x * 1000}
                  y={Math.max(4, anchor.y * 562 - 26)}
                  width={150}
                  height={22}
                  rx={6}
                  fill="rgba(34, 38, 43, 0.84)"
                />
                <text
                  x={anchor.x * 1000 + 8}
                  y={Math.max(19, anchor.y * 562 - 11)}
                  fill="#ffffff"
                  fontSize={12}
                  fontWeight={700}
                >
                  {roi.name}
                </text>
              </g>
            );
          })}

      {/* In-progress Draft Points */}
      {isDrawing && draftPoints.length > 0 && (
        <g>
          <polyline
            points={draftPoints.map((p) => `${p.x * 1000},${p.y * 562}`).join(' ')}
            fill={drawMode === 'polygon' ? 'rgba(132, 204, 22, 0.22)' : 'none'}
            stroke={drawMode === 'line' ? '#ff6b00' : '#84cc16'}
            strokeWidth={4}
            strokeDasharray="8 6"
          />
          {draftPoints.map((p, idx) => (
            <circle
              key={idx}
              cx={p.x * 1000}
              cy={p.y * 562}
              r={7}
              fill="#ffffff"
              stroke={drawMode === 'line' ? '#ff6b00' : '#65a30d'}
              strokeWidth={3}
            />
          ))}
        </g>
      )}
    </svg>
  );
};
