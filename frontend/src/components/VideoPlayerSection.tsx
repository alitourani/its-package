import React, { useRef, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Film,
  Link2,
  Pause,
  PenTool,
  Play,
  SlidersHorizontal,
  Upload,
  X,
  Youtube,
} from 'lucide-react';
import type { Point2D, RoiRegion, VideoSource } from '../types/its';
import { buildYouTubeEmbedUrl, extractYouTubeId } from '../utils/youtube';
import { DemoRoadwayCanvas } from './DemoRoadwayCanvas';
import { RoiOverlay, type RoiDrawMode } from './RoiOverlay';

interface VideoPlayerSectionProps {
  source: VideoSource | null;
  onSelectSource: (next: VideoSource) => void;
  rois: RoiRegion[];
  onCreateRoi: (kind: 'line' | 'polygon', points: Point2D[]) => void;
}

export const VideoPlayerSection: React.FC<VideoPlayerSectionProps> = ({
  source,
  onSelectSource,
  rois,
  onCreateRoi,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [sourceTab, setSourceTab] = useState<'upload' | 'youtube' | 'demo'>('upload');
  const [youtubeInput, setYoutubeInput] = useState('');
  const [youtubeError, setYoutubeError] = useState<string | null>(null);
  const [showRois, setShowRois] = useState(true);
  const [drawMode, setDrawMode] = useState<RoiDrawMode>('none');
  const [draftPoints, setDraftPoints] = useState<Point2D[]>([]);
  const [demoPlaying, setDemoPlaying] = useState(true);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (source?.type === 'upload' && source.url.startsWith('blob:')) {
      URL.revokeObjectURL(source.url);
    }
    const objectUrl = URL.createObjectURL(file);
    setSourceTab('upload');
    setYoutubeError(null);
    onSelectSource({
      type: 'upload',
      label: file.name,
      url: objectUrl,
      fileName: file.name,
      fileSizeBytes: file.size,
    });
  };

  const handleLoadYouTube = (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractYouTubeId(youtubeInput);
    if (!id) {
      setYoutubeError('Please enter a valid YouTube video URL or 11-character video ID.');
      return;
    }
    setYoutubeError(null);
    setSourceTab('youtube');
    onSelectSource({
      type: 'youtube',
      label: `YouTube (${id})`,
      url: `https://www.youtube.com/watch?v=${id}`,
      youtubeId: id,
    });
  };

  const handleLoadDemo = () => {
    setSourceTab('demo');
    setYoutubeError(null);
    setDemoPlaying(true);
    onSelectSource({
      type: 'demo',
      label: 'Highway 4-Lane Demo Stream',
      url: 'demo://highway-4-lane',
    });
  };

  const handleStartDraw = (mode: 'line' | 'polygon') => {
    setDrawMode(mode);
    setDraftPoints([]);
    setShowRois(true);
  };

  const handleCancelDraw = () => {
    setDrawMode('none');
    setDraftPoints([]);
  };

  const handleAddDraftPoint = (pt: Point2D) => {
    if (drawMode === 'line') {
      const next = [...draftPoints, pt];
      if (next.length >= 2) {
        onCreateRoi('line', next.slice(0, 2));
        setDrawMode('none');
        setDraftPoints([]);
      } else {
        setDraftPoints(next);
      }
      return;
    }

    if (drawMode === 'polygon') {
      setDraftPoints((prev) => [...prev, pt]);
    }
  };

  const handleFinishPolygon = () => {
    if (draftPoints.length < 3) return;
    onCreateRoi('polygon', draftPoints);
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
              Roadway Video Player &amp; Source
            </h2>
            <p className="section-desc">
              Upload a local roadway recording, paste a YouTube link, or launch the built-in demo stream.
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
              aria-selected={sourceTab === 'upload'}
              className={`segment-btn ${sourceTab === 'upload' ? 'active' : ''}`}
              onClick={() => setSourceTab('upload')}
            >
              <Upload size={15} />
              Upload Video
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'youtube'}
              className={`segment-btn ${sourceTab === 'youtube' ? 'active' : ''}`}
              onClick={() => setSourceTab('youtube')}
            >
              <Youtube size={15} />
              YouTube Link
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceTab === 'demo'}
              className={`segment-btn ${sourceTab === 'demo' ? 'active' : ''}`}
              onClick={handleLoadDemo}
            >
              <Play size={15} />
              Demo Roadway
            </button>
          </div>

          {sourceTab === 'upload' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*"
                onChange={handleFileChange}
                style={{ display: 'none' }}
              />
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={15} />
                Choose Video File
              </button>
              <span style={{ fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 300 }}>
                Supports MP4, WebM, MOV (played locally in browser)
              </span>
            </div>
          )}

          {sourceTab === 'youtube' && (
            <form className="youtube-input-row" onSubmit={handleLoadYouTube}>
              <input
                type="text"
                className="text-input"
                placeholder="Paste YouTube URL (e.g. https://www.youtube.com/watch?v=...)"
                value={youtubeInput}
                onChange={(e) => setYoutubeInput(e.target.value)}
                aria-label="YouTube video link"
              />
              <button type="submit" className="btn btn-primary">
                <Link2 size={15} />
                Load Video
              </button>
            </form>
          )}

          {sourceTab === 'demo' && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setDemoPlaying((p) => !p)}
            >
              {demoPlaying ? <Pause size={14} /> : <Play size={14} />}
              {demoPlaying ? 'Pause Demo Stream' : 'Resume Demo Stream'}
            </button>
          )}
        </div>

        {youtubeError && (
          <p
            role="alert"
            style={{
              margin: '0 0 14px',
              fontSize: 13,
              color: 'var(--color-primary-hover)',
              fontWeight: 500,
            }}
          >
            {youtubeError}
          </p>
        )}

        {/* Prominent Top Video Player Stage */}
        <div className="video-stage">
          {!source && (
            <div className="video-empty-state">
              <Film size={44} color="#ff6b00" strokeWidth={1.6} />
              <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-strong)' }}>
                No Roadway Video Loaded Yet
              </div>
              <div
                style={{
                  maxWidth: 480,
                  fontSize: 13.5,
                  fontWeight: 300,
                  color: 'var(--text-secondary)',
                }}
              >
                Select a video file from your computer, paste a YouTube traffic camera URL above,
                or load the synthetic 4-lane roadway demo to test ROI drawing and traffic counting.
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 6 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={15} />
                  Upload Video
                </button>
                <button type="button" className="btn btn-secondary" onClick={handleLoadDemo}>
                  <Play size={15} />
                  Launch Demo Roadway
                </button>
              </div>
            </div>
          )}

          {source?.type === 'upload' && (
            <video key={source.url} src={source.url} controls className="video-element" />
          )}

          {source?.type === 'youtube' && source.youtubeId && (
            <iframe
              key={source.youtubeId}
              src={buildYouTubeEmbedUrl(source.youtubeId)}
              title={`YouTube player ${source.youtubeId}`}
              className="video-iframe"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          )}

          {source?.type === 'demo' && <DemoRoadwayCanvas playing={demoPlaying} />}

          {/* Interactive ROI Overlay */}
          <RoiOverlay
            rois={rois}
            visible={showRois}
            drawMode={drawMode}
            draftPoints={draftPoints}
            onAddDraftPoint={handleAddDraftPoint}
          />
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
              <>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => handleStartDraw('line')}
                >
                  <PenTool size={14} />
                  + Draw Counting Line
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => handleStartDraw('polygon')}
                >
                  <PenTool size={14} />
                  + Draw Polygon ROI
                </button>
              </>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="badge badge-orange">
                  {drawMode === 'line'
                    ? `Click 2 points on the video (${draftPoints.length}/2)`
                    : `Click 3+ vertices on the video (${draftPoints.length} pts)`}
                </span>
                {drawMode === 'polygon' && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={draftPoints.length < 3}
                    onClick={handleFinishPolygon}
                  >
                    <Check size={14} />
                    Finish Polygon
                  </button>
                )}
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
