"""Standalone Vehicle Tracking pipeline using YOLOE 2026 segmentation masks & trajectory paths."""

from __future__ import annotations

import time
from collections import defaultdict
from collections.abc import Callable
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
from its_package.pipelines.traffic_count import (
    FrameIterator,
    SimpleVehicleTracker,
    _infer_direction,
    _run_model_on_frame,
)
from its_package.schemas import (
    ClassCountBreakdown,
    RoiCountBreakdown,
    ToolReport,
    TrackSummary,
    VehicleTrackingConfig,
)
from its_package.video.annotator import (
    ProcessedMp4Writer,
    draw_tracking_annotations_on_frame,
)
from its_package.video.source import iter_video_frames, resolve_video_source


def _compute_anchor(det: dict[str, Any]) -> tuple[float, float]:
    """Return center point of segmentation mask when available, else bbox bottom-biased center."""
    mask_poly = det.get("mask_polygon")
    if mask_poly and len(mask_poly) >= 3:
        xs = [float(p[0]) for p in mask_poly]
        ys = [float(p[1]) for p in mask_poly]
        return sum(xs) / len(xs), sum(ys) / len(ys)

    x1, y1, x2, y2 = det["bbox_xyxy"]
    return (x1 + x2) / 2.0, (y1 + y2) / 2.0


def track_vehicles_in_roi(
    video_source: str | Path,
    config: VehicleTrackingConfig,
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
    """Segment and track vehicles inside enabled polygon ROIs using YOLOE 2026.

    Draws distinct colored segmentation masks (no bounding boxes), trajectory path lines across
    frames, and ``ID #<id>`` labels on top of each mask.

    Raises ``RoiRequiredError`` when no enabled polygon ROI (>= 3 points) is defined
    (or returns ``None`` if ``raise_on_missing_roi=False``).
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

    tracker = SimpleVehicleTracker(max_missed=config.max_age_frames)
    track_paths: dict[int, list[tuple[int, int]]] = {}
    track_last_y: dict[int, float] = {}
    track_meta: dict[int, dict[str, Any]] = {}

    counted_keys_per_roi: dict[str, set[int]] = defaultdict(set)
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

            in_roi_detections: list[dict[str, Any]] = []
            active_ids_this_frame: set[int] = set()

            for det_idx, det in enumerate(tracked):
                anchor_x, anchor_y = _compute_anchor(det)

                matching_roi = None
                for roi in valid_rois:
                    if point_in_polygon(anchor_x, anchor_y, scaled_polygons[roi.id]):
                        matching_roi = roi
                        break

                if matching_roi is None:
                    continue

                tid = int(det.get("track_id") or (frame_idx * 1000 + det_idx + 1))
                det["track_id"] = tid
                in_roi_detections.append(det)
                active_ids_this_frame.add(tid)

                path = track_paths.setdefault(tid, [])
                path.append((int(round(anchor_x)), int(round(anchor_y))))
                if len(path) > config.trail_length:
                    del path[: len(path) - config.trail_length]

                prev_y = track_last_y.get(tid)
                track_last_y[tid] = anchor_y

                cls_name = str(det["class_name"]).lower()
                conf_val = float(det["confidence"])

                meta = track_meta.setdefault(
                    tid,
                    {
                        "vehicle_class": cls_name,
                        "roi_name": matching_roi.name,
                        "frames_tracked": 0,
                        "confidences": [],
                    },
                )
                meta["frames_tracked"] += 1
                meta["confidences"].append(conf_val)

                if tid not in counted_keys_per_roi[matching_roi.id]:
                    counted_keys_per_roi[matching_roi.id].add(tid)
                    direction = _infer_direction(matching_roi, prev_y, anchor_y)
                    if direction == "inbound":
                        roi_inbound[matching_roi.id] += 1
                        class_inbound[cls_name] += 1
                    else:
                        roi_outbound[matching_roi.id] += 1
                        class_outbound[cls_name] += 1
                    class_confidences[cls_name].append(conf_val)

            # Prune trajectory lines for tracks no longer active in tracker
            for tid in list(track_paths.keys()):
                if tid not in active_ids_this_frame and tid not in tracker._tracks:
                    del track_paths[tid]

            if output_video_path is not None and hasattr(frame, "shape"):
                if writer is None:
                    out_fps = max(1.0, (fps or 30.0) / max(1, config.frame_stride))
                    writer = ProcessedMp4Writer(output_video_path, width, height, out_fps)

                active_paths = {
                    tid: pts for tid, pts in track_paths.items() if tid in active_ids_this_frame
                }
                hud_summary = (
                    f"Active Tracks: {len(in_roi_detections)}  |  "
                    f"Unique Tracked: {len(track_meta)}"
                )
                annotated = draw_tracking_annotations_on_frame(
                    frame,
                    valid_rois,
                    scaled_polygons,
                    in_roi_detections,
                    active_paths,
                    draw_trajectories=config.draw_trajectories,
                    mask_alpha=config.mask_alpha,
                    hud_summary=hud_summary,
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

    track_summaries = [
        TrackSummary(
            track_id=tid,
            vehicle_class=meta["vehicle_class"],
            roi_name=meta["roi_name"],
            frames_tracked=meta["frames_tracked"],
            avg_confidence=round(sum(meta["confidences"]) / len(meta["confidences"]), 2),
        )
        for tid, meta in sorted(track_meta.items(), key=lambda kv: kv[0])
    ]

    avg_frame_time_ms = (
        round((total_frame_time_sec / processed_frames) * 1000.0, 2)
        if processed_frames > 0
        else 0.0
    )

    return ToolReport(
        id=report_id or f"rpt-{int(time.time() * 1000)}",
        tool_id="vehicle-tracking",
        tool_name="Vehicle Tracking",
        created_at=datetime.now(timezone.utc).isoformat(),
        source_label=source_label or str(video_source),
        source_type=source_type,
        execution_mode=execution_mode,
        model_name=config.model_variant.upper(),
        processed_video_url=processed_video_url,
        avg_frame_time_ms=avg_frame_time_ms,
        class_breakdown=class_breakdown,
        roi_breakdown=roi_breakdown,
        track_summaries=track_summaries,
        notes=(
            f"Segmented and tracked {len(track_summaries)} unique vehicle(s) across "
            f"{processed_frames} sampled frame(s) inside {len(valid_rois)} polygon ROI(s)."
        ),
    )
