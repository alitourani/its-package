"""Video source resolution (local files & YouTube URLs) and frame iteration."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from its_package.exceptions import VideoSourceError


def is_youtube_url(url: str) -> bool:
    """Return True if the URL points to YouTube."""
    parsed = urlparse(url.strip())
    host = parsed.hostname or ""
    return host.replace("www.", "") in {"youtube.com", "m.youtube.com", "youtu.be", "youtube-nocookie.com"}


def resolve_youtube_stream_url(youtube_url: str) -> str:
    """Resolve a YouTube webpage URL to a direct OpenCV-readable media stream URL via yt-dlp."""
    try:
        import yt_dlp
    except ImportError as exc:
        raise VideoSourceError(
            "yt-dlp is required to process YouTube URLs on the backend. "
            "Install it with: pip install yt-dlp"
        ) from exc

    ydl_opts: dict[str, Any] = {
        "format": "best[ext=mp4][vcodec!=none]/best[vcodec!=none]/best",
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(youtube_url, download=False)
            if not info:
                raise VideoSourceError(f"Could not extract stream metadata for {youtube_url}")
            stream_url = info.get("url")
            if not stream_url and info.get("requested_formats"):
                stream_url = info["requested_formats"][0].get("url")
            if not stream_url:
                raise VideoSourceError(f"No playable video stream URL found for {youtube_url}")
            return str(stream_url)
    except VideoSourceError:
        raise
    except Exception as exc:
        raise VideoSourceError(f"Failed to resolve YouTube stream '{youtube_url}': {exc}") from exc


def resolve_video_source(source: str | Path) -> str:
    """Resolve a local video path, direct stream URL, or YouTube link for OpenCV."""
    raw = str(source).strip()
    if not raw:
        raise VideoSourceError("Video source path or URL cannot be empty.")

    path_candidate = Path(raw)
    if path_candidate.exists():
        return str(path_candidate)

    parsed = urlparse(raw)
    if parsed.scheme in {"http", "https"}:
        if is_youtube_url(raw):
            return resolve_youtube_stream_url(raw)
        return raw

    raise VideoSourceError(f"Video source does not exist or is not a valid URL: {raw}")


def iter_video_frames(
    resolved_source: str,
    *,
    frame_stride: int = 1,
    max_frames: int | None = None,
) -> Iterator[tuple[int, Any, int, int, float]]:
    """Yield ``(frame_idx, frame_bgr, width, height, source_fps)`` from a video source."""
    try:
        import cv2
    except ImportError as exc:
        raise VideoSourceError(
            "opencv-python-headless is required to read video frames."
        ) from exc

    cap = cv2.VideoCapture(resolved_source)
    if not cap.isOpened():
        raise VideoSourceError(f"OpenCV failed to open video source: {resolved_source}")

    try:
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)) or 0
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)) or 0
        fps = float(cap.get(cv2.CAP_PROP_FPS)) or 30.0
        total_reported = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))

        # Protect against infinite live streams when caller does not specify max_frames
        effective_max = max_frames
        if effective_max is None and total_reported <= 0:
            effective_max = 300

        stride = max(1, int(frame_stride))
        frame_idx = 0
        yielded = 0

        while True:
            ok, frame = cap.read()
            if not ok or frame is None:
                break

            if frame_idx % stride == 0:
                fh, fw = frame.shape[:2]
                yield frame_idx, frame, width or fw, height or fh, fps
                yielded += 1
                if effective_max is not None and yielded >= effective_max:
                    break

            frame_idx += 1
    finally:
        cap.release()
