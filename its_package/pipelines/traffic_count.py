"""Standalone Traffic Count pipeline using YOLOE 2026 and polygon ROIs."""

from __future__ import annotations

import math
import time
from collections import defaultdict
from collections.abc import Callable, Iterable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

from its_package.geometry.roi import (
    point_in_polygon,
    scale_polygon_to_frame,
    validate_rois,
)
from its_package.models.yoloe import (
    filter_detections_by_classes,
    filter_model_classes,
    initialize_yoloe_model,
)
from its_package.schemas import (
    ClassCountBreakdown,
    RoiCountBreakdown,
    RoiRegion,
    ToolReport,
    TrafficCountConfig,
)
from its_package.video.annotator import ProcessedMp4Writer, draw_annotations_on_frame
from its_package.video.source import iter_video_frames, resolve_video_source

FrameIterator = Iterable[tuple[int, Any, int, int, float]]


def _compute_iou(box_a: list[float], box_b: list[float]) -> float:
    ax1, ay1, ax2, ay2 = box_a
    bx1, by1, bx2, by2 = box_b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    iw, ih = max(0.0, ix2 - ix1), max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0.0:
        return 0.0
    area_a = max(0.0, ax2 - ax1) * max(0.0, ay2 - ay1)
    area_b = max(0.0, bx2 - bx1) * max(0.0, by2 - by1)
    union = area_a + area_b - inter
    return inter / union if union > 0.0 else 0.0


