from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from its_package.api.app import create_app
from its_package.exceptions import RoiRequiredError
from its_package.pipelines.license_plate import (
    detect_license_plate_in_vehicle,
    detect_license_plates_in_roi,
)
from its_package.schemas import LicensePlateConfig, Point2D, RoiRegion


class FakeLpModel:
    def __init__(self, frame_detections: list[list[dict]]) -> None:
        self._frame_detections = frame_detections
        self._idx = 0

    def get_text_pe(self, names: list[str]) -> list[str]:
        return list(names)

    def set_classes(self, names: list[str], _pe: list[str]) -> None:
        pass

    def predict(self, _frame, **_kwargs):
        dets = self._frame_detections[min(self._idx, len(self._frame_detections) - 1)]
        self._idx += 1
        return dets


def _roi() -> RoiRegion:
    return RoiRegion(
        id="roi-lp",
        name="Plate Gate",
        kind="polygon",
        points=[
            Point2D(x=0.1, y=0.1),
            Point2D(x=0.9, y=0.1),
            Point2D(x=0.9, y=0.9),
            Point2D(x=0.1, y=0.9),
        ],
        direction="bidirectional",
        enabled=True,
    )


def _draw_synthetic_car_with_plate(frame: np.ndarray, x1: int, y1: int, x2: int, y2: int) -> list[list[float]]:
    """Draw a grey car body with a crisp high-contrast white/black-char plate near its lower center."""
    cv2.rectangle(frame, (x1, y1), (x2, y2), (90, 90, 95), -1)
    cx = (x1 + x2) // 2
    pw = max(44, (x2 - x1) // 3)
    ph = max(14, pw // 3)
    px1 = cx - pw // 2
    py1 = y2 - int((y2 - y1) * 0.28)
    px2 = px1 + pw
    py2 = py1 + ph
    cv2.rectangle(frame, (px1, py1), (px2, py2), (240, 240, 240), -1)
    # Dark character strokes inside the white plate
    for offset in range(4, pw - 4, 6):
        cv2.rectangle(
            frame,
            (px1 + offset, py1 + 3),
            (px1 + offset + 3, py2 - 3),
            (15, 15, 15),
            -1,
        )
    return [[float(x1), float(y1)], [float(x2), float(y1)], [float(x2), float(y2)], [float(x1), float(y2)]]


def test_license_plate_requires_roi() -> None:
    cfg = LicensePlateConfig(target_classes=["car", "truck"], rois=[])

    assert (
        detect_license_plates_in_roi(
            "dummy.mp4",
            cfg,
            model=FakeLpModel([]),
            frame_iterator=[],
            raise_on_missing_roi=False,
        )
        is None
    )

    with pytest.raises(RoiRequiredError):
        detect_license_plates_in_roi(
            "dummy.mp4",
            cfg,
            model=FakeLpModel([]),
            frame_iterator=[],
            raise_on_missing_roi=True,
        )


def test_classical_plate_detector_finds_plate_inside_vehicle_mask() -> None:
    frame = np.full((360, 640, 3), 50, dtype=np.uint8)
    mask_poly = _draw_synthetic_car_with_plate(frame, 180, 120, 360, 260)

    hit = detect_license_plate_in_vehicle(
        frame,
        [180, 120, 360, 260],
        mask_poly,
        min_aspect_ratio=1.6,
        max_aspect_ratio=5.5,
        min_contrast=35.0,
        min_plate_width_px=16,
    )
    assert hit is not None
    plate_box, crop, contrast = hit
    assert contrast >= 80.0
    assert crop.size > 0
    # Plate box must sit inside lower half of the car bbox
    assert 180 <= plate_box[0] < plate_box[2] <= 360
    assert 180 <= plate_box[1] < plate_box[3] <= 260


def test_license_plate_pipeline_and_api_endpoints(tmp_path: Path) -> None:
    frame = np.full((360, 640, 3), 45, dtype=np.uint8)
    # Vehicle 1 inside ROI with synthetic plate
    mask_in = _draw_synthetic_car_with_plate(frame, 200, 120, 380, 260)
    # Vehicle 2 outside ROI (x=0..45) -> must be ignored
    mask_out = _draw_synthetic_car_with_plate(frame, 2, 120, 48, 220)

    det_in = {
        "class_name": "car",
        "confidence": 0.78,
        "bbox_xyxy": [200, 120, 380, 260],
        "mask_polygon": mask_in,
    }
    det_out = {
        "class_name": "car",
        "confidence": 0.75,
        "bbox_xyxy": [2, 120, 48, 220],
        "mask_polygon": mask_out,
    }

    fake_frames = [(0, frame.copy(), 640, 360, 20.0), (10, frame.copy(), 640, 360, 20.0)]
    out_mp4 = tmp_path / "lp_out.mp4"
    cfg = LicensePlateConfig(target_classes=["car", "truck", "bus"], rois=[_roi()])

    report = detect_license_plates_in_roi(
        "street.mp4",
        cfg,
        model=FakeLpModel([[det_in, det_out], [det_in, det_out]]),
        frame_iterator=fake_frames,
        output_video_path=out_mp4,
    )
    assert report is not None
    assert report.tool_id == "license-plate"
    assert len(report.license_plates) == 1
    lp = report.license_plates[0]
    assert lp.track_id == 1
    assert lp.vehicle_class == "car"
    assert lp.roi_name == "Plate Gate"
    assert lp.plate_image_data_url.startswith("data:image/png;base64,")
    assert out_mp4.exists() and out_mp4.stat().st_size > 100

    # Verify FastAPI endpoint error without ROI and success with ROI
    app = create_app(model_getter=lambda _v: FakeLpModel([[det_in]]), max_frames=2, output_dir=tmp_path)
    client = TestClient(app)

    err_resp = client.post(
        "/api/v1/pipelines/license-plate",
        json={
            "source": {
                "type": "preset",
                "label": "Preset 1 (videos/vid01.mp4)",
                "url": "/its-package/videos/vid01.mp4",
                "fileName": "videos/vid01.mp4",
            },
            "config": {"modelVariant": "yoloe-2026-n", "targetClasses": ["car"], "rois": []},
        },
    )
    assert err_resp.status_code == 400
    assert err_resp.json()["error"] == "ROI_REQUIRED"

    ok_resp = client.post(
        "/api/v1/pipelines/license-plate",
        json={
            "source": {
                "type": "preset",
                "label": "Preset 1 (videos/vid01.mp4)",
                "url": "/its-package/videos/vid01.mp4",
                "fileName": "videos/vid01.mp4",
            },
            "config": {
                "modelVariant": "yoloe-2026-n",
                "targetClasses": ["car", "truck", "bus"],
                "rois": [_roi().model_dump()],
            },
        },
    )
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["toolId"] == "license-plate"
    assert isinstance(body["avgFrameTimeMs"], (int, float))
    assert body["avgFrameTimeMs"] >= 0.0
    assert body["processedVideoUrl"].endswith(f"/api/v1/outputs/{body['id']}/video")
