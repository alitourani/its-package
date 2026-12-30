"""Frame annotation (ROI polygons, bounding boxes, segmentation masks, track paths) and MP4 encoding."""

from __future__ import annotations

import subprocess
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from its_package.schemas import RoiRegion

# Distinct high-contrast BGR palette per Track ID
TRACK_COLORS_BGR: tuple[tuple[int, int, int], ...] = (
    (0, 107, 255),    # Orange
    (22, 204, 132),   # Lime green
    (255, 191, 0),    # Deep sky cyan
    (180, 105, 255),  # Pink / Magenta
    (0, 215, 255),    # Amber / Gold
    (255, 144, 30),   # Electric blue
    (113, 179, 60),   # Emerald
    (204, 50, 153),   # Violet
    (80, 127, 255),   # Coral
    (208, 224, 64),   # Turquoise
)


def _draw_roi_polygons(
    annotated: Any,
    rois: Sequence[RoiRegion],
    scaled_polygons: dict[str, list[tuple[float, float]]],
) -> None:
    """Overlay enabled lime-green polygon ROIs onto ``annotated`` in-place."""
    import cv2
    import numpy as np

    overlay = annotated.copy()
    for roi in rois:
        pts = scaled_polygons.get(roi.id)
        if not pts or len(pts) < 3:
            continue
        poly_np = np.array([[int(round(x)), int(round(y))] for x, y in pts], dtype=np.int32)
        cv2.fillPoly(overlay, [poly_np], (22, 204, 132))
        cv2.polylines(annotated, [poly_np], isClosed=True, color=(13, 163, 101), thickness=2)

        ax, ay = int(round(pts[0][0])), max(22, int(round(pts[0][1])) - 8)
        cv2.rectangle(
            annotated,
            (ax, ay - 18),
            (ax + max(90, len(roi.name) * 9), ay + 4),
            (34, 38, 43),
            -1,
        )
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


def _draw_hud_bar(annotated: Any, summary: str | Sequence[str]) -> None:
    """Draw a top-left dark HUD banner with an orange accent stripe (1 or more lines)."""
    import cv2

    lines = [summary] if isinstance(summary, str) else [ln for ln in summary if ln]
    if not lines:
        return

    font = cv2.FONT_HERSHEY_SIMPLEX
    scale = 0.58
    thickness = 2
    sizes = [cv2.getTextSize(ln, font, scale, thickness)[0] for ln in lines]
    max_w = max(w for w, _ in sizes)
    line_h = max(h for _, h in sizes)
    line_gap = 10
    pad_x, pad_y = 14, 10
    total_h = line_h * len(lines) + line_gap * (len(lines) - 1)

    box_x1, box_y1 = 14, 14
    box_x2 = box_x1 + max_w + pad_x * 2 + 6
    box_y2 = box_y1 + total_h + pad_y * 2
    cv2.rectangle(annotated, (box_x1, box_y1), (box_x2, box_y2), (28, 24, 22), -1)
    cv2.rectangle(annotated, (box_x1, box_y1), (box_x1 + 5, box_y2), (0, 107, 255), -1)

    curr_y = box_y1 + pad_y + line_h
    for ln in lines:
        cv2.putText(
            annotated,
            ln,
            (box_x1 + 5 + pad_x, curr_y),
            font,
            scale,
            (255, 255, 255),
            thickness,
            cv2.LINE_AA,
        )
        curr_y += line_h + line_gap


def draw_annotations_on_frame(
    frame: Any,
    rois: Sequence[RoiRegion],
    scaled_polygons: dict[str, list[tuple[float, float]]],
    detections: Sequence[dict[str, Any]],
    class_counts: Sequence[tuple[str, int]] | None = None,
) -> Any:
    """Return a copy of ``frame`` annotated with polygon ROIs, bounding boxes, and live counts."""
    import cv2

    annotated = frame.copy()
    _draw_roi_polygons(annotated, rois, scaled_polygons)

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

    if class_counts:
        summary = "  |  ".join(f"{name}: {count}" for name, count in class_counts)
        _draw_hud_bar(annotated, summary)

    return annotated


