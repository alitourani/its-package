"""Classical (non-ML) License Plate Detection inside segmented vehicle masks."""

from __future__ import annotations

import base64
import time
from collections import defaultdict
from collections.abc import Callable, Sequence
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
from its_package.pipelines.vehicle_tracking import _compute_anchor
from its_package.schemas import (
    ClassCountBreakdown,
    LicensePlateConfig,
    LicensePlateDetection,
    RoiCountBreakdown,
    ToolReport,
)
from its_package.video.annotator import (
    ProcessedMp4Writer,
    draw_tracking_annotations_on_frame,
)
from its_package.video.source import iter_video_frames, resolve_video_source


def encode_plate_crop_data_url(plate_bgr: Any) -> str:
    """Encode a cropped BGR license plate image as a crisp Base64 PNG data URL."""
    import cv2

    ph, pw = plate_bgr.shape[:2]
    if ph < 40 and ph > 0 and pw > 0:
        scale = 40.0 / float(ph)
        plate_bgr = cv2.resize(
            plate_bgr,
            (max(1, int(round(pw * scale))), 40),
            interpolation=cv2.INTER_CUBIC,
        )
    ok, encoded = cv2.imencode(".png", plate_bgr)
    if not ok:
        return ""
    b64 = base64.b64encode(encoded.tobytes()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def detect_license_plate_in_vehicle(
    frame_bgr: Any,
    bbox_xyxy: Sequence[float],
    mask_polygon: Sequence[Sequence[float]] | None = None,
    *,
    min_aspect_ratio: float = 1.6,
    max_aspect_ratio: float = 5.5,
    min_contrast: float = 35.0,
    min_plate_width_px: int = 16,
) -> tuple[list[float], Any, float] | None:
    """Locate a high-contrast rectangular license plate inside a vehicle's segmentation mask.

    Uses purely classical image processing (morphological black-hat/top-hat, horizontal
    Sobel edge energy, morphological closing, rectangular geometry, and inner character
    contrast/transition scoring) with zero ML/DL models.

    Returns:
        ``(plate_bbox_xyxy, cropped_plate_bgr, contrast_score)`` or ``None`` if not found.
    """
    import cv2
    import numpy as np

    fh, fw = frame_bgr.shape[:2]
    x1 = max(0, int(math_floor := int(bbox_xyxy[0])))
    y1 = max(0, int(bbox_xyxy[1]))
    x2 = min(fw, int(round(bbox_xyxy[2])))
    y2 = min(fh, int(round(bbox_xyxy[3])))
    _ = math_floor

    cw = x2 - x1
    ch = y2 - y1
    if cw < max(24, min_plate_width_px) or ch < 14:
        return None

    crop_bgr = frame_bgr[y1:y2, x1:x2]
    gray = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2GRAY)

    # Build binary mask from the vehicle's semantic segmentation polygon
    mask = np.zeros((ch, cw), dtype=np.uint8)
    if mask_polygon is not None and len(mask_polygon) >= 3:
        shifted = np.array(
            [[int(round(px - x1)), int(round(py - y1))] for px, py in mask_polygon],
            dtype=np.int32,
        )
        cv2.fillPoly(mask, [shifted], 255)
    else:
        mask.fill(255)

    mask_area = int(np.count_nonzero(mask))
    if mask_area < 200:
        return None

    # Highlight dark-on-light (black-hat) and light-on-dark (top-hat) character strokes
    kx = max(9, min(19, (cw // 6) | 1))
    rect_kern = cv2.getStructuringElement(cv2.MORPH_RECT, (kx, 5))
    blackhat = cv2.morphologyEx(gray, cv2.MORPH_BLACKHAT, rect_kern)
    tophat = cv2.morphologyEx(gray, cv2.MORPH_TOPHAT, rect_kern)
    char_resp = cv2.max(blackhat, tophat)

    grad_x = np.abs(cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3))
    max_grad = float(grad_x.max())
    if max_grad > 0:
        grad_u8 = np.clip((grad_x / max_grad) * 255.0, 0, 255).astype(np.uint8)
    else:
        grad_u8 = np.zeros_like(gray)

    energy = cv2.addWeighted(char_resp, 0.6, grad_u8, 0.4, 0)
    # Erode mask slightly so outer car-to-asphalt boundary edges are excluded
    inner_mask = cv2.erode(mask, np.ones((3, 3), dtype=np.uint8), iterations=1)
    if int(np.count_nonzero(inner_mask)) >= 100:
        energy = cv2.bitwise_and(energy, energy, mask=inner_mask)
    else:
        energy = cv2.bitwise_and(energy, energy, mask=mask)

    close_w = max(7, min(17, (cw // 10) | 1))
    close_kern = cv2.getStructuringElement(cv2.MORPH_RECT, (close_w, 3))
    closed = cv2.morphologyEx(energy, cv2.MORPH_CLOSE, close_kern)

    _, thresh = cv2.threshold(closed, 0, 255, cv2.THRESH_BINARY | cv2.THRESH_OTSU)
    contours, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    best_score = -1.0
    best_result: tuple[list[float], Any, float] | None = None

    for cnt in contours:
        rx, ry, rw, rh = cv2.boundingRect(cnt)
        if rw < min_plate_width_px or rh < 5:
            continue

        aspect = rw / float(rh)
        if aspect < min_aspect_ratio or aspect > max_aspect_ratio:
            continue

        rect_area = rw * rh
        rel_area = rect_area / float(mask_area)
        if rel_area < 0.005 or rel_area > 0.28:
            continue

        mask_cov = float(np.count_nonzero(mask[ry : ry + rh, rx : rx + rw])) / float(rect_area)
        if mask_cov < 0.55:
            continue

        patch_gray = gray[ry : ry + rh, rx : rx + rw]
        p10, p90 = np.percentile(patch_gray, [10, 90])
        contrast_span = float(p90 - p10)
        if contrast_span < min_contrast:
            continue

        # Count horizontal character-like contrast transitions across the midline
        mid_row = patch_gray[rh // 2, :].astype(np.float32)
        mid_mean = float(mid_row.mean())
        above = mid_row >= mid_mean
        transitions = int(np.count_nonzero(above[1:] != above[:-1]))
        if transitions < 3:
            continue

        # Prefer lower 65% of vehicle mask where front/rear plates sit
        vertical_bias = 0.7 + 0.6 * ((ry + rh * 0.5) / float(ch))
        score = contrast_span * (1.0 + 0.1 * min(transitions, 20)) * vertical_bias

        if score > best_score:
            best_score = score
            gx1 = float(x1 + rx)
            gy1 = float(y1 + ry)
            gx2 = float(x1 + rx + rw)
            gy2 = float(y1 + ry + rh)
            best_result = (
                [gx1, gy1, gx2, gy2],
                crop_bgr[ry : ry + rh, rx : rx + rw].copy(),
                round(contrast_span, 1),
            )

    return best_result


def detect_license_plates_in_roi(
    video_source: str | Path,
    config: LicensePlateConfig,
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
    """Detect & crop license plates inside segmented vehicles tracked within enabled polygon ROIs.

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

    tracker = SimpleVehicleTracker(max_missed=15)
    track_paths: dict[int, list[tuple[int, int]]] = {}
    track_last_y: dict[int, float] = {}
    counted_keys_per_roi: dict[str, set[int]] = defaultdict(set)

    class_inbound: dict[str, int] = defaultdict(int)
    class_outbound: dict[str, int] = defaultdict(int)
    class_confidences: dict[str, list[float]] = defaultdict(list)
    roi_inbound: dict[str, int] = defaultdict(int)
    roi_outbound: dict[str, int] = defaultdict(int)

    # Best cropped plate detection per unique tracked vehicle ID
    best_plates_by_track: dict[int, LicensePlateDetection] = {}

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
            video_time_sec = round(frame_idx / max(1.0, float(fps or 30.0)), 2)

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
                if len(path) > 30:
                    del path[: len(path) - 30]

                prev_y = track_last_y.get(tid)
                track_last_y[tid] = anchor_y

                cls_name = str(det["class_name"]).lower()
                conf_val = float(det["confidence"])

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

                # Classical license plate detection inside the vehicle's semantic mask
                if hasattr(frame, "shape"):
                    plate_hit = detect_license_plate_in_vehicle(
                        frame,
                        det["bbox_xyxy"],
                        det.get("mask_polygon"),
                        min_aspect_ratio=config.min_aspect_ratio,
                        max_aspect_ratio=config.max_aspect_ratio,
                        min_contrast=config.min_contrast,
                        min_plate_width_px=config.min_plate_width_px,
                    )
                    if plate_hit is not None:
                        plate_box, plate_crop, contrast_score = plate_hit
                        det["plate_bbox_xyxy"] = plate_box
                        prev_best = best_plates_by_track.get(tid)
                        if prev_best is None or contrast_score > prev_best.contrast_score:
                            best_plates_by_track[tid] = LicensePlateDetection(
                                id=f"lp-{tid}",
                                track_id=tid,
                                vehicle_class=cls_name,  # type: ignore[arg-type]
                                roi_name=matching_roi.name,
                                video_time_sec=video_time_sec,
                                detected_at=datetime.now(timezone.utc).isoformat(),
                                contrast_score=contrast_score,
                                plate_image_data_url=encode_plate_crop_data_url(plate_crop),
                            )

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
                    f"Vehicles in ROI: {len(in_roi_detections)}  |  "
                    f"Plates Detected: {len(best_plates_by_track)}"
                )
                annotated = draw_tracking_annotations_on_frame(
                    frame,
                    valid_rois,
                    scaled_polygons,
                    in_roi_detections,
                    active_paths,
                    draw_trajectories=True,
                    mask_alpha=0.38,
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

    plate_list = sorted(
        best_plates_by_track.values(),
        key=lambda p: (p.video_time_sec, p.track_id),
    )

    avg_frame_time_ms = (
        round((total_frame_time_sec / processed_frames) * 1000.0, 2)
        if processed_frames > 0
        else 0.0
    )

    return ToolReport(
        id=report_id or f"rpt-{int(time.time() * 1000)}",
        tool_id="license-plate",
        tool_name="License Plate Detection",
        created_at=datetime.now(timezone.utc).isoformat(),
        source_label=source_label or str(video_source),
        source_type=source_type,
        execution_mode=execution_mode,
        model_name=config.model_variant.upper(),
        processed_video_url=processed_video_url,
        avg_frame_time_ms=avg_frame_time_ms,
        class_breakdown=class_breakdown,
        roi_breakdown=roi_breakdown,
        license_plates=plate_list,
        notes=(
            f"Detected {len(plate_list)} candidate license plate(s) across "
            f"{processed_frames} sampled frame(s) inside {len(valid_rois)} polygon ROI(s)."
        ),
    )
