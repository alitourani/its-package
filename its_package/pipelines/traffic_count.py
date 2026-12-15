"""Standalone Traffic Count pipeline using YOLOE 2026 and polygon ROIs."""

from __future__ import annotations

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
    VehicleClass,
)
from its_package.video.source import iter_video_frames, resolve_video_source

FrameIterator = Iterable[tuple[int, Any, int, int, float]]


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

    detections: list[dict[str, Any]] = []
    for bbox, cls_idx_raw, conf_raw, track_id in zip(xyxy_list, cls_list, conf_list, id_list):
        cls_idx = int(cls_idx_raw)
        if isinstance(names_map, dict):
            class_name = str(names_map.get(cls_idx, cls_idx)).lower()
        elif isinstance(names_map, list) and 0 <= cls_idx < len(names_map):
            class_name = str(names_map[cls_idx]).lower()
        else:
            class_name = str(cls_idx).lower()

        detections.append(
            {
                "track_id": track_id,
                "class_name": class_name,
                "confidence": float(conf_raw),
                "bbox_xyxy": [float(v) for v in bbox],
            }
        )
    return detections


def _run_model_on_frame(
    model: Any,
    frame: Any,
    *,
    conf: float,
    iou: float,
) -> list[dict[str, Any]]:
    """Run YOLOE tracking (or prediction fallback) on a single frame."""
    track_fn = getattr(model, "track", None)
    if callable(track_fn):
        results = track_fn(frame, persist=True, conf=conf, iou=iou, verbose=False)
    else:
        results = model.predict(frame, conf=conf, iou=iou, verbose=False)

    if not results:
        return []
    first = results[0] if isinstance(results, (list, tuple)) else results
    if isinstance(first, dict) and "class_name" in first:
        return list(results)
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
) -> ToolReport | None:
    """Count vehicles entering enabled polygon ROIs using YOLOE 2026.

    If no enabled polygon ROI (>= 3 points) is defined:
    - raises ``RoiRequiredError`` when ``raise_on_missing_roi=True`` (default), or
    - returns ``None`` when ``raise_on_missing_roi=False``.
    """
    valid_rois = validate_rois(config.rois, raise_on_missing=raise_on_missing_roi)
    if valid_rois is None:
        return None

    t0 = time.perf_counter()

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

    # Track unique vehicle crossings per ROI so tracked objects are not double-counted
    counted_keys_per_roi: dict[str, set[str]] = defaultdict(set)
    track_last_y: dict[str, float] = {}

    class_inbound: dict[str, int] = defaultdict(int)
    class_outbound: dict[str, int] = defaultdict(int)
    class_confidences: dict[str, list[float]] = defaultdict(list)

    roi_inbound: dict[str, int] = defaultdict(int)
    roi_outbound: dict[str, int] = defaultdict(int)

    processed_frames = 0
    video_fps = 30.0
    scaled_polygons: dict[str, list[tuple[float, float]]] = {}

    for frame_idx, frame, width, height, fps in frames:
        processed_frames += 1
        video_fps = fps or video_fps

        if not scaled_polygons:
            for roi in valid_rois:
                scaled_polygons[roi.id] = scale_polygon_to_frame(roi.points, width, height)

        raw_detections = _run_model_on_frame(
            active_model,
            frame,
            conf=config.confidence_threshold,
            iou=config.iou_threshold,
        )
        filtered = filter_detections_by_classes(raw_detections, allowed_classes)

        for det_idx, det in enumerate(filtered):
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

    duration_sec = max(0.01, time.perf_counter() - t0)
    avg_fps = processed_frames / duration_sec if processed_frames > 0 else 0.0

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

    total_vehicles = sum(item.total for item in roi_breakdown)
    video_minutes = max(
        1 / 60,
        (processed_frames * config.frame_stride) / max(1.0, video_fps) / 60.0,
    )
    peak_flow_per_min = round(total_vehicles / video_minutes)

    return ToolReport(
        id=f"rpt-{int(time.time() * 1000)}",
        tool_id="traffic-count",
        tool_name="Traffic Count",
        created_at=datetime.now(timezone.utc).isoformat(),
        source_label=source_label or str(video_source),
        source_type=source_type,
        execution_mode=execution_mode,
        model_name=config.model_variant.upper(),
        processing_duration_sec=round(duration_sec, 2),
        avg_fps=round(avg_fps, 1),
        total_vehicles=total_vehicles,
        peak_flow_per_min=peak_flow_per_min,
        class_breakdown=class_breakdown,
        roi_breakdown=roi_breakdown,
        notes=(
            f"Processed {processed_frames} sampled frame(s) across "
            f"{len(valid_rois)} polygon ROI(s) using {config.model_variant}."
        ),
    )
