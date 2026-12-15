"""Video source resolution (local/repo MP4 files & direct MP4 URLs) and frame iteration."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from its_package.exceptions import VideoSourceError

REPO_ROOT = Path(__file__).resolve().parents[2]


def resolve_video_source(source: str | Path) -> str:
    """Resolve a local/repo video path or direct MP4 HTTP(S) URL for OpenCV."""
    raw = str(source).strip()
    if not raw:
        raise VideoSourceError("Video source path or URL cannot be empty.")

    path_candidate = Path(raw)
    if path_candidate.exists():
        return str(path_candidate)

    # Allow repo-relative paths such as "videos/vid01.mp4" regardless of CWD
    if not path_candidate.is_absolute():
        repo_candidate = REPO_ROOT / raw.lstrip("/")
        if repo_candidate.exists():
            return str(repo_candidate)

    parsed = urlparse(raw)
    if parsed.scheme in {"http", "https"}:
        return raw

    raise VideoSourceError(f"Video source does not exist or is not a valid MP4 URL: {raw}")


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

        # Guard against unbounded streams if frame count is unavailable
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
