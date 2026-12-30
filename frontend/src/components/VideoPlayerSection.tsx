import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Film,
  Link2,
  PenTool,
  SlidersHorizontal,
  Upload,
  Video,
  X,
} from 'lucide-react';
import type { Point2D, RoiRegion, VideoSource } from '../types/its';
import {
  getPresetPlayableUrl,
  parseMp4Link,
  VIDEO_PRESETS,
  type VideoPreset,
} from '../utils/videoPresets';
import { computeContainedVideoRect } from '../utils/videoFrameGeometry';
import { RoiOverlay, type RoiDrawMode } from './RoiOverlay';

interface VideoPlayerSectionProps {
  source: VideoSource | null;
  onSelectSource: (next: VideoSource) => void;
  rois: RoiRegion[];
  onCreateRoi: (points: Point2D[]) => void;
}

export const VideoPlayerSection: React.FC<VideoPlayerSectionProps> = ({
  source,
  onSelectSource,
  rois,
  onCreateRoi,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number } | null>(null);
  const [mediaSize, setMediaSize] = useState<{ width: number; height: number } | null>(null);
  const [sourceTab, setSourceTab] = useState<'mp4-link' | 'upload'>('mp4-link');
  const [mp4Input, setMp4Input] = useState(
    source?.repoPath || source?.url || VIDEO_PRESETS[0].repoPath
  );
  const [linkError, setLinkError] = useState<string | null>(null);
  const [showRois, setShowRois] = useState(true);
  const [drawMode, setDrawMode] = useState<RoiDrawMode>('none');
  const [draftPoints, setDraftPoints] = useState<Point2D[]>([]);

  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const updateStageSize = () => {
      const rect = stageEl.getBoundingClientRect();
      setStageSize((prev) =>
        prev && prev.width === rect.width && prev.height === rect.height
          ? prev
          : { width: rect.width, height: rect.height }
      );
    };

    updateStageSize();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateStageSize);
      observer.observe(stageEl);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateStageSize);
    return () => window.removeEventListener('resize', updateStageSize);
  }, []);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (videoEl && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
      setMediaSize({ width: videoEl.videoWidth, height: videoEl.videoHeight });
    } else {
      setMediaSize(null);
    }
  }, [source?.url]);

  const handleVideoMetadata = () => {
    const videoEl = videoRef.current;
    if (videoEl && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
      setMediaSize({ width: videoEl.videoWidth, height: videoEl.videoHeight });
    }
  };

  const frameRect =
    stageSize && stageSize.width > 0 && stageSize.height > 0
      ? computeContainedVideoRect(
          stageSize.width,
          stageSize.height,
          mediaSize?.width ?? 16,
          mediaSize?.height ?? 9
        )
      : null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (source?.type === 'upload' && source.url.startsWith('blob:')) {
      URL.revokeObjectURL(source.url);
    }
    const objectUrl = URL.createObjectURL(file);
    setSourceTab('upload');
    setLinkError(null);
    onSelectSource({
      type: 'upload',
      label: file.name,
      url: objectUrl,
      fileName: file.name,
      fileSizeBytes: file.size,
      file,
    });
  };

  const handleLoadMp4Link = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseMp4Link(mp4Input);
    if (!parsed) {
      setLinkError(
        'Please enter a valid .mp4 URL (https://.../video.mp4) or repo path (e.g. videos/vid01.mp4).'
      );
      return;
    }
    setLinkError(null);
    setSourceTab('mp4-link');
    onSelectSource({
      type: parsed.repoPath ? 'preset' : 'mp4-link',
      label: parsed.label,
      url: parsed.playableUrl,
      repoPath: parsed.repoPath,
      fileName: parsed.repoPath || parsed.label,
    });
  };

  const handleSelectPreset = (preset: VideoPreset) => {
    setSourceTab('mp4-link');
    setMp4Input(preset.repoPath);
    setLinkError(null);
    onSelectSource({
      type: 'preset',
      label: `${preset.label} (${preset.repoPath})`,
      url: getPresetPlayableUrl(preset.repoPath),
      repoPath: preset.repoPath,
      fileName: preset.repoPath,
    });
  };

  const handleStartDraw = () => {
    setDrawMode('polygon');
    setDraftPoints([]);
    setShowRois(true);
  };

  const handleCancelDraw = () => {
    setDrawMode('none');
    setDraftPoints([]);
  };

  const handleAddDraftPoint = (pt: Point2D) => {
    if (drawMode === 'polygon') {
      setDraftPoints((prev) => [...prev, pt]);
    }
  };

  const handleFinishPolygon = () => {
    if (draftPoints.length < 3) return;
    onCreateRoi(draftPoints);
    setDrawMode('none');
    setDraftPoints([]);
  };

  return (
    <section className="section-card" aria-labelledby="section-player-title">
      <div className="section-header">
        <div className="section-title-group">
          <span className="section-index">1</span>
          <div>
            <h2 id="section-player-title" className="section-title">
              Video Source
            </h2>
            <p className="section-desc">
              Select a preset MP4 from the repository, enter a direct .mp4 video link, or upload a local MP4 file.
            </p>
          </div>
        </div>

        {source && (
          <span className="badge badge-orange">
            <Film size={13} />
            Active: {source.label}
          </span>
        )}
      </div>

      <div className="section-body">
        {/* Source Selection Controls */}
        <div className="source-toolbar">
          <div className="segmented-control" role="tablist" aria-label="Video Source Type">
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'mp4-link'}
              className={`segment-btn ${sourceTab === 'mp4-link' ? 'active' : ''}`}
              onClick={() => setSourceTab('mp4-link')}
            >
              <Video size={15} />
              MP4 Link / Presets
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'upload'}
              className={`segment-btn ${sourceTab === 'upload' ? 'active' : ''}`}
              onClick={() => setSourceTab('upload')}
            >
              <Upload size={15} />
              Upload Video
            </button>
          </div>

          {sourceTab === 'mp4-link' && (
            <form className="mp4-input-row" onSubmit={handleLoadMp4Link}>
              <input
                type="text"
                className="text-input"
                placeholder="Enter .mp4 link (https://.../traffic.mp4 or videos/vid01.mp4)"
                value={mp4Input}
                onChange={(e) => setMp4Input(e.target.value)}
                aria-label="MP4 video file link"
              />
              <button type="submit" className="btn btn-primary">
                <Link2 size={15} />
                Load MP4
              </button>
            </form>
          )}

          {sourceTab === 'upload' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/*"
                onChange={handleFileChange}
                style={{ display: 'none' }}
              />
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={15} />
                Choose MP4 File
              </button>
              <span style={{ fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 400 }}>
                Supports MP4, WebM, MOV (played locally and uploadable to REST API)
              </span>
            </div>
          )}
        </div>

        {/* Repository Roadway MP4 Presets */}
        {sourceTab === 'mp4-link' && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
              marginBottom: 16,
            }}
          >
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-secondary)' }}>
              Roadway Presets:
            </span>
            {VIDEO_PRESETS.map((preset) => {
              const isSelected = source?.repoPath === preset.repoPath;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`chip ${isSelected ? 'selected' : ''}`}
                  onClick={() => handleSelectPreset(preset)}
                >
                  <Video size={13} />
                  {preset.label}
                </button>
              );
            })}
          </div>
        )}

        {linkError && (
          <p
            role="alert"
            style={{
              margin: '0 0 14px',
              fontSize: 13,
              color: 'var(--color-primary-hover)',
              fontWeight: 500,
            }}
          >
            {linkError}
          </p>
        )}

        {/* Prominent Top Video Player Stage */}
        <div className="video-stage" ref={stageRef}>
          {!source && (
            <>
              <div className="video-empty-state">
                <Film size={44} color="#ff6b00" strokeWidth={1.6} />
                <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-strong)' }}>
                  No Roadway Video Loaded Yet
                </div>
                <div
                  style={{
                    maxWidth: 480,
                    fontSize: 13.5,
                    fontWeight: 400,
                    color: 'var(--text-secondary)',
                  }}
                >
                  Select one of the repository MP4 presets above, paste a direct .mp4 file URL, or
                  upload a video file from your computer.
                </div>
              </div>
              <RoiOverlay
                rois={rois}
                visible={showRois}
                drawMode={drawMode}
                draftPoints={draftPoints}
                viewWidth={stageSize?.width}
                viewHeight={stageSize?.height}
                onAddDraftPoint={handleAddDraftPoint}
              />
            </>
          )}

          {source && (
            <div
              className="video-frame-viewport"
              style={
                frameRect
                  ? {
                      left: `${frameRect.left}px`,
                      top: `${frameRect.top}px`,
                      width: `${frameRect.width}px`,
                      height: `${frameRect.height}px`,
                    }
                  : { inset: 0 }
              }
            >
              <video
                ref={videoRef}
                key={source.url}
                src={source.url}
                controls
                playsInline
                onLoadedMetadata={handleVideoMetadata}
                onResize={handleVideoMetadata}
                className="video-element"
              />

              {/* Interactive Polygon ROI Overlay matched 1:1 to rendered video frame */}
              <RoiOverlay
                rois={rois}
                visible={showRois}
                drawMode={drawMode}
                draftPoints={draftPoints}
                viewWidth={frameRect?.width}
                viewHeight={frameRect?.height}
                onAddDraftPoint={handleAddDraftPoint}
              />
            </div>
          )}
        </div>

        {/* ROI Drawing Toolbar right under the video */}
        <div className="video-overlay-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 13,
                fontWeight: 700,
                color: 'var(--text-strong)',
              }}
            >
              <SlidersHorizontal size={15} color="#ff6b00" />
              Video ROI Overlay:
            </span>

            {drawMode === 'none' ? (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={handleStartDraw}
              >
                <PenTool size={14} />
                + Draw Polygon ROI
              </button>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="badge badge-orange">
                  Click 3+ vertices on the video ({draftPoints.length} pts)
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={draftPoints.length < 3}
                  onClick={handleFinishPolygon}
                >
                  <Check size={14} />
                  Finish Polygon
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleCancelDraw}
                >
                  <X size={14} />
                  Cancel
                </button>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="badge badge-grey">
              {rois.filter((r) => r.enabled).length} active ROI(s)
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowRois((v) => !v)}
            >
              {showRois ? <Eye size={14} /> : <EyeOff size={14} />}
              {showRois ? 'Hide Overlay' : 'Show Overlay'}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
