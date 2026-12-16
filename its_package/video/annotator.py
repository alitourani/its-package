"""Frame annotation (ROI polygons + YOLO bounding boxes/labels) and MP4 encoding."""

from __future__ import annotations

import subprocess
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from its_package.schemas import RoiRegion


def draw_annotations_on_frame(
    frame: Any,
    rois: Sequence[RoiRegion],
    scaled_polygons: dict[str, list[tuple[float, float]]],
    detections: Sequence[dict[str, Any]],
    class_counts: Sequence[tuple[str, int]] | None = None,
) -> Any:
    """Return a copy of ``frame`` annotated with polygon ROIs, bounding boxes, and live counts."""
    import cv2
    import numpy as np

    annotated = frame.copy()

    # 1. Draw enabled polygon ROIs in lime green (BGR: 22, 204, 132)
    overlay = annotated.copy()
    for roi in rois:
        pts = scaled_polygons.get(roi.id)
        if not pts or len(pts) < 3:
            continue
        poly_np = np.array([[int(round(x)), int(round(y))] for x, y in pts], dtype=np.int32)
        cv2.fillPoly(overlay, [poly_np], (22, 204, 132))
        cv2.polylines(annotated, [poly_np], isClosed=True, color=(13, 163, 101), thickness=2)

        ax, ay = int(round(pts[0][0])), max(22, int(round(pts[0][1])) - 8)
        cv2.rectangle(annotated, (ax, ay - 18), (ax + max(90, len(roi.name) * 9), ay + 4), (34, 38, 43), -1)
        cv2.putText(
            annotated,
            roi.name,
            (ax + 5, ay - 2),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.48,
            (255, 255, 255),
            1,
            cv2.LINE_AA,
        )

    cv2.addWeighted(overlay, 0.16, annotated, 0.84, 0, annotated)

    # 2. Draw YOLO detections in orange (BGR: 0, 107, 255) with labels
    for det in detections:
        x1, y1, x2, y2 = [int(round(v)) for v in det["bbox_xyxy"]]
        cls_name = str(det.get("class_name", "object"))
        conf = float(det.get("confidence", 0.0))
        track_id = det.get("track_id")
        label = (
            f"{cls_name} {conf:.2f} #{track_id}"
            if track_id is not None
            else f"{cls_name} {conf:.2f}"
        )

        cv2.rectangle(annotated, (x1, y1), (x2, y2), (0, 107, 255), 2)
        (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
        top_y = max(th + 6, y1)
        cv2.rectangle(annotated, (x1, top_y - th - 6), (x1 + tw + 8, top_y), (0, 107, 255), -1)
        cv2.putText(
            annotated,
            label,
            (x1 + 4, top_y - 4),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.5,
            (255, 255, 255),
            1,
            cv2.LINE_AA,
        )

    # 3. Draw live cumulative class counts HUD on top of the frame
    if class_counts:
        summary = "  |  ".join(f"{name}: {count}" for name, count in class_counts)
        (sw, sh), _ = cv2.getTextSize(summary, cv2.FONT_HERSHEY_SIMPLEX, 0.62, 2)
        pad_x, pad_y = 14, 10
        box_x1, box_y1 = 14, 14
        box_x2, box_y2 = box_x1 + sw + pad_x * 2 + 6, box_y1 + sh + pad_y * 2
        cv2.rectangle(annotated, (box_x1, box_y1), (box_x2, box_y2), (28, 24, 22), -1)
        cv2.rectangle(annotated, (box_x1, box_y1), (box_x1 + 5, box_y2), (0, 107, 255), -1)
        cv2.putText(
            annotated,
            summary,
            (box_x1 + 5 + pad_x, box_y2 - pad_y),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.62,
            (255, 255, 255),
            2,
            cv2.LINE_AA,
        )

    return annotated


class ProcessedMp4Writer:
    """Writes annotated BGR frames to a browser-playable H.264 MP4 (via ffmpeg) or cv2 fallback."""

    def __init__(self, output_path: str | Path, width: int, height: int, fps: float) -> None:
        self.output_path = Path(output_path)
        self.output_path.parent.mkdir(parents=True, exist_ok=True)
        # Ensure even dimensions for libx264 yuv420p
        self.width = width if width % 2 == 0 else max(2, width - 1)
        self.height = height if height % 2 == 0 else max(2, height - 1)
        self.fps = max(1.0, float(fps))
        self._proc: subprocess.Popen[bytes] | None = None
        self._cv_writer: Any = None
        self._init_writer()

    def _init_writer(self) -> None:
        try:
            import imageio_ffmpeg

            ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
            cmd = [
                ffmpeg_exe,
                "-y",
                "-f",
                "rawvideo",
                "-vcodec",
                "rawvideo",
                "-pix_fmt",
                "bgr24",
                "-s",
                f"{self.width}x{self.height}",
                "-r",
                f"{self.fps:.2f}",
                "-i",
                "-",
                "-an",
                "-vcodec",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-preset",
                "veryfast",
                "-movflags",
                "+faststart",
                str(self.output_path),
            ]
            self._proc = subprocess.Popen(
                cmd,
                stdin=subprocess.PIPE,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            return
        except Exception:
            self._proc = None

        import cv2

        fourcc = cv2.VideoWriter_fourcc(*"mp4v")
        self._cv_writer = cv2.VideoWriter(
            str(self.output_path),
            fourcc,
            self.fps,
            (self.width, self.height),
        )

    def write(self, frame: Any) -> None:
        import cv2

        fh, fw = frame.shape[:2]
        if fw != self.width or fh != self.height:
            frame = cv2.resize(frame, (self.width, self.height))

        if self._proc is not None and self._proc.stdin is not None:
            self._proc.stdin.write(frame.tobytes())
        elif self._cv_writer is not None:
            self._cv_writer.write(frame)

    def close(self) -> None:
        if self._proc is not None:
            if self._proc.stdin is not None:
                self._proc.stdin.close()
            self._proc.wait()
            self._proc = None
        if self._cv_writer is not None:
            self._cv_writer.release()
            self._cv_writer = None
