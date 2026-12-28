import * as ort from 'onnxruntime-web';
import type {
  ClassCountBreakdown,
  LicensePlateConfig,
  LicensePlateDetection,
  Point2D,
  RoiCountBreakdown,
  RoiRegion,
  ToolReport,
  TrackSummary,
  TrafficCountConfig,
  VehicleClass,
  VehicleTrackingConfig,
  VideoSource,
} from '../types/its';

const MODEL_INPUT_SIZE = 960;
const PROTO_SIZE = 240;
const MASK_DIM = 32;
const ONNX_CLASSES: VehicleClass[] = ['car', 'truck', 'bus', 'pedestrian'];

const TRACK_COLORS_RGB: [number, number, number][] = [
  [255, 107, 0],   // Orange
  [132, 204, 22],  // Lime green
  [0, 191, 255],   // Deep sky cyan
  [255, 105, 180], // Pink
  [255, 215, 0],   // Amber
  [30, 144, 255],  // Electric blue
  [60, 179, 113],  // Emerald
  [153, 50, 204],  // Violet
  [255, 127, 80],  // Coral
  [64, 224, 208],  // Turquoise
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
      // Single-threaded WASM avoids SharedArrayBuffer requirements on GitHub Pages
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
  /** Bounding box in 960x960 letterbox space for slicing 240x240 prototype masks */
  lx1: number;
  ly1: number;
  lx2: number;
  ly2: number;
  maskCoeffs?: Float32Array;
  plateBox?: [number, number, number, number];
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
  private readonly maxMissed: number;

  constructor(maxMissed = 12) {
    this.maxMissed = maxMissed;
  }

  hasTrack(trackId: number): boolean {
    return this.tracks.has(trackId);
  }

  assignIds(detections: RawDetection[]): RawDetection[] {
    if (detections.length === 0) {
      for (const [tid, state] of this.tracks.entries()) {
        state.missed += 1;
        if (state.missed > this.maxMissed) this.tracks.delete(tid);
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
        if (state.missed > this.maxMissed) this.tracks.delete(tid);
      }
    }

    return detections;
  }
}

