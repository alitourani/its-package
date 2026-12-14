import React, { useEffect, useRef } from 'react';

interface DemoRoadwayCanvasProps {
  playing: boolean;
}

interface SimVehicle {
  x: number;
  lane: number;
  width: number;
  height: number;
  speed: number;
  color: string;
  label: string;
}

const INITIAL_VEHICLES: SimVehicle[] = [
  { x: 60, lane: 0, width: 58, height: 26, speed: 2.3, color: '#ff6b00', label: 'Car' },
  { x: 340, lane: 0, width: 92, height: 30, speed: 1.8, color: '#4f5661', label: 'Truck' },
  { x: 700, lane: 1, width: 60, height: 26, speed: 2.7, color: '#84cc16', label: 'Car' },
  { x: 180, lane: 1, width: 56, height: 25, speed: 2.5, color: '#ffffff', label: 'Car' },
  { x: 820, lane: 2, width: 96, height: 30, speed: -2.0, color: '#ff8a33', label: 'Bus' },
  { x: 460, lane: 2, width: 56, height: 25, speed: -2.6, color: '#d1d5db', label: 'Car' },
  { x: 240, lane: 3, width: 62, height: 26, speed: -2.9, color: '#84cc16', label: 'Car' },
  { x: 670, lane: 3, width: 38, height: 18, speed: -3.2, color: '#ff6b00', label: 'Moto' },
];

/**
 * Lightweight synthetic roadway animation so visitors on GitHub Pages can immediately
 * preview ROI drawing and Traffic Count without needing to upload a local video first.
 */
export const DemoRoadwayCanvas: React.FC<DemoRoadwayCanvasProps> = ({ playing }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const vehiclesRef = useRef<SimVehicle[]>(INITIAL_VEHICLES.map((v) => ({ ...v })));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;

    const renderFrame = () => {
      const w = canvas.width;
      const h = canvas.height;

      // Shoulder & vegetation strips (subtle grey/lime tones)
      ctx.fillStyle = '#2d333b';
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = '#3f6212';
      ctx.fillRect(0, 0, w, 62);
      ctx.fillRect(0, h - 62, w, 62);

      // Asphalt surface
      ctx.fillStyle = '#23272e';
      ctx.fillRect(0, 62, w, h - 124);

      // Road outer borders
      ctx.strokeStyle = '#e5e7eb';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 72);
      ctx.lineTo(w, 72);
      ctx.moveTo(0, h - 72);
      ctx.lineTo(w, h - 72);
      ctx.stroke();

      // Center median double orange line
      const midY = h / 2;
      ctx.strokeStyle = '#ff6b00';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, midY - 4);
      ctx.lineTo(w, midY - 4);
      ctx.moveTo(0, midY + 4);
      ctx.lineTo(w, midY + 4);
      ctx.stroke();

      // Dashed lane dividers
      const laneCenters = [126, 218, 344, 436];
      ctx.save();
      ctx.setLineDash([28, 22]);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 2;
      [172, 390].forEach((y) => {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      });
      ctx.restore();

      // Update & draw vehicles
      for (const v of vehiclesRef.current) {
        if (playing) {
          v.x += v.speed;
          if (v.speed > 0 && v.x > w + 40) v.x = -v.width - 40;
          if (v.speed < 0 && v.x < -v.width - 40) v.x = w + 40;
        }

        const cy = laneCenters[v.lane];
        const vy = cy - v.height / 2;

        // Vehicle body
        ctx.fillStyle = v.color;
        ctx.beginPath();
        ctx.roundRect(v.x, vy, v.width, v.height, 6);
        ctx.fill();

        // Subtle detection bounding box overlay preview
        ctx.strokeStyle = '#84cc16';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(v.x - 4, vy - 4, v.width + 8, v.height + 8);

        ctx.fillStyle = 'rgba(22, 24, 28, 0.85)';
        ctx.fillRect(v.x - 4, vy - 20, 44, 15);
        ctx.fillStyle = '#84cc16';
        ctx.font = '700 10px Roboto, sans-serif';
        ctx.fillText(v.label, v.x, vy - 9);
      }

      // Top-left live HUD label
      ctx.fillStyle = 'rgba(22, 24, 28, 0.78)';
      ctx.fillRect(18, 16, 260, 28);
      ctx.fillStyle = '#ffffff';
      ctx.font = '500 12px Roboto, sans-serif';
      ctx.fillText('DEMO ROADWAY STREAM · 4 LANES', 28, 34);

      if (playing) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [playing]);

  return (
    <canvas
      ref={canvasRef}
      width={1000}
      height={562}
      className="video-element"
      aria-label="Synthetic Demo Roadway Video"
    />
  );
};
