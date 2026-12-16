import * as ort from 'onnxruntime-web';
import type {
  ClassCountBreakdown,
  Point2D,
  RoiCountBreakdown,
  RoiRegion,
  ToolReport,
  TrafficCountConfig,
  VehicleClass,
  VideoSource,
} from '../types/its';

const MODEL_INPUT_SIZE = 960;
const ONNX_CLASSES: VehicleClass[] = [
  'car',
  'truck',
  'bus',
  'pedestrian',
];

let sessionPromise: Promise<ort.InferenceSession> | null = null;

function resolvePublicAssetUrl(relPath: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relPath.replace(/^\/+/, '')}`;
}

async function getOrCreateOnnxSession(): Promise<ort.InferenceSession> {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      ort.env.wasm.wasmPaths = resolvePublicAssetUrl('ort/');
      // Single-threaded WASM avoids SharedArrayBuffer requirements on GitHub Pages (no COOP/COEP headers)
      ort.env.wasm.numThreads = 1;

      const modelUrl = resolvePublicAssetUrl('models/yoloe-26n-seg.onnx');
      try {
        return await ort.InferenceSession.create(modelUrl, {
          executionProviders: ['webgpu', 'wasm'],
        });
      } catch {
        return await ort.InferenceSession.create(modelUrl, {
          executionProviders: ['wasm'],
        });
      }
    })().catch((err) => {
      sessionPromise = null;
      throw err;
    });
  }
  return sessionPromise;
}

interface RawDetection {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  className: VehicleClass;
  confidence: number;
  trackId?: number;
}

function computeIoU(a: RawDetection, b: RawDetection): number {
  const ix1 = Math.max(a.x1, b.x1);
  const iy1 = Math.max(a.y1, b.y1);
  const ix2 = Math.min(a.x2, b.x2);
  const iy2 = Math.min(a.y2, b.y2);
  const iw = Math.max(0, ix2 - ix1);
  const ih = Math.max(0, iy2 - iy1);
  const inter = iw * ih;
  if (inter <= 0) return 0;
  const areaA = Math.max(0, a.x2 - a.x1) * Math.max(0, a.y2 - a.y1);
  const areaB = Math.max(0, b.x2 - b.x1) * Math.max(0, b.y2 - b.y1);
  const union = areaA + areaB - inter;
  return union > 0 ? inter / union : 0;
}

function applyNms(detections: RawDetection[], iouThreshold: number): RawDetection[] {
  const sorted = [...detections].sort((a, b) => b.confidence - a.confidence);
  const kept: RawDetection[] = [];

  for (const det of sorted) {
    let suppressed = false;
    for (const prev of kept) {
      if (prev.className === det.className && computeIoU(prev, det) >= iouThreshold) {
        suppressed = true;
        break;
      }
    }
    if (!suppressed) kept.push(det);
  }
  return kept;
}

class BrowserVehicleTracker {
  private nextId = 1;
  private tracks = new Map<number, { box: RawDetection; missed: number }>();

  assignIds(detections: RawDetection[]): RawDetection[] {
    if (detections.length === 0) {
      for (const [tid, state] of this.tracks.entries()) {
        state.missed += 1;
        if (state.missed > 12) this.tracks.delete(tid);
      }
      return detections;
    }

    const matched = new Set<number>();
    for (const det of detections) {
      const detCx = (det.x1 + det.x2) / 2;
      const detCy = (det.y1 + det.y2) / 2;
      const detDiag = Math.hypot(Math.max(1, det.x2 - det.x1), Math.max(1, det.y2 - det.y1));

      let bestTid: number | null = null;
      let bestScore = 0;

      for (const [tid, state] of this.tracks.entries()) {
        if (matched.has(tid)) continue;
        const iou = computeIoU(det, state.box);
        if (iou >= 0.25 && iou > bestScore) {
          bestScore = iou;
          bestTid = tid;
        } else if (iou === 0) {
          const tcx = (state.box.x1 + state.box.x2) / 2;
          const tcy = (state.box.y1 + state.box.y2) / 2;
          const dist = Math.hypot(detCx - tcx, detCy - tcy);
          if (dist < detDiag * 0.85) {
            const prox = Math.max(0.01, 0.2 - dist / (detDiag * 5));
            if (prox > bestScore) {
              bestScore = prox;
              bestTid = tid;
            }
          }
        }
      }

      if (bestTid !== null) {
        matched.add(bestTid);
        this.tracks.set(bestTid, { box: det, missed: 0 });
        det.trackId = bestTid;
      } else {
        const assigned = this.nextId++;
        matched.add(assigned);
        this.tracks.set(assigned, { box: det, missed: 0 });
        det.trackId = assigned;
      }
    }

    for (const [tid, state] of this.tracks.entries()) {
      if (!matched.has(tid)) {
        state.missed += 1;
        if (state.missed > 12) this.tracks.delete(tid);
      }
    }

    return detections;
  }
}

function pointInPolygon(x: number, y: number, poly: Point2D[], width: number, height: number): boolean {
  const n = poly.length;
  if (n < 3) return false;
  let inside = false;
  let px1 = poly[0].x * width;
  let py1 = poly[0].y * height;

  for (let i = 1; i <= n; i += 1) {
    const pt = poly[i % n];
    const px2 = pt.x * width;
    const py2 = pt.y * height;
    if (y > Math.min(py1, py2) && y <= Math.max(py1, py2) && x <= Math.max(px1, px2)) {
      const xInter = py1 !== py2 ? ((y - py1) * (px2 - px1)) / (py2 - py1) + px1 : px1;
      if (px1 === px2 || x <= xInter) {
        inside = !inside;
      }
    }
    px1 = px2;
    py1 = py2;
  }
  return inside;
}

function drawAnnotatedFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  width: number,
  height: number,
  rois: RoiRegion[],
  detections: RawDetection[],
  classCounts: { label: string; count: number }[]
): void {
  ctx.drawImage(video, 0, 0, width, height);

  // Draw enabled polygon ROIs
  for (const roi of rois) {
    if (roi.points.length < 3) continue;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(roi.points[0].x * width, roi.points[0].y * height);
    for (let i = 1; i < roi.points.length; i += 1) {
      ctx.lineTo(roi.points[i].x * width, roi.points[i].y * height);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(132, 204, 22, 0.18)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#65a30d';
    ctx.stroke();

    const ax = roi.points[0].x * width;
    const ay = Math.max(20, roi.points[0].y * height - 6);
    ctx.font = '700 13px Roboto, sans-serif';
    const tw = ctx.measureText(roi.name).width;
    ctx.fillStyle = 'rgba(34, 38, 43, 0.85)';
    ctx.fillRect(ax, ay - 16, tw + 12, 20);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(roi.name, ax + 6, ay - 2);
    ctx.restore();
  }

  // Draw YOLO bounding boxes & labels
  for (const det of detections) {
    const bw = det.x2 - det.x1;
    const bh = det.y2 - det.y1;
    const label = `${det.className} ${det.confidence.toFixed(2)}${
      det.trackId !== undefined ? ` #${det.trackId}` : ''
    }`;

    ctx.save();
    ctx.strokeStyle = '#ff6b00';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(det.x1, det.y1, bw, bh);

    ctx.font = '700 12px Roboto, sans-serif';
    const textWidth = ctx.measureText(label).width;
    const tagY = Math.max(18, det.y1);
    ctx.fillStyle = '#ff6b00';
    ctx.fillRect(det.x1, tagY - 18, textWidth + 10, 18);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, det.x1 + 5, tagY - 4);
    ctx.restore();
  }

  // Draw live cumulative class counts HUD on top of the frame
  if (classCounts.length > 0) {
    const summary = classCounts.map((c) => `${c.label}: ${c.count}`).join('  |  ');
    ctx.save();
    ctx.font = '700 14px Roboto, sans-serif';
    const textW = ctx.measureText(summary).width;
    const padX = 12;
    const boxX = 12;
    const boxY = 12;
    const boxW = textW + padX * 2 + 5;
    const boxH = 30;
    ctx.fillStyle = 'rgba(22, 24, 28, 0.86)';
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.fillStyle = '#ff6b00';
    ctx.fillRect(boxX, boxY, 5, boxH);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(summary, boxX + 5 + padX, boxY + 20);
    ctx.restore();
  }
}

function pickSupportedRecorderMime(): string | undefined {
  const candidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  if (typeof MediaRecorder === 'undefined') return undefined;
  return candidates.find((m) => MediaRecorder.isTypeSupported(m));
}

function loadOffscreenVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    if (!url.startsWith('blob:') && !url.startsWith('/')) {
      video.crossOrigin = 'anonymous';
    }
    video.onloadedmetadata = () => resolve(video);
    video.onerror = () =>
      reject(
        new Error(
          'Failed to decode video in browser. Ensure the MP4 URL supports CORS or use a preset/uploaded MP4.'
        )
      );
    video.src = url;
  });
}

function seekVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve) => {
    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    video.addEventListener('seeked', onSeeked);
    video.currentTime = timeSec;
  });
}

/**
 * Runs YOLOE-26 Nano ONNX directly in the browser via onnxruntime-web,
 * counts vehicles crossing enabled polygon ROIs, and records an annotated WebM proof video.
 */
export async function runBrowserOnnxTrafficCount(
  source: VideoSource,
  config: TrafficCountConfig,
  onProgress?: (pct: number) => void
): Promise<ToolReport> {
  const effectiveRois = config.rois.filter((roi) => roi.enabled && roi.points.length >= 3);
  if (effectiveRois.length === 0) {
    throw new Error(
      'No enabled polygon Region of Interest (ROI) is defined. Please draw at least one polygon ROI on the video before running Traffic Count.'
    );
  }

  const allowedClasses =
    config.targetClasses.length > 0 ? config.targetClasses : (['car'] as VehicleClass[]);
  const allowedSet = new Set<VehicleClass>(allowedClasses);

  onProgress?.(5);
  const session = await getOrCreateOnnxSession();
  onProgress?.(15);

  const video = await loadOffscreenVideo(source.url);
  const vw = video.videoWidth || 1280;
  const vh = video.videoHeight || 720;
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;

  // Output canvas size (cap to 960px wide for smooth browser MediaRecorder encoding)
  const outScale = vw > 960 ? 960 / vw : 1;
  const outW = Math.round(vw * outScale);
  const outH = Math.round(vh * outScale);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) throw new Error('Unable to acquire 2D canvas context.');

  // Preprocessing 960x960 letterbox canvas
  const prepCanvas = document.createElement('canvas');
  prepCanvas.width = MODEL_INPUT_SIZE;
  prepCanvas.height = MODEL_INPUT_SIZE;
  const prepCtx = prepCanvas.getContext('2d', { willReadFrequently: true });
  if (!prepCtx) throw new Error('Unable to acquire preprocessing canvas context.');

  const scale = Math.min(MODEL_INPUT_SIZE / vw, MODEL_INPUT_SIZE / vh);
  const nw = Math.round(vw * scale);
  const nh = Math.round(vh * scale);
  const padX = Math.floor((MODEL_INPUT_SIZE - nw) / 2);
  const padY = Math.floor((MODEL_INPUT_SIZE - nh) / 2);

  // Sample timestamps across the clip according to frameStride (1x / 2x / 5x)
  const stepSec = 0.2 * config.frameStride;
  const maxSamples = 90;
  const timestamps: number[] = [];
  for (let t = 0; t < duration && timestamps.length < maxSamples; t += stepSec) {
    timestamps.push(Math.min(duration - 0.05, t));
  }
  if (timestamps.length === 0) timestamps.push(0);

  // Start recording annotated output frames into a playable WebM Blob
  const mimeType = pickSupportedRecorderMime();
  let recorder: MediaRecorder | null = null;
  const recordedChunks: Blob[] = [];
  if (mimeType && typeof outCanvas.captureStream === 'function') {
    const stream = outCanvas.captureStream(10);
    recorder = new MediaRecorder(stream, { mimeType });
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) recordedChunks.push(ev.data);
    };
    recorder.start(250);
  }

  const tracker = new BrowserVehicleTracker();
  const countedKeysPerRoi = new Map<string, Set<string>>();
  for (const roi of effectiveRois) countedKeysPerRoi.set(roi.id, new Set());
  const trackLastY = new Map<string, number>();

  const classInbound = new Map<VehicleClass, number>();
  const classOutbound = new Map<VehicleClass, number>();
  const classConfs = new Map<VehicleClass, number[]>();
  for (const cls of allowedClasses) {
    classInbound.set(cls, 0);
    classOutbound.set(cls, 0);
    classConfs.set(cls, []);
  }

  const roiInbound = new Map<string, number>();
  const roiOutbound = new Map<string, number>();
  for (const roi of effectiveRois) {
    roiInbound.set(roi.id, 0);
    roiOutbound.set(roi.id, 0);
  }

  const floatBuffer = new Float32Array(3 * MODEL_INPUT_SIZE * MODEL_INPUT_SIZE);
  const pixelCount = MODEL_INPUT_SIZE * MODEL_INPUT_SIZE;
  const inputName = session.inputNames[0] || 'images';
  const outputName = session.outputNames[0] || 'output0';

  for (let idx = 0; idx < timestamps.length; idx += 1) {
    await seekVideo(video, timestamps[idx]);

    prepCtx.fillStyle = 'rgb(114, 114, 114)';
    prepCtx.fillRect(0, 0, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE);
    prepCtx.drawImage(video, padX, padY, nw, nh);

    let imgData: ImageData;
    try {
      imgData = prepCtx.getImageData(0, 0, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE);
    } catch {
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      throw new Error(
        'Browser blocked pixel access on this remote MP4 URL (missing CORS headers). Use a preset video, upload the MP4 file, or switch to Python REST API mode.'
      );
    }

    const rgba = imgData.data;
    for (let p = 0; p < pixelCount; p += 1) {
      const base = p * 4;
      floatBuffer[p] = rgba[base] / 255;
      floatBuffer[pixelCount + p] = rgba[base + 1] / 255;
      floatBuffer[2 * pixelCount + p] = rgba[base + 2] / 255;
    }

    const inputTensor = new ort.Tensor('float32', floatBuffer, [
      1,
      3,
      MODEL_INPUT_SIZE,
      MODEL_INPUT_SIZE,
    ]);
    const outputs = await session.run({ [inputName]: inputTensor });
    const out0 = outputs[outputName];
    const data = out0.data as Float32Array;
    const numAnchors = out0.dims[2] || 18900;

    const rawCandidates: RawDetection[] = [];
    for (let a = 0; a < numAnchors; a += 1) {
      let bestScore = 0;
      let bestClsIdx = -1;
      for (let c = 0; c < ONNX_CLASSES.length; c += 1) {
        const s = data[(4 + c) * numAnchors + a];
        if (s > bestScore) {
          bestScore = s;
          bestClsIdx = c;
        }
      }

      if (bestClsIdx === -1 || bestScore < config.confidenceThreshold) continue;
      const clsName = ONNX_CLASSES[bestClsIdx];
      if (!allowedSet.has(clsName)) continue;

      const cx = data[a];
      const cy = data[numAnchors + a];
      const bw = data[2 * numAnchors + a];
      const bh = data[3 * numAnchors + a];

      // Convert letterboxed 960x960 coords -> output canvas coords (outW x outH)
      const x1 = Math.max(0, ((cx - bw / 2 - padX) / scale) * outScale);
      const y1 = Math.max(0, ((cy - bh / 2 - padY) / scale) * outScale);
      const x2 = Math.min(outW, ((cx + bw / 2 - padX) / scale) * outScale);
      const y2 = Math.min(outH, ((cy + bh / 2 - padY) / scale) * outScale);
      if (x2 <= x1 || y2 <= y1) continue;

      rawCandidates.push({
        x1,
        y1,
        x2,
        y2,
        className: clsName,
        confidence: bestScore,
      });
    }

    const nmsDetections = applyNms(rawCandidates, config.iouThreshold);
    const tracked = tracker.assignIds(nmsDetections);

    for (const det of tracked) {
      const anchorX = (det.x1 + det.x2) / 2;
      const anchorY = det.y2 - 0.15 * Math.max(0, det.y2 - det.y1);
      const trackKey = `track-${det.trackId}`;
      const prevY = trackLastY.get(trackKey);
      trackLastY.set(trackKey, anchorY);

      for (const roi of effectiveRois) {
        const seen = countedKeysPerRoi.get(roi.id)!;
        if (seen.has(trackKey)) continue;
        if (pointInPolygon(anchorX, anchorY, roi.points, outW, outH)) {
          seen.add(trackKey);
          const dir: 'inbound' | 'outbound' =
            roi.direction === 'inbound'
              ? 'inbound'
              : roi.direction === 'outbound'
              ? 'outbound'
              : prevY === undefined || anchorY >= prevY
              ? 'inbound'
              : 'outbound';

          if (dir === 'inbound') {
            roiInbound.set(roi.id, (roiInbound.get(roi.id) || 0) + 1);
            classInbound.set(det.className, (classInbound.get(det.className) || 0) + 1);
          } else {
            roiOutbound.set(roi.id, (roiOutbound.get(roi.id) || 0) + 1);
            classOutbound.set(det.className, (classOutbound.get(det.className) || 0) + 1);
          }
          classConfs.get(det.className)?.push(det.confidence);
        }
      }
    }

    const liveCounts = allowedClasses.map((cls) => ({
      label: cls.charAt(0).toUpperCase() + cls.slice(1),
      count: (classInbound.get(cls) || 0) + (classOutbound.get(cls) || 0),
    }));
    drawAnnotatedFrame(outCtx, video, outW, outH, effectiveRois, tracked, liveCounts);
    // Yield briefly so captureStream captures the newly painted frame
    await new Promise((r) => setTimeout(r, 40));

    onProgress?.(15 + Math.round(((idx + 1) / timestamps.length) * 82));
  }

  let processedVideoUrl: string | undefined;
  if (recorder && recorder.state !== 'inactive') {
    processedVideoUrl = await new Promise<string | undefined>((resolve) => {
      recorder!.onstop = () => {
        if (recordedChunks.length > 0) {
          const blob = new Blob(recordedChunks, { type: mimeType || 'video/webm' });
          resolve(URL.createObjectURL(blob));
        } else {
          resolve(undefined);
        }
      };
      recorder!.stop();
    });
  }

  onProgress?.(100);

  const classBreakdown: ClassCountBreakdown[] = allowedClasses
    .map((vehicleClass) => {
      const inbound = classInbound.get(vehicleClass) || 0;
      const outbound = classOutbound.get(vehicleClass) || 0;
      const confs = classConfs.get(vehicleClass) || [];
      const avgConfidence =
        confs.length > 0
          ? Number((confs.reduce((acc, v) => acc + v, 0) / confs.length).toFixed(2))
          : 0;
      return {
        vehicleClass,
        inbound,
        outbound,
        total: inbound + outbound,
        avgConfidence,
      };
    })
    .sort((a, b) => b.total - a.total);

  const roiBreakdown: RoiCountBreakdown[] = effectiveRois.map((roi) => {
    const inbound = roiInbound.get(roi.id) || 0;
    const outbound = roiOutbound.get(roi.id) || 0;
    return {
      roiId: roi.id,
      roiName: roi.name,
      kind: 'polygon',
      inbound,
      outbound,
      total: inbound + outbound,
    };
  });

  return {
    id: `rpt-${Date.now()}`,
    toolId: 'traffic-count',
    toolName: 'Traffic Count',
    createdAt: new Date().toISOString(),
    sourceLabel: source.label,
    sourceType: source.type,
    sourceUrl: source.url,
    processedVideoUrl,
    executionMode: 'browser-onnx',
    modelName: 'YOLOE-26N (ONNX Web)',
    rois: effectiveRois,
    classBreakdown,
    roiBreakdown,
    notes: `Processed ${timestamps.length} sampled frames in browser using YOLOE-26n ONNX (${MODEL_INPUT_SIZE}x${MODEL_INPUT_SIZE}).`,
  };
}