function pointInPolygon(
  x: number,
  y: number,
  poly: Point2D[],
  width: number,
  height: number
): boolean {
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

function drawRoiPolygonsOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rois: RoiRegion[]
): void {
  for (const roi of rois) {
    if (roi.points.length < 3) continue;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(roi.points[0].x * width, roi.points[0].y * height);
    for (let i = 1; i < roi.points.length; i += 1) {
      ctx.lineTo(roi.points[i].x * width, roi.points[i].y * height);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(132, 204, 22, 0.16)';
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
}

function drawHudOnCanvas(ctx: CanvasRenderingContext2D, summary: string): void {
  if (!summary) return;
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
  drawRoiPolygonsOnCanvas(ctx, width, height, rois);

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

  if (classCounts.length > 0) {
    drawHudOnCanvas(
      ctx,
      classCounts.map((c) => `${c.label}: ${c.count}`).join('  |  ')
    );
  }
}

function drawTrackingFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  width: number,
  height: number,
  rois: RoiRegion[],
  detections: RawDetection[],
  protoData: Float32Array | null,
  maskCanvas: HTMLCanvasElement,
  maskCtx: CanvasRenderingContext2D,
  padX: number,
  padY: number,
  nw: number,
  nh: number,
  scale: number,
  outScale: number,
  maskAlpha: number,
  trackPaths: Map<number, { x: number; y: number }[]>,
  drawTrajectories: boolean,
  hudSummary: string
): Map<number, { cx: number; cy: number }> {
  ctx.drawImage(video, 0, 0, width, height);
  drawRoiPolygonsOnCanvas(ctx, width, height, rois);

  const maskImg = maskCtx.createImageData(PROTO_SIZE, PROTO_SIZE);
  const imgBuf = maskImg.data;
  const protoPlane = PROTO_SIZE * PROTO_SIZE;
  const alphaByte = Math.round(Math.min(0.9, Math.max(0.1, maskAlpha)) * 255);
  const protoRatio = MODEL_INPUT_SIZE / PROTO_SIZE; // 4

  const maskCentroids = new Map<number, { cx: number; cy: number }>();
  const labelSpecs: { x: number; y: number; text: string; rgb: [number, number, number] }[] = [];

  for (const det of detections) {
    const tid = det.trackId ?? 1;
    const rgb = TRACK_COLORS_RGB[(Math.max(1, tid) - 1) % TRACK_COLORS_RGB.length];

    let sumX = 0;
    let sumY = 0;
    let fgCount = 0;
    let minFgY = height;

    if (protoData && det.maskCoeffs) {
      const mx1 = Math.max(0, Math.floor(det.lx1 / protoRatio));
      const my1 = Math.max(0, Math.floor(det.ly1 / protoRatio));
      const mx2 = Math.min(PROTO_SIZE - 1, Math.ceil(det.lx2 / protoRatio));
      const my2 = Math.min(PROTO_SIZE - 1, Math.ceil(det.ly2 / protoRatio));
      const coeffs = det.maskCoeffs;

      for (let my = my1; my <= my2; my += 1) {
        for (let mx = mx1; mx <= mx2; mx += 1) {
          const pIdx = my * PROTO_SIZE + mx;
          let logit = 0;
          for (let k = 0; k < MASK_DIM; k += 1) {
            logit += coeffs[k] * protoData[k * protoPlane + pIdx];
          }
          if (logit > 0) {
            const rgbaIdx = pIdx * 4;
            imgBuf[rgbaIdx] = rgb[0];
            imgBuf[rgbaIdx + 1] = rgb[1];
            imgBuf[rgbaIdx + 2] = rgb[2];
            imgBuf[rgbaIdx + 3] = alphaByte;

            const ox = ((mx * protoRatio - padX) / scale) * outScale;
            const oy = ((my * protoRatio - padY) / scale) * outScale;
            sumX += ox;
            sumY += oy;
            fgCount += 1;
            if (oy < minFgY) minFgY = oy;
          }
        }
      }
    }

    const cx = fgCount > 0 ? sumX / fgCount : (det.x1 + det.x2) / 2;
    const cy = fgCount > 0 ? sumY / fgCount : (det.y1 + det.y2) / 2;
    const topY = fgCount > 0 ? minFgY : det.y1;
    maskCentroids.set(tid, { cx, cy });

    if (fgCount === 0) {
      // Fallback elliptical semantic area if prototype mask has zero active pixels
      ctx.save();
      ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${maskAlpha})`;
      ctx.beginPath();
      ctx.ellipse(
        cx,
        cy,
        Math.max(4, (det.x2 - det.x1) / 2),
        Math.max(4, (det.y2 - det.y1) / 2),
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.restore();
    }

    labelSpecs.push({
      x: cx,
      y: topY,
      text: `ID #${tid} · ${det.className}`,
      rgb,
    });
  }

  // Composite all segmentation masks cleanly in one un-letterboxed drawImage pass
  maskCtx.putImageData(maskImg, 0, 0);
  ctx.drawImage(
    maskCanvas,
    padX / protoRatio,
    padY / protoRatio,
    nw / protoRatio,
    nh / protoRatio,
    0,
    0,
    width,
    height
  );

  // Draw track trajectory lines across frames
  if (drawTrajectories) {
    for (const [tid, pts] of trackPaths.entries()) {
      if (pts.length < 2) continue;
      const rgb = TRACK_COLORS_RGB[(Math.max(1, tid) - 1) % TRACK_COLORS_RGB.length];
      ctx.save();
      ctx.strokeStyle = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();

      const last = pts[pts.length - 1];
      ctx.fillStyle = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
      ctx.beginPath();
      ctx.arc(last.x, last.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Draw Track ID badges on top of segmentation masks
  for (const spec of labelSpecs) {
    ctx.save();
    ctx.font = '700 12px Roboto, sans-serif';
    const textW = ctx.measureText(spec.text).width;
    const bx = Math.max(4, spec.x - textW / 2 - 5);
    const by = Math.max(20, spec.y - 4);
    ctx.fillStyle = `rgb(${spec.rgb[0]}, ${spec.rgb[1]}, ${spec.rgb[2]})`;
    ctx.fillRect(bx, by - 17, textW + 10, 17);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(spec.text, bx + 5, by - 4);
    ctx.restore();
  }

  // Highlight detected license plate rectangles inside segmented masks
  for (const det of detections) {
    if (!det.plateBox) continue;
    const [px1, py1, px2, py2] = det.plateBox;
    const tid = det.trackId ?? 1;
    const lpLabel = `Plate #${tid}`;
    ctx.save();
    ctx.strokeStyle = '#ffd700';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(px1, py1, px2 - px1, py2 - py1);
    ctx.font = '700 11px Roboto, sans-serif';
    const lw = ctx.measureText(lpLabel).width;
    const topY = Math.max(16, py1);
    ctx.fillStyle = '#ffd700';
    ctx.fillRect(px1, topY - 15, lw + 8, 15);
    ctx.fillStyle = '#16181c';
    ctx.fillText(lpLabel, px1 + 4, topY - 3);
    ctx.restore();
  }

  drawHudOnCanvas(ctx, hudSummary);
  return maskCentroids;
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

interface SharedPipelineContext {
  effectiveRois: RoiRegion[];
  allowedClasses: VehicleClass[];
  allowedSet: Set<VehicleClass>;
  session: ort.InferenceSession;
  video: HTMLVideoElement;
  outW: number;
  outH: number;
  outCanvas: HTMLCanvasElement;
  outCtx: CanvasRenderingContext2D;
  prepCtx: CanvasRenderingContext2D;
  scale: number;
  nw: number;
  nh: number;
  padX: number;
  padY: number;
  outScale: number;
  timestamps: number[];
  recorder: MediaRecorder | null;
  recordedChunks: Blob[];
  mimeType: string | undefined;
  floatBuffer: Float32Array;
  inputName: string;
  output0Name: string;
  output1Name: string | undefined;
}

async function initSharedOnnxContext(
  source: VideoSource,
  rois: RoiRegion[],
  targetClasses: VehicleClass[],
  frameStride: 1 | 2 | 5,
  onProgress?: (pct: number) => void
): Promise<SharedPipelineContext> {
  const effectiveRois = rois.filter((roi) => roi.enabled && roi.points.length >= 3);
  if (effectiveRois.length === 0) {
    throw new Error(
      'No enabled polygon Region of Interest (ROI) is defined. Please draw at least one polygon ROI on the video before running this tool.'
    );
  }

  const allowedClasses = targetClasses.length > 0 ? targetClasses : (['car'] as VehicleClass[]);
  const allowedSet = new Set<VehicleClass>(allowedClasses);

  onProgress?.(5);
  const session = await getOrCreateOnnxSession();
  onProgress?.(15);

  const video = await loadOffscreenVideo(source.url);
  const vw = video.videoWidth || 1280;
  const vh = video.videoHeight || 720;
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;

  const outScale = vw > 960 ? 960 / vw : 1;
  const outW = Math.round(vw * outScale);
  const outH = Math.round(vh * outScale);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) throw new Error('Unable to acquire 2D canvas context.');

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

  const stepSec = 0.2 * frameStride;
  const maxSamples = 90;
  const timestamps: number[] = [];
  for (let t = 0; t < duration && timestamps.length < maxSamples; t += stepSec) {
    timestamps.push(Math.min(duration - 0.05, t));
  }
  if (timestamps.length === 0) timestamps.push(0);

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

  return {
    effectiveRois,
    allowedClasses,
    allowedSet,
    session,
    video,
    outW,
    outH,
    outCanvas,
    outCtx,
    prepCtx,
    scale,
    nw,
    nh,
    padX,
    padY,
    outScale,
    timestamps,
    recorder,
    recordedChunks,
    mimeType,
    floatBuffer: new Float32Array(3 * MODEL_INPUT_SIZE * MODEL_INPUT_SIZE),
    inputName: session.inputNames[0] || 'images',
    output0Name: session.outputNames[0] || 'output0',
    output1Name: session.outputNames[1],
  };
}

async function runFrameInference(
  ctx: SharedPipelineContext,
  timeSec: number,
  confThreshold: number,
  iouThreshold: number,
  extractMasks: boolean
): Promise<{ detections: RawDetection[]; protoData: Float32Array | null }> {
  await seekVideo(ctx.video, timeSec);

  ctx.prepCtx.fillStyle = 'rgb(114, 114, 114)';
  ctx.prepCtx.fillRect(0, 0, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE);
  ctx.prepCtx.drawImage(ctx.video, ctx.padX, ctx.padY, ctx.nw, ctx.nh);

  let imgData: ImageData;
  try {
    imgData = ctx.prepCtx.getImageData(0, 0, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE);
  } catch {
    if (ctx.recorder && ctx.recorder.state !== 'inactive') ctx.recorder.stop();
    throw new Error(
      'Browser blocked pixel access on this remote MP4 URL (missing CORS headers). Use a preset video, upload the MP4 file, or switch to Python REST API mode.'
    );
  }

  const pixelCount = MODEL_INPUT_SIZE * MODEL_INPUT_SIZE;
  const rgba = imgData.data;
  for (let p = 0; p < pixelCount; p += 1) {
    const base = p * 4;
    ctx.floatBuffer[p] = rgba[base] / 255;
    ctx.floatBuffer[pixelCount + p] = rgba[base + 1] / 255;
    ctx.floatBuffer[2 * pixelCount + p] = rgba[base + 2] / 255;
  }

  const inputTensor = new ort.Tensor('float32', ctx.floatBuffer, [
    1,
    3,
    MODEL_INPUT_SIZE,
    MODEL_INPUT_SIZE,
  ]);
  const outputs = await ctx.session.run({ [ctx.inputName]: inputTensor });
  const out0 = outputs[ctx.output0Name];
  const data = out0.data as Float32Array;
  const numChannels = out0.dims[1] || 40;
  const numAnchors = out0.dims[2] || 18900;
  const hasMaskCoeffs = extractMasks && numChannels >= 4 + ONNX_CLASSES.length + MASK_DIM;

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

    if (bestClsIdx === -1 || bestScore < confThreshold) continue;
    const clsName = ONNX_CLASSES[bestClsIdx];
    if (!ctx.allowedSet.has(clsName)) continue;

    const cx = data[a];
    const cy = data[numAnchors + a];
    const bw = data[2 * numAnchors + a];
    const bh = data[3 * numAnchors + a];

    const lx1 = Math.max(0, cx - bw / 2);
    const ly1 = Math.max(0, cy - bh / 2);
    const lx2 = Math.min(MODEL_INPUT_SIZE, cx + bw / 2);
    const ly2 = Math.min(MODEL_INPUT_SIZE, cy + bh / 2);

    const x1 = Math.max(0, ((lx1 - ctx.padX) / ctx.scale) * ctx.outScale);
    const y1 = Math.max(0, ((ly1 - ctx.padY) / ctx.scale) * ctx.outScale);
    const x2 = Math.min(ctx.outW, ((lx2 - ctx.padX) / ctx.scale) * ctx.outScale);
    const y2 = Math.min(ctx.outH, ((ly2 - ctx.padY) / ctx.scale) * ctx.outScale);
    if (x2 <= x1 || y2 <= y1) continue;

    let maskCoeffs: Float32Array | undefined;
    if (hasMaskCoeffs) {
      maskCoeffs = new Float32Array(MASK_DIM);
      const maskStartChannel = 4 + ONNX_CLASSES.length;
      for (let k = 0; k < MASK_DIM; k += 1) {
        maskCoeffs[k] = data[(maskStartChannel + k) * numAnchors + a];
      }
    }

    rawCandidates.push({
      x1,
      y1,
      x2,
      y2,
      lx1,
      ly1,
      lx2,
      ly2,
      maskCoeffs,
      className: clsName,
      confidence: bestScore,
    });
  }

  const detections = applyNms(rawCandidates, iouThreshold);
  const protoData =
    extractMasks && ctx.output1Name && outputs[ctx.output1Name]
      ? (outputs[ctx.output1Name].data as Float32Array)
      : null;

  return { detections, protoData };
}

async function finalizeRecording(ctx: SharedPipelineContext): Promise<string | undefined> {
  if (!ctx.recorder || ctx.recorder.state === 'inactive') return undefined;
  return new Promise<string | undefined>((resolve) => {
    ctx.recorder!.onstop = () => {
      if (ctx.recordedChunks.length > 0) {
        const blob = new Blob(ctx.recordedChunks, { type: ctx.mimeType || 'video/webm' });
        resolve(URL.createObjectURL(blob));
      } else {
        resolve(undefined);
      }
    };
    ctx.recorder!.stop();
  });
}

function buildBreakdowns(
  allowedClasses: VehicleClass[],
  effectiveRois: RoiRegion[],
  classInbound: Map<VehicleClass, number>,
  classOutbound: Map<VehicleClass, number>,
  classConfs: Map<VehicleClass, number[]>,
  roiInbound: Map<string, number>,
  roiOutbound: Map<string, number>
): { classBreakdown: ClassCountBreakdown[]; roiBreakdown: RoiCountBreakdown[] } {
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

  return { classBreakdown, roiBreakdown };
}

/**
 * Runs YOLOE-26 Nano ONNX Traffic Count directly in the browser via onnxruntime-web.
 */
export async function runBrowserOnnxTrafficCount(
  source: VideoSource,
  config: TrafficCountConfig,
  onProgress?: (pct: number) => void
): Promise<ToolReport> {
  const ctx = await initSharedOnnxContext(
    source,
    config.rois,
    config.targetClasses,
    config.frameStride,
    onProgress
  );

  const tracker = new BrowserVehicleTracker();
  const countedKeysPerRoi = new Map<string, Set<string>>();
  for (const roi of ctx.effectiveRois) countedKeysPerRoi.set(roi.id, new Set());
  const trackLastY = new Map<string, number>();

  const classInbound = new Map<VehicleClass, number>();
  const classOutbound = new Map<VehicleClass, number>();
  const classConfs = new Map<VehicleClass, number[]>();
  for (const cls of ctx.allowedClasses) {
    classInbound.set(cls, 0);
    classOutbound.set(cls, 0);
    classConfs.set(cls, []);
  }

  const roiInbound = new Map<string, number>();
  const roiOutbound = new Map<string, number>();
  for (const roi of ctx.effectiveRois) {
    roiInbound.set(roi.id, 0);
    roiOutbound.set(roi.id, 0);
  }

  for (let idx = 0; idx < ctx.timestamps.length; idx += 1) {
    const { detections } = await runFrameInference(
      ctx,
      ctx.timestamps[idx],
      config.confidenceThreshold,
      config.iouThreshold,
      false
    );
    const tracked = tracker.assignIds(detections);

    for (const det of tracked) {
      const anchorX = (det.x1 + det.x2) / 2;
      const anchorY = det.y2 - 0.15 * Math.max(0, det.y2 - det.y1);
      const trackKey = `track-${det.trackId}`;
      const prevY = trackLastY.get(trackKey);
      trackLastY.set(trackKey, anchorY);

      for (const roi of ctx.effectiveRois) {
        const seen = countedKeysPerRoi.get(roi.id)!;
        if (seen.has(trackKey)) continue;
        if (pointInPolygon(anchorX, anchorY, roi.points, ctx.outW, ctx.outH)) {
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

    const liveCounts = ctx.allowedClasses.map((cls) => ({
      label: cls.charAt(0).toUpperCase() + cls.slice(1),
      count: (classInbound.get(cls) || 0) + (classOutbound.get(cls) || 0),
    }));
    drawAnnotatedFrame(ctx.outCtx, ctx.video, ctx.outW, ctx.outH, ctx.effectiveRois, tracked, liveCounts);
    await new Promise((r) => setTimeout(r, 40));

    onProgress?.(15 + Math.round(((idx + 1) / ctx.timestamps.length) * 82));
  }

  const processedVideoUrl = await finalizeRecording(ctx);
  onProgress?.(100);

  const { classBreakdown, roiBreakdown } = buildBreakdowns(
    ctx.allowedClasses,
    ctx.effectiveRois,
    classInbound,
    classOutbound,
    classConfs,
    roiInbound,
    roiOutbound
  );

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
    rois: ctx.effectiveRois,
    classBreakdown,
    roiBreakdown,
    notes: `Processed ${ctx.timestamps.length} sampled frames in browser using YOLOE-26n ONNX (${MODEL_INPUT_SIZE}x${MODEL_INPUT_SIZE}).`,
  };
}

/**
 * Runs YOLOE-26 Nano ONNX Vehicle Tracking in the browser:
 * segments vehicles inside enabled polygon ROIs with distinct per-ID colors,
 * renders trajectory paths across frames, and labels each mask with its Track ID.
 */
export async function runBrowserOnnxVehicleTracking(
  source: VideoSource,
  config: VehicleTrackingConfig,
  onProgress?: (pct: number) => void
): Promise<ToolReport> {
  const ctx = await initSharedOnnxContext(
    source,
    config.rois,
    config.targetClasses,
    config.frameStride,
    onProgress
  );

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = PROTO_SIZE;
  maskCanvas.height = PROTO_SIZE;
  const maskCtx = maskCanvas.getContext('2d');
  if (!maskCtx) throw new Error('Unable to acquire segmentation mask canvas context.');

  const tracker = new BrowserVehicleTracker(config.maxAgeFrames);
  const trackPaths = new Map<number, { x: number; y: number }[]>();
  const trackLastY = new Map<number, number>();
  const trackMeta = new Map<
    number,
    { vehicleClass: VehicleClass; roiName: string; framesTracked: number; confidences: number[] }
  >();

  const countedKeysPerRoi = new Map<string, Set<number>>();
  for (const roi of ctx.effectiveRois) countedKeysPerRoi.set(roi.id, new Set());

  const classInbound = new Map<VehicleClass, number>();
  const classOutbound = new Map<VehicleClass, number>();
  const classConfs = new Map<VehicleClass, number[]>();
  for (const cls of ctx.allowedClasses) {
    classInbound.set(cls, 0);
    classOutbound.set(cls, 0);
    classConfs.set(cls, []);
  }

  const roiInbound = new Map<string, number>();
  const roiOutbound = new Map<string, number>();
  for (const roi of ctx.effectiveRois) {
    roiInbound.set(roi.id, 0);
    roiOutbound.set(roi.id, 0);
  }

  for (let idx = 0; idx < ctx.timestamps.length; idx += 1) {
    const { detections, protoData } = await runFrameInference(
      ctx,
      ctx.timestamps[idx],
      config.confidenceThreshold,
      config.iouThreshold,
      true
    );
    const tracked = tracker.assignIds(detections);

    const inRoiDetections: RawDetection[] = [];
    const activeIdsThisFrame = new Set<number>();

    for (const det of tracked) {
      const cx = (det.x1 + det.x2) / 2;
      const cy = (det.y1 + det.y2) / 2;

      const matchingRoi = ctx.effectiveRois.find((roi) =>
        pointInPolygon(cx, cy, roi.points, ctx.outW, ctx.outH)
      );
      if (!matchingRoi) continue;

      const tid = det.trackId ?? 1;
      inRoiDetections.push(det);
      activeIdsThisFrame.add(tid);

      const prevY = trackLastY.get(tid);
      trackLastY.set(tid, cy);

      let meta = trackMeta.get(tid);
      if (!meta) {
        meta = {
          vehicleClass: det.className,
          roiName: matchingRoi.name,
          framesTracked: 0,
          confidences: [],
        };
        trackMeta.set(tid, meta);
      }
      meta.framesTracked += 1;
      meta.confidences.push(det.confidence);

      const seen = countedKeysPerRoi.get(matchingRoi.id)!;
      if (!seen.has(tid)) {
        seen.add(tid);
        const dir: 'inbound' | 'outbound' =
          matchingRoi.direction === 'inbound'
            ? 'inbound'
            : matchingRoi.direction === 'outbound'
            ? 'outbound'
            : prevY === undefined || cy >= prevY
            ? 'inbound'
            : 'outbound';
        if (dir === 'inbound') {
          roiInbound.set(matchingRoi.id, (roiInbound.get(matchingRoi.id) || 0) + 1);
          classInbound.set(det.className, (classInbound.get(det.className) || 0) + 1);
        } else {
          roiOutbound.set(matchingRoi.id, (roiOutbound.get(matchingRoi.id) || 0) + 1);
          classOutbound.set(det.className, (classOutbound.get(det.className) || 0) + 1);
        }
        classConfs.get(det.className)?.push(det.confidence);
      }
    }

    for (const tid of trackPaths.keys()) {
      if (!activeIdsThisFrame.has(tid) && !tracker.hasTrack(tid)) {
        trackPaths.delete(tid);
      }
    }

    const activePaths = new Map<number, { x: number; y: number }[]>();
    for (const det of inRoiDetections) {
      const tid = det.trackId ?? 1;
      const existing = trackPaths.get(tid) || [];
      activePaths.set(tid, existing);
    }

    const hudSummary = `Active Tracks: ${inRoiDetections.length}  |  Unique Tracked: ${trackMeta.size}`;
    const centroids = drawTrackingFrame(
      ctx.outCtx,
      ctx.video,
      ctx.outW,
      ctx.outH,
      ctx.effectiveRois,
      inRoiDetections,
      protoData,
      maskCanvas,
      maskCtx,
      ctx.padX,
      ctx.padY,
      ctx.nw,
      ctx.nh,
      ctx.scale,
      ctx.outScale,
      config.maskAlpha,
      activePaths,
      config.drawTrajectories,
      hudSummary
    );

    // Append mask centroids to trajectory history for subsequent frames
    for (const [tid, pos] of centroids.entries()) {
      const path = trackPaths.get(tid) || [];
      path.push({ x: pos.cx, y: pos.cy });
      if (path.length > config.trailLength) {
        path.splice(0, path.length - config.trailLength);
      }
      trackPaths.set(tid, path);
    }

    await new Promise((r) => setTimeout(r, 40));
    onProgress?.(15 + Math.round(((idx + 1) / ctx.timestamps.length) * 82));
  }

  const processedVideoUrl = await finalizeRecording(ctx);
  onProgress?.(100);

  const { classBreakdown, roiBreakdown } = buildBreakdowns(
    ctx.allowedClasses,
    ctx.effectiveRois,
    classInbound,
    classOutbound,
    classConfs,
    roiInbound,
    roiOutbound
  );

  const trackSummaries: TrackSummary[] = Array.from(trackMeta.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([trackId, meta]) => ({
      trackId,
      vehicleClass: meta.vehicleClass,
      roiName: meta.roiName,
      framesTracked: meta.framesTracked,
      avgConfidence: Number(
        (meta.confidences.reduce((acc, v) => acc + v, 0) / meta.confidences.length).toFixed(2)
      ),
    }));

  return {
    id: `rpt-${Date.now()}`,
    toolId: 'vehicle-tracking',
    toolName: 'Vehicle Tracking',
    createdAt: new Date().toISOString(),
    sourceLabel: source.label,
    sourceType: source.type,
    sourceUrl: source.url,
    processedVideoUrl,
    executionMode: 'browser-onnx',
    modelName: 'YOLOE-26N-SEG (ONNX Web)',
    rois: ctx.effectiveRois,
    classBreakdown,
    roiBreakdown,
    trackSummaries,
    notes: `Segmented and tracked ${trackSummaries.length} unique vehicle(s) across ${ctx.timestamps.length} sampled frames in browser.`,
  };
}

function detectPlateInSegmentedVehicleBrowser(
  frameCtx: CanvasRenderingContext2D,
  frameW: number,
  frameH: number,
  det: RawDetection,
  protoData: Float32Array | null,
  padX: number,
  padY: number,
  scale: number,
  outScale: number,
  config: LicensePlateConfig,
  cropCanvas: HTMLCanvasElement,
  cropCtx: CanvasRenderingContext2D
): { plateBox: [number, number, number, number]; contrastScore: number; dataUrl: string } | null {
  const x1 = Math.max(0, Math.floor(det.x1));
  const y1 = Math.max(0, Math.floor(det.y1));
  const x2 = Math.min(frameW, Math.ceil(det.x2));
  const y2 = Math.min(frameH, Math.ceil(det.y2));
  const cw = x2 - x1;
  const ch = y2 - y1;
  if (cw < Math.max(24, config.minPlateWidthPx) || ch < 14) return null;

  const imgData = frameCtx.getImageData(x1, y1, cw, ch);
  const rgba = imgData.data;
  const nPx = cw * ch;
  const gray = new Float32Array(nPx);
  for (let i = 0; i < nPx; i += 1) {
    const b = i * 4;
    gray[i] = 0.299 * rgba[b] + 0.587 * rgba[b + 1] + 0.114 * rgba[b + 2];
  }

  // Build semantic segmentation mask over the vehicle crop
  const mask = new Uint8Array(nPx);
  const protoPlane = PROTO_SIZE * PROTO_SIZE;
  const protoRatio = MODEL_INPUT_SIZE / PROTO_SIZE;
  let rawMaskCount = 0;

  if (protoData && det.maskCoeffs) {
    const coeffs = det.maskCoeffs;
    for (let py = 0; py < ch; py += 1) {
      const ly = ((y1 + py) / outScale) * scale + padY;
      const my = Math.min(PROTO_SIZE - 1, Math.max(0, Math.round(ly / protoRatio)));
      for (let px = 0; px < cw; px += 1) {
        const lx = ((x1 + px) / outScale) * scale + padX;
        const mx = Math.min(PROTO_SIZE - 1, Math.max(0, Math.round(lx / protoRatio)));
        const pIdx = my * PROTO_SIZE + mx;
        let logit = 0;
        for (let k = 0; k < MASK_DIM; k += 1) {
          logit += coeffs[k] * protoData[k * protoPlane + pIdx];
        }
        if (logit > 0) {
          mask[py * cw + px] = 1;
          rawMaskCount += 1;
        }
      }
    }
  } else {
    mask.fill(1);
    rawMaskCount = nPx;
  }

  if (rawMaskCount < 160) return null;

  // Erode mask by 1px so outer car-to-asphalt edges do not trigger false plate rectangles
  const innerMask = new Uint8Array(nPx);
  let innerCount = 0;
  for (let py = 1; py < ch - 1; py += 1) {
    for (let px = 1; px < cw - 1; px += 1) {
      const idx = py * cw + px;
      if (
        mask[idx] &&
        mask[idx - 1] &&
        mask[idx + 1] &&
        mask[idx - cw] &&
        mask[idx + cw]
      ) {
        innerMask[idx] = 1;
        innerCount += 1;
      }
    }
  }
  const activeMask = innerCount >= 100 ? innerMask : mask;

  // Compute horizontal gradient + local horizontal contrast energy inside the vehicle mask
  const energy = new Float32Array(nPx);
  let maxEnergy = 0;
  let energySum = 0;
  let energySamples = 0;
  const halfWin = Math.max(3, Math.min(7, Math.floor(cw / 14)));

  for (let py = 1; py < ch - 1; py += 1) {
    for (let px = 1; px < cw - 1; px += 1) {
      const idx = py * cw + px;
      if (!activeMask[idx]) continue;

      const gx = Math.abs(gray[idx + 1] - gray[idx - 1]);
      let localMin = 255;
      let localMax = 0;
      const sx0 = Math.max(0, px - halfWin);
      const sx1 = Math.min(cw - 1, px + halfWin);
      for (let sx = sx0; sx <= sx1; sx += 1) {
        const v = gray[py * cw + sx];
        if (v < localMin) localMin = v;
        if (v > localMax) localMax = v;
      }
      const val = 0.55 * (localMax - localMin) + 0.45 * gx;
      energy[idx] = val;
      energySum += val;
      energySamples += 1;
      if (val > maxEnergy) maxEnergy = val;
    }
  }

  if (energySamples === 0 || maxEnergy <= 0) return null;
  const threshold = Math.max(24, (energySum / energySamples) * 1.45);

  // Horizontal morphological closing to fuse character strokes into plate blobs
  const binary = new Uint8Array(nPx);
  const closeRadius = Math.max(3, Math.min(7, Math.floor(cw / 22)));
  for (let py = 0; py < ch; py += 1) {
    for (let px = 0; px < cw; px += 1) {
      if (energy[py * cw + px] < threshold) continue;
      const endX = Math.min(cw - 1, px + closeRadius);
      for (let kx = Math.max(0, px - 1); kx <= endX; kx += 1) {
        binary[py * cw + kx] = 1;
      }
    }
  }

  // Connected-component labeling (4-connected) to extract rectangular candidates
  const visited = new Uint8Array(nPx);
  const queue = new Int32Array(nPx);
  let bestScore = -1;
  let bestCandidate: { rx: number; ry: number; rw: number; rh: number; contrast: number } | null =
    null;

  for (let start = 0; start < nPx; start += 1) {
    if (!binary[start] || visited[start]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;

    let rx1 = cw;
    let ry1 = ch;
    let rx2 = 0;
    let ry2 = 0;

    while (head < tail) {
      const curr = queue[head++];
      const cy = Math.floor(curr / cw);
      const cx = curr - cy * cw;
      if (cx < rx1) rx1 = cx;
      if (cx > rx2) rx2 = cx;
      if (cy < ry1) ry1 = cy;
      if (cy > ry2) ry2 = cy;

      if (cx > 0 && binary[curr - 1] && !visited[curr - 1]) {
        visited[curr - 1] = 1;
        queue[tail++] = curr - 1;
      }
      if (cx + 1 < cw && binary[curr + 1] && !visited[curr + 1]) {
        visited[curr + 1] = 1;
        queue[tail++] = curr + 1;
      }
      if (cy > 0 && binary[curr - cw] && !visited[curr - cw]) {
        visited[curr - cw] = 1;
        queue[tail++] = curr - cw;
      }
      if (cy + 1 < ch && binary[curr + cw] && !visited[curr + cw]) {
        visited[curr + cw] = 1;
        queue[tail++] = curr + cw;
      }
    }

    const rw = rx2 - rx1 + 1;
    const rh = ry2 - ry1 + 1;
    if (rw < config.minPlateWidthPx || rh < 5) continue;

    const aspect = rw / rh;
    if (aspect < config.minAspectRatio || aspect > config.maxAspectRatio) continue;

    const rectArea = rw * rh;
    const relArea = rectArea / Math.max(1, rawMaskCount);
    if (relArea < 0.005 || relArea > 0.28) continue;

    let covered = 0;
    const patchVals: number[] = [];
    for (let yy = ry1; yy <= ry2; yy += 1) {
      for (let xx = rx1; xx <= rx2; xx += 1) {
        const i = yy * cw + xx;
        if (mask[i]) covered += 1;
        patchVals.push(gray[i]);
      }
    }
    if (covered / rectArea < 0.55) continue;

    patchVals.sort((a, b) => a - b);
    const p10 = patchVals[Math.floor(patchVals.length * 0.1)] ?? 0;
    const p90 = patchVals[Math.min(patchVals.length - 1, Math.floor(patchVals.length * 0.9))] ?? 0;
    const contrastSpan = p90 - p10;
    if (contrastSpan < config.minContrast) continue;

    const midY = Math.floor((ry1 + ry2) / 2);
    let midMean = 0;
    for (let xx = rx1; xx <= rx2; xx += 1) midMean += gray[midY * cw + xx];
    midMean /= rw;
    let transitions = 0;
    let prevAbove = gray[midY * cw + rx1] >= midMean;
    for (let xx = rx1 + 1; xx <= rx2; xx += 1) {
      const above = gray[midY * cw + xx] >= midMean;
      if (above !== prevAbove) transitions += 1;
      prevAbove = above;
    }
    if (transitions < 3) continue;

    const verticalBias = 0.7 + 0.6 * ((ry1 + rh * 0.5) / ch);
    const score = contrastSpan * (1 + 0.1 * Math.min(transitions, 20)) * verticalBias;
    if (score > bestScore) {
      bestScore = score;
      bestCandidate = { rx: rx1, ry: ry1, rw, rh, contrast: Math.round(contrastSpan * 10) / 10 };
    }
  }

  if (!bestCandidate) return null;

  const targetH = bestCandidate.rh < 40 ? 40 : bestCandidate.rh;
  const targetW = Math.max(1, Math.round((bestCandidate.rw * targetH) / bestCandidate.rh));
  cropCanvas.width = targetW;
  cropCanvas.height = targetH;
  cropCtx.drawImage(
    frameCtx.canvas,
    x1 + bestCandidate.rx,
    y1 + bestCandidate.ry,
    bestCandidate.rw,
    bestCandidate.rh,
    0,
    0,
    targetW,
    targetH
  );

  return {
    plateBox: [
      x1 + bestCandidate.rx,
      y1 + bestCandidate.ry,
      x1 + bestCandidate.rx + bestCandidate.rw,
      y1 + bestCandidate.ry + bestCandidate.rh,
    ],
    contrastScore: bestCandidate.contrast,
    dataUrl: cropCanvas.toDataURL('image/png'),
  };
}

/**
 * Runs YOLOE-26 Nano segmentation + ROI tracking in the browser, then applies
 * classical non-ML contrast/rectangle license plate detection inside each vehicle mask.
 */
export async function runBrowserOnnxLicensePlate(
  source: VideoSource,
  config: LicensePlateConfig,
  onProgress?: (pct: number) => void
): Promise<ToolReport> {
  const ctx = await initSharedOnnxContext(
    source,
    config.rois,
    config.targetClasses,
    config.frameStride,
    onProgress
  );

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = PROTO_SIZE;
  maskCanvas.height = PROTO_SIZE;
  const maskCtx = maskCanvas.getContext('2d');
  if (!maskCtx) throw new Error('Unable to acquire segmentation mask canvas context.');

  const cleanFrameCanvas = document.createElement('canvas');
  cleanFrameCanvas.width = ctx.outW;
  cleanFrameCanvas.height = ctx.outH;
  const cleanFrameCtx = cleanFrameCanvas.getContext('2d', { willReadFrequently: true });
  if (!cleanFrameCtx) throw new Error('Unable to acquire clean frame canvas context.');

  const cropCanvas = document.createElement('canvas');
  const cropCtx = cropCanvas.getContext('2d');
  if (!cropCtx) throw new Error('Unable to acquire plate crop canvas context.');

  const tracker = new BrowserVehicleTracker(15);
  const trackPaths = new Map<number, { x: number; y: number }[]>();
  const trackLastY = new Map<number, number>();
  const bestPlatesByTrack = new Map<number, LicensePlateDetection>();
  const countedKeysPerRoi = new Map<string, Set<number>>();
  for (const roi of ctx.effectiveRois) countedKeysPerRoi.set(roi.id, new Set());

  const classInbound = new Map<VehicleClass, number>();
  const classOutbound = new Map<VehicleClass, number>();
  const classConfs = new Map<VehicleClass, number[]>();
  for (const cls of ctx.allowedClasses) {
    classInbound.set(cls, 0);
    classOutbound.set(cls, 0);
    classConfs.set(cls, []);
  }

  const roiInbound = new Map<string, number>();
  const roiOutbound = new Map<string, number>();
  for (const roi of ctx.effectiveRois) {
    roiInbound.set(roi.id, 0);
    roiOutbound.set(roi.id, 0);
  }

  for (let idx = 0; idx < ctx.timestamps.length; idx += 1) {
    const timeSec = ctx.timestamps[idx];
    const { detections, protoData } = await runFrameInference(
      ctx,
      timeSec,
      config.confidenceThreshold,
      config.iouThreshold,
      true
    );
    const tracked = tracker.assignIds(detections);

    cleanFrameCtx.drawImage(ctx.video, 0, 0, ctx.outW, ctx.outH);

    const inRoiDetections: RawDetection[] = [];
    const activeIdsThisFrame = new Set<number>();

    for (const det of tracked) {
      const cx = (det.x1 + det.x2) / 2;
      const cy = (det.y1 + det.y2) / 2;
      const matchingRoi = ctx.effectiveRois.find((roi) =>
        pointInPolygon(cx, cy, roi.points, ctx.outW, ctx.outH)
      );
      if (!matchingRoi) continue;

      const tid = det.trackId ?? 1;
      inRoiDetections.push(det);
      activeIdsThisFrame.add(tid);

      const prevY = trackLastY.get(tid);
      trackLastY.set(tid, cy);

      const seen = countedKeysPerRoi.get(matchingRoi.id)!;
      if (!seen.has(tid)) {
        seen.add(tid);
        const dir: 'inbound' | 'outbound' =
          matchingRoi.direction === 'inbound'
            ? 'inbound'
            : matchingRoi.direction === 'outbound'
            ? 'outbound'
            : prevY === undefined || cy >= prevY
            ? 'inbound'
            : 'outbound';
        if (dir === 'inbound') {
          roiInbound.set(matchingRoi.id, (roiInbound.get(matchingRoi.id) || 0) + 1);
          classInbound.set(det.className, (classInbound.get(det.className) || 0) + 1);
        } else {
          roiOutbound.set(matchingRoi.id, (roiOutbound.get(matchingRoi.id) || 0) + 1);
          classOutbound.set(det.className, (classOutbound.get(det.className) || 0) + 1);
        }
        classConfs.get(det.className)?.push(det.confidence);
      }

      const plateHit = detectPlateInSegmentedVehicleBrowser(
        cleanFrameCtx,
        ctx.outW,
        ctx.outH,
        det,
        protoData,
        ctx.padX,
        ctx.padY,
        ctx.scale,
        ctx.outScale,
        config,
        cropCanvas,
        cropCtx
      );

      if (plateHit) {
        det.plateBox = plateHit.plateBox;
        const prevBest = bestPlatesByTrack.get(tid);
        if (!prevBest || plateHit.contrastScore > prevBest.contrastScore) {
          bestPlatesByTrack.set(tid, {
            id: `lp-${tid}`,
            trackId: tid,
            vehicleClass: det.className,
            roiName: matchingRoi.name,
            videoTimeSec: Number(timeSec.toFixed(2)),
            detectedAt: new Date().toISOString(),
            contrastScore: plateHit.contrastScore,
            plateImageDataUrl: plateHit.dataUrl,
          });
        }
      }
    }

    for (const tid of trackPaths.keys()) {
      if (!activeIdsThisFrame.has(tid) && !tracker.hasTrack(tid)) {
        trackPaths.delete(tid);
      }
    }

    const activePaths = new Map<number, { x: number; y: number }[]>();
    for (const det of inRoiDetections) {
      const tid = det.trackId ?? 1;
      activePaths.set(tid, trackPaths.get(tid) || []);
    }

    const hudSummary = `Vehicles in ROI: ${inRoiDetections.length}  |  Plates Detected: ${bestPlatesByTrack.size}`;
    const centroids = drawTrackingFrame(
      ctx.outCtx,
      ctx.video,
      ctx.outW,
      ctx.outH,
      ctx.effectiveRois,
      inRoiDetections,
      protoData,
      maskCanvas,
      maskCtx,
      ctx.padX,
      ctx.padY,
      ctx.nw,
      ctx.nh,
      ctx.scale,
      ctx.outScale,
      0.38,
      activePaths,
      true,
      hudSummary
    );

    for (const [tid, pos] of centroids.entries()) {
      const path = trackPaths.get(tid) || [];
      path.push({ x: pos.cx, y: pos.cy });
      if (path.length > 30) path.splice(0, path.length - 30);
      trackPaths.set(tid, path);
    }

    await new Promise((r) => setTimeout(r, 40));
    onProgress?.(15 + Math.round(((idx + 1) / ctx.timestamps.length) * 82));
  }

  const processedVideoUrl = await finalizeRecording(ctx);
  onProgress?.(100);

  const { classBreakdown, roiBreakdown } = buildBreakdowns(
    ctx.allowedClasses,
    ctx.effectiveRois,
    classInbound,
    classOutbound,
    classConfs,
    roiInbound,
    roiOutbound
  );

  const licensePlates = Array.from(bestPlatesByTrack.values()).sort(
    (a, b) => a.videoTimeSec - b.videoTimeSec || a.trackId - b.trackId
  );

  return {
    id: `rpt-${Date.now()}`,
    toolId: 'license-plate',
    toolName: 'License Plate Detection',
    createdAt: new Date().toISOString(),
    sourceLabel: source.label,
    sourceType: source.type,
    sourceUrl: source.url,
    processedVideoUrl,
    executionMode: 'browser-onnx',
    modelName: 'YOLOE-26N-SEG + Classical CV',
    rois: ctx.effectiveRois,
    classBreakdown,
    roiBreakdown,
    licensePlates,
    notes: `Detected ${licensePlates.length} candidate license plate(s) across ${ctx.timestamps.length} sampled frames in browser.`,
  };
}