def draw_tracking_annotations_on_frame(
    frame: Any,
    rois: Sequence[RoiRegion],
    scaled_polygons: dict[str, list[tuple[float, float]]],
    detections: Sequence[dict[str, Any]],
    track_paths: dict[int, list[tuple[int, int]]],
    *,
    draw_trajectories: bool = True,
    mask_alpha: float = 0.45,
    hud_summary: str | None = None,
) -> Any:
    """Annotate frame with colored per-track segmentation masks, trajectory lines, and Track IDs.

    Does not draw bounding boxes; each tracked vehicle inside an ROI is rendered with its own
    deterministic color mask, movement trail polyline, and ``ID #<id>`` badge above the mask.
    """
    import cv2
    import numpy as np

    annotated = frame.copy()
    _draw_roi_polygons(annotated, rois, scaled_polygons)

    mask_overlay = annotated.copy()
    label_specs: list[tuple[int, int, str, tuple[int, int, int]]] = []

    for det in detections:
        track_id = int(det.get("track_id") or 0)
        color = TRACK_COLORS_BGR[(max(1, track_id) - 1) % len(TRACK_COLORS_BGR)]
        cls_name = str(det.get("class_name", "vehicle"))

        mask_poly = det.get("mask_polygon")
        if mask_poly is not None and len(mask_poly) >= 3:
            poly_np = np.array(
                [[int(round(px)), int(round(py))] for px, py in mask_poly],
                dtype=np.int32,
            )
            cv2.fillPoly(mask_overlay, [poly_np], color)
            cv2.polylines(annotated, [poly_np], isClosed=True, color=color, thickness=2)
            min_y_idx = int(np.argmin(poly_np[:, 1]))
            label_x = int(poly_np[min_y_idx, 0])
            label_y = int(poly_np[min_y_idx, 1])
        else:
            # Fallback elliptical mask inside bbox when model output has no mask contour
            x1, y1, x2, y2 = [int(round(v)) for v in det["bbox_xyxy"]]
            cx = (x1 + x2) // 2
            cy = (y1 + y2) // 2
            rx = max(4, (x2 - x1) // 2)
            ry = max(4, (y2 - y1) // 2)
            cv2.ellipse(mask_overlay, (cx, cy), (rx, ry), 0, 0, 360, color, -1)
            cv2.ellipse(annotated, (cx, cy), (rx, ry), 0, 0, 360, color, 2)
            label_x = cx
            label_y = y1

        label_specs.append((label_x, label_y, f"ID #{track_id} · {cls_name}", color))

    alpha = min(0.9, max(0.1, float(mask_alpha)))
    cv2.addWeighted(mask_overlay, alpha, annotated, 1.0 - alpha, 0, annotated)

    # Draw trajectory lines for all active tracked vehicles
    if draw_trajectories:
        for track_id, pts in track_paths.items():
            if len(pts) < 2:
                continue
            color = TRACK_COLORS_BGR[(max(1, track_id) - 1) % len(TRACK_COLORS_BGR)]
            pts_np = np.array(pts, dtype=np.int32).reshape((-1, 1, 2))
            cv2.polylines(annotated, [pts_np], isClosed=False, color=color, thickness=2, lineType=cv2.LINE_AA)
            cv2.circle(annotated, pts[-1], 4, color, -1, cv2.LINE_AA)

    # Draw Track ID badges on top of segmentation masks
    for lx, ly, label, color in label_specs:
        (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.48, 1)
        box_x = max(4, lx - tw // 2 - 4)
        box_y_bot = max(th + 8, ly - 4)
        cv2.rectangle(
            annotated,
            (box_x, box_y_bot - th - 6),
            (box_x + tw + 8, box_y_bot),
            color,
            -1,
        )
        cv2.putText(
            annotated,
            label,
            (box_x + 4, box_y_bot - 4),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.48,
            (255, 255, 255),
            1,
            cv2.LINE_AA,
        )

    # Highlight detected license plate rectangles inside segmented vehicle masks
    for det in detections:
        plate_box = det.get("plate_bbox_xyxy")
        if not plate_box or len(plate_box) != 4:
            continue
        px1, py1, px2, py2 = [int(round(v)) for v in plate_box]
        tid = int(det.get("track_id") or 0)
        cv2.rectangle(annotated, (px1, py1), (px2, py2), (0, 215, 255), 2)
        lp_label = f"Plate #{tid}"
        (pw, ph), _ = cv2.getTextSize(lp_label, cv2.FONT_HERSHEY_SIMPLEX, 0.42, 1)
        top_py = max(ph + 6, py1)
        cv2.rectangle(annotated, (px1, top_py - ph - 5), (px1 + pw + 6, top_py), (0, 215, 255), -1)
        cv2.putText(
            annotated,
            lp_label,
            (px1 + 3, top_py - 3),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.42,
            (22, 24, 28),
            1,
            cv2.LINE_AA,
        )

    if hud_summary:
        _draw_hud_bar(annotated, hud_summary)

    return annotated


def _paint_segmentation_mask(
    mask_overlay: Any,
    annotated: Any,
    det: dict[str, Any],
    color: tuple[int, int, int],
) -> tuple[int, int]:
    """Draw a vehicle's semantic segmentation contour onto ``mask_overlay`` and return label anchor."""
    import cv2
    import numpy as np

    mask_poly = det.get("mask_polygon")
    if mask_poly is not None and len(mask_poly) >= 3:
        poly_np = np.array(
            [[int(round(px)), int(round(py))] for px, py in mask_poly],
            dtype=np.int32,
        )
        cv2.fillPoly(mask_overlay, [poly_np], color)
        cv2.polylines(annotated, [poly_np], isClosed=True, color=color, thickness=2)
        min_y_idx = int(np.argmin(poly_np[:, 1]))
        return int(poly_np[min_y_idx, 0]), int(poly_np[min_y_idx, 1])

    x1, y1, x2, y2 = [int(round(v)) for v in det["bbox_xyxy"]]
    cx = (x1 + x2) // 2
    cy = (y1 + y2) // 2
    rx = max(4, (x2 - x1) // 2)
    ry = max(4, (y2 - y1) // 2)
    cv2.ellipse(mask_overlay, (cx, cy), (rx, ry), 0, 0, 360, color, -1)
    cv2.ellipse(annotated, (cx, cy), (rx, ry), 0, 0, 360, color, 2)
    return cx, y1


def draw_traffic_analysis_on_frame(
    frame: Any,
    rois: Sequence[RoiRegion],
    scaled_polygons: dict[str, list[tuple[float, float]]],
    in_roi_detections: Sequence[dict[str, Any]],
    out_roi_detections: Sequence[dict[str, Any]],
    track_paths: dict[int, list[tuple[int, int]]],
    *,
    draw_trajectories: bool = True,
    mask_alpha: float = 0.45,
    hud_lines: Sequence[str] | None = None,
) -> Any:
    """Render merged Vehicle Tracking & Traffic Analysis frame.

    - Vehicles outside ROI(s): orange segmentation masks + class label.
    - Vehicles inside ROI(s): green segmentation masks, trajectory path lines, and Track ID badges.
    - Top HUD: 2-line banner with class counts and Active/Unique track counts.
    """
    import cv2
    import numpy as np

    annotated = frame.copy()
    _draw_roi_polygons(annotated, rois, scaled_polygons)

    orange_bgr = (0, 107, 255)   # #ff6b00
    green_bgr = (74, 197, 34)    # Vivid green (#22c54a)

    mask_overlay = annotated.copy()
    label_specs: list[tuple[int, int, str, tuple[int, int, int]]] = []

    for det in out_roi_detections:
        lx, ly = _paint_segmentation_mask(mask_overlay, annotated, det, orange_bgr)
        cls_name = str(det.get("class_name", "vehicle"))
        conf = float(det.get("confidence", 0.0))
        label_specs.append((lx, ly, f"{cls_name} {conf:.2f}", orange_bgr))

    for det in in_roi_detections:
        tid = int(det.get("track_id") or 0)
        lx, ly = _paint_segmentation_mask(mask_overlay, annotated, det, green_bgr)
        cls_name = str(det.get("class_name", "vehicle"))
        label_specs.append((lx, ly, f"ID #{tid} · {cls_name}", green_bgr))

    alpha = min(0.9, max(0.1, float(mask_alpha)))
    cv2.addWeighted(mask_overlay, alpha, annotated, 1.0 - alpha, 0, annotated)

    if draw_trajectories:
        for pts in track_paths.values():
            if len(pts) < 2:
                continue
            pts_np = np.array(pts, dtype=np.int32).reshape((-1, 1, 2))
            cv2.polylines(
                annotated, [pts_np], isClosed=False, color=green_bgr, thickness=2, lineType=cv2.LINE_AA
            )
            cv2.circle(annotated, pts[-1], 4, green_bgr, -1, cv2.LINE_AA)

    for lx, ly, label, color in label_specs:
        (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.46, 1)
        box_x = max(4, lx - tw // 2 - 4)
        box_y_bot = max(th + 8, ly - 4)
        cv2.rectangle(
            annotated,
            (box_x, box_y_bot - th - 6),
            (box_x + tw + 8, box_y_bot),
            color,
            -1,
        )
        cv2.putText(
            annotated,
            label,
            (box_x + 4, box_y_bot - 4),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.46,
            (255, 255, 255),
            1,
            cv2.LINE_AA,
        )

    if hud_lines:
        _draw_hud_bar(annotated, hud_lines)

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