class SimpleVehicleTracker:
    """Lightweight IoU + centroid multi-object tracker for YOLOE predictions.

    Assigns persistent track IDs without dropping lower-confidence open-vocabulary
    YOLOE detections (unlike strict ByteTrack high-threshold defaults).
    """

    def __init__(self, *, iou_threshold: float = 0.25, max_missed: int = 12) -> None:
        self.iou_threshold = iou_threshold
        self.max_missed = max_missed
        self._next_id = 1
        self._tracks: dict[int, dict[str, Any]] = {}

    def assign_ids(self, detections: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if not detections:
            for tid in list(self._tracks.keys()):
                self._tracks[tid]["missed"] += 1
                if self._tracks[tid]["missed"] > self.max_missed:
                    del self._tracks[tid]
            return detections

        # If caller/mock already provided track IDs for all items, keep them as-is
        if all(det.get("track_id") is not None for det in detections):
            return detections

        matched_tracks: set[int] = set()
        for det in detections:
            if det.get("track_id") is not None:
                continue

            bbox = det["bbox_xyxy"]
            det_cx = (bbox[0] + bbox[2]) / 2.0
            det_cy = (bbox[1] + bbox[3]) / 2.0
            det_diag = math.hypot(max(1.0, bbox[2] - bbox[0]), max(1.0, bbox[3] - bbox[1]))

            best_tid: int | None = None
            best_score = 0.0

            for tid, state in self._tracks.items():
                if tid in matched_tracks:
                    continue
                iou = _compute_iou(bbox, state["bbox"])
                if iou >= self.iou_threshold and iou > best_score:
                    best_score = iou
                    best_tid = tid
                elif iou == 0.0:
                    tb = state["bbox"]
                    tcx = (tb[0] + tb[2]) / 2.0
                    tcy = (tb[1] + tb[3]) / 2.0
                    dist = math.hypot(det_cx - tcx, det_cy - tcy)
                    # Fallback proximity match for fast-moving vehicles under frame stride
                    if dist < det_diag * 0.65:
                        prox_score = max(0.01, 0.2 - dist / (det_diag * 4.0))
                        if prox_score > best_score:
                            best_score = prox_score
                            best_tid = tid

            if best_tid is not None:
                matched_tracks.add(best_tid)
                self._tracks[best_tid]["bbox"] = bbox
                self._tracks[best_tid]["missed"] = 0
                det["track_id"] = best_tid
            else:
                new_id = self._next_id
                self._next_id += 1
                self._tracks[new_id] = {"bbox": bbox, "missed": 0}
                matched_tracks.add(new_id)
                det["track_id"] = new_id

        for tid in list(self._tracks.keys()):
            if tid not in matched_tracks:
                self._tracks[tid]["missed"] += 1
                if self._tracks[tid]["missed"] > self.max_missed:
                    del self._tracks[tid]

        return detections


def extract_detections_from_result(
    result: Any,
    fallback_names: dict[int, str] | list[str] | None = None,
) -> list[dict[str, Any]]:
    """Normalize an Ultralytics prediction/tracking result into detection dictionaries."""
    boxes = getattr(result, "boxes", None)
    if boxes is None or len(boxes) == 0:
        return []

    names_map = getattr(result, "names", None) or fallback_names or {}
    xyxy_list = boxes.xyxy.tolist() if hasattr(boxes.xyxy, "tolist") else list(boxes.xyxy)
    cls_list = boxes.cls.tolist() if hasattr(boxes.cls, "tolist") else list(boxes.cls)
    conf_list = boxes.conf.tolist() if hasattr(boxes.conf, "tolist") else list(boxes.conf)

    raw_ids = getattr(boxes, "id", None)
    if raw_ids is not None:
        id_list: list[int | None] = [
            int(v) for v in (raw_ids.tolist() if hasattr(raw_ids, "tolist") else list(raw_ids))
        ]
    else:
        id_list = [None] * len(xyxy_list)

    masks_obj = getattr(result, "masks", None)
    masks_xy = getattr(masks_obj, "xy", None) if masks_obj is not None else None

    detections: list[dict[str, Any]] = []
    for idx, (bbox, cls_idx_raw, conf_raw, track_id) in enumerate(
        zip(xyxy_list, cls_list, conf_list, id_list)
    ):
        cls_idx = int(cls_idx_raw)
        if isinstance(names_map, dict):
            class_name = str(names_map.get(cls_idx, cls_idx)).lower()
        elif isinstance(names_map, list) and 0 <= cls_idx < len(names_map):
            class_name = str(names_map[cls_idx]).lower()
        else:
            class_name = str(cls_idx).lower()

        mask_polygon: list[list[float]] | None = None
        if masks_xy is not None and idx < len(masks_xy):
            poly = masks_xy[idx]
            mask_polygon = poly.tolist() if hasattr(poly, "tolist") else list(poly)

        detections.append(
            {
                "track_id": track_id,
                "class_name": class_name,
                "confidence": float(conf_raw),
                "bbox_xyxy": [float(v) for v in bbox],
                "mask_polygon": mask_polygon,
            }
        )
    return detections


def _run_model_on_frame(
    model: Any,
    frame: Any,
    *,
    conf: float,
    iou: float,
    imgsz: int = 1280,
) -> list[dict[str, Any]]:
    """Run YOLOE predict() on a single frame (falling back to track() for mock models)."""
    predict_fn = getattr(model, "predict", None)
    if callable(predict_fn):
        results = predict_fn(frame, conf=conf, iou=iou, imgsz=imgsz, verbose=False)
    else:
        track_fn = getattr(model, "track", None)
        results = track_fn(frame, persist=True, conf=conf, iou=iou, verbose=False)

    if not results:
        return []
    first = results[0] if isinstance(results, (list, tuple)) else results
    if isinstance(first, dict) and "class_name" in first:
        return [dict(item) for item in results]
    return extract_detections_from_result(first, getattr(model, "names", None))


def _infer_direction(
    roi: RoiRegion,
    prev_y: float | None,
    curr_y: float,
) -> Literal["inbound", "outbound"]:
    if roi.direction == "inbound":
        return "inbound"
    if roi.direction == "outbound":
        return "outbound"
    if prev_y is None:
        return "inbound"
    return "inbound" if curr_y >= prev_y else "outbound"


def count_vehicles_in_roi(
    video_source: str | Path,
    config: TrafficCountConfig,
    *,
    source_label: str | None = None,
    source_type: Literal["upload", "mp4-link", "preset"] = "upload",
    execution_mode: Literal["rest-api", "standalone"] = "standalone",
    model: Any | None = None,
    model_loader: Callable[[str], Any] | None = None,
    frame_iterator: FrameIterator | None = None,
    max_frames: int | None = None,
    raise_on_missing_roi: bool = True,
    output_video_path: str | Path | None = None,
    report_id: str | None = None,
    processed_video_url: str | None = None,
) -> ToolReport | None:
    """Count vehicles entering enabled polygon ROIs using YOLOE 2026.

    If no enabled polygon ROI (>= 3 points) is defined:
    - raises ``RoiRequiredError`` when ``raise_on_missing_roi=True`` (default), or
    - returns ``None`` when ``raise_on_missing_roi=False``.

    When ``output_video_path`` is provided, writes an annotated MP4 video containing
    the polygon ROIs and YOLO bounding boxes + labels.
    """
    valid_rois = validate_rois(config.rois, raise_on_missing=raise_on_missing_roi)
    if valid_rois is None:
        return None

    active_model = model or initialize_yoloe_model(
        config.model_variant,
        model_loader=model_loader,
    )
    allowed_classes = filter_model_classes(active_model, config.target_classes)

    if frame_iterator is not None:
        frames = frame_iterator
    else:
        resolved = resolve_video_source(video_source)
        frames = iter_video_frames(
            resolved,
            frame_stride=config.frame_stride,
            max_frames=max_frames,
        )

    tracker = SimpleVehicleTracker()
    counted_keys_per_roi: dict[str, set[str]] = defaultdict(set)
    track_last_y: dict[str, float] = {}

    class_inbound: dict[str, int] = defaultdict(int)
    class_outbound: dict[str, int] = defaultdict(int)
    class_confidences: dict[str, list[float]] = defaultdict(list)

    roi_inbound: dict[str, int] = defaultdict(int)
    roi_outbound: dict[str, int] = defaultdict(int)

    processed_frames = 0
    total_frame_time_sec = 0.0
    scaled_polygons: dict[str, list[tuple[float, float]]] = {}
    writer: ProcessedMp4Writer | None = None

    try:
        for frame_idx, frame, width, height, fps in frames:
            frame_start = time.perf_counter()
            processed_frames += 1

            if not scaled_polygons:
                for roi in valid_rois:
                    scaled_polygons[roi.id] = scale_polygon_to_frame(roi.points, width, height)

            infer_imgsz = max(640, min(1280, max(width, height)))
            raw_detections = _run_model_on_frame(
                active_model,
                frame,
                conf=config.confidence_threshold,
                iou=config.iou_threshold,
                imgsz=infer_imgsz,
            )
            filtered = filter_detections_by_classes(raw_detections, allowed_classes)
            tracked = tracker.assign_ids(filtered)

            for det_idx, det in enumerate(tracked):
                x1, y1, x2, y2 = det["bbox_xyxy"]
                anchor_x = (x1 + x2) / 2.0
                anchor_y = y2 - 0.15 * max(0.0, y2 - y1)

                track_id = det.get("track_id")
                track_key = (
                    f"track-{track_id}"
                    if track_id is not None
                    else f"frame-{frame_idx}-det-{det_idx}"
                )
                prev_y = track_last_y.get(track_key)
                track_last_y[track_key] = anchor_y

                cls_name = str(det["class_name"]).lower()
                conf_val = float(det["confidence"])

                for roi in valid_rois:
                    if track_key in counted_keys_per_roi[roi.id]:
                        continue
                    if point_in_polygon(anchor_x, anchor_y, scaled_polygons[roi.id]):
                        counted_keys_per_roi[roi.id].add(track_key)
                        direction = _infer_direction(roi, prev_y, anchor_y)
                        if direction == "inbound":
                            roi_inbound[roi.id] += 1
                            class_inbound[cls_name] += 1
                        else:
                            roi_outbound[roi.id] += 1
                            class_outbound[cls_name] += 1
                        class_confidences[cls_name].append(conf_val)

            if output_video_path is not None and hasattr(frame, "shape"):
                if writer is None:
                    out_fps = max(1.0, (fps or 30.0) / max(1, config.frame_stride))
                    writer = ProcessedMp4Writer(output_video_path, width, height, out_fps)
                live_counts = [
                    (cls_name.capitalize(), class_inbound[cls_name] + class_outbound[cls_name])
                    for cls_name in allowed_classes
                ]
                annotated = draw_annotations_on_frame(
                    frame,
                    valid_rois,
                    scaled_polygons,
                    tracked,
                    class_counts=live_counts,
                )
                writer.write(annotated)
            total_frame_time_sec += time.perf_counter() - frame_start
    finally:
        if writer is not None:
            writer.close()

    class_breakdown: list[ClassCountBreakdown] = []
    for cls_name in allowed_classes:
        in_cnt = class_inbound[cls_name]
        out_cnt = class_outbound[cls_name]
        confs = class_confidences[cls_name]
        avg_conf = round(sum(confs) / len(confs), 2) if confs else 0.0
        class_breakdown.append(
            ClassCountBreakdown(
                vehicle_class=cls_name,  # type: ignore[arg-type]
                inbound=in_cnt,
                outbound=out_cnt,
                total=in_cnt + out_cnt,
                avg_confidence=avg_conf,
            )
        )

    class_breakdown.sort(key=lambda item: item.total, reverse=True)

    roi_breakdown = [
        RoiCountBreakdown(
            roi_id=roi.id,
            roi_name=roi.name,
            kind="polygon",
            inbound=roi_inbound[roi.id],
            outbound=roi_outbound[roi.id],
            total=roi_inbound[roi.id] + roi_outbound[roi.id],
        )
        for roi in valid_rois
    ]

    avg_frame_time_ms = (
        round((total_frame_time_sec / processed_frames) * 1000.0, 2)
        if processed_frames > 0
        else 0.0
    )

    return ToolReport(
        id=report_id or f"rpt-{int(time.time() * 1000)}",
        tool_id="traffic-count",
        tool_name="Traffic Count",
        created_at=datetime.now(timezone.utc).isoformat(),
        source_label=source_label or str(video_source),
        source_type=source_type,
        execution_mode=execution_mode,
        model_name=config.model_variant.upper(),
        processed_video_url=processed_video_url,
        avg_frame_time_ms=avg_frame_time_ms,
        class_breakdown=class_breakdown,
        roi_breakdown=roi_breakdown,
        notes=(
            f"Processed {processed_frames} sampled frame(s) across "
            f"{len(valid_rois)} polygon ROI(s) using {config.model_variant}."
        ),
    )
